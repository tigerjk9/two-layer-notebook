#!/usr/bin/env python3
"""두 겹 공책 끝까지 눌러 보기(Playwright).

  python3 test/e2e.py [--port 8792] [--shots screenshots]   # 정적 서버를 스스로 띄우고 끝나면 끈다.

살피는 것:
  1. 새 글 → 원문(일부러 틀린 일기) → 맞춤법 검사기 겹 → 보호자(엄마) 겹: 겹마다 고친 자리 수, 특징 수
  2. 겹 펼치기: 3D로 원문+필름 2장, 필름의 빛이 화면에서 원문 글자 바로 위(몇 px 안)에 오는지,
     필름 눌러 걷기·키보드로 걷기 → '아이가 혼자 쓴 부분' → 다시 덮기 → Esc로 닫고 초점 되돌리기
  3. 바뀐 곳 없는 겹은 만들지 않음, 새로 고침해도 그대로(IndexedDB)
  4. 도움 없이 쓰기: 붙여 넣기 막힘, 저장 → 공책에서 겹 붙이기 칸이 없음
  5. 두 줄: 혼자 쓴 글 3편 미만이면 판단 보류, 보기 글 넣으면 '아직 아이 것이 아닌 것' 등, 인쇄하면 한 장
  6. 옛 판(localStorage)의 공책을 IndexedDB로 옮기기
  7. 모바일 390px: 모든 화면·겹 펼치기에서 가로 넘침 없음, 빛 맞춤
  8. 글자 대비(WCAG AA), 움직임 줄이기 설정
  9. 서비스 워커 등록 → 인터넷 없이 다시 열기
 10. 외부(다른 출처) 요청 0건, 콘솔 오류·페이지 오류 0건
"""
import argparse, json, os, shutil, subprocess, sys, time
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ap = argparse.ArgumentParser()
ap.add_argument("--port", type=int, default=8792)
ap.add_argument("--shots", default=os.path.join(ROOT, "screenshots"))
a = ap.parse_args()
os.makedirs(a.shots, exist_ok=True)

ORIGINAL = "오늘은 친구랑 놀이터에 갔다 너무 재미있어서 시간가는줄 몰랐다 내일도 놀러 가면 되요"
SPELL = "오늘은 친구랑 놀이터에 갔다 너무 재미있어서 시간 가는 줄 몰랐다 내일도 놀러 가면 돼요"
GUARD = "오늘은 친구랑 놀이터에 갔다. 너무 재미있어서 시간 가는 줄 몰랐다. 내일도 놀러 가면 돼요."
SOLO = "눈이 왔다. 눈사람을 만들었다. 내일도 눈이 오면 되요. 나도 할수 있다."
OLD_KEY = "two-layer-notebook:v1"
OLD_DATA = json.dumps({
    "version": 1, "currentId": "old-2",
    "settings": {"soloEveryDays": 14, "snoozeUntil": None, "sound": False},
    "entries": [
        {"id": "old-1", "kind": "solo", "title": "옛 혼자 글", "date": "2026-11-01", "original": "혼자 썼다.", "layers": [], "done": True, "createdAt": 1},
        {"id": "old-2", "kind": "helped", "title": "옛 일기", "date": "2026-11-08", "original": "가면 되요",
         "layers": [{"id": "l1", "who": "spell", "name": "맞춤법 검사기", "edits": [{"pos": 3, "del": "되", "ins": "돼"}], "createdAt": 2}], "createdAt": 2},
    ],
}, ensure_ascii=False)

srv = subprocess.Popen([sys.executable, "-m", "http.server", str(a.port), "--bind", "127.0.0.1"], cwd=ROOT,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
URL = f"http://localhost:{a.port}/"
time.sleep(0.8)

results, errors, external = {}, [], []
def check(name, ok, detail=""):
    results[name] = {"ok": bool(ok), "detail": str(detail)}
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail else ""))

def watch(pg, tag):
    pg.on("console", lambda m: m.type == "error" and errors.append(f"[{tag}] console: {m.text}"))
    pg.on("pageerror", lambda e: errors.append(f"[{tag}] pageerror: {e}"))
    def req(r):
        u = urlparse(r.url)
        if u.scheme in ("http", "https") and u.hostname not in ("localhost", "127.0.0.1"):
            external.append(r.url)
    pg.on("request", req)

def shot(pg, name, full=False):
    pg.screenshot(path=os.path.join(a.shots, name), full_page=full)

def overflow(pg):
    return pg.evaluate("document.scrollingElement.scrollWidth - window.innerWidth")

def nonspace(s):
    return len([c for c in s if not c.isspace()])

# 필름 위 빛(고친 원문 글자·넣은 자리)과 원문 장의 같은 글자가 화면에서 얼마나 떨어져 있는지(px)
ALIGN_JS = """() => {
  const ob = document.querySelector('#pile .original .sheet-body');
  const nodes = []; const tw = document.createTreeWalker(ob, NodeFilter.SHOW_TEXT); let n, pos = 0;
  while ((n = tw.nextNode())) { const L = [...n.data].length; nodes.push({ n, from: pos, to: pos + L }); pos += L; }
  const at = (k) => { const x = nodes.find((m) => k >= m.from && k < m.to) || nodes.at(-1);
    return [x.n, [...x.n.data].slice(0, Math.min(k, x.to) - x.from).join('').length]; };
  const rangeRect = (a, b) => { const r = document.createRange(); r.setStart(...at(a)); r.setEnd(...at(b));
    const rs = [...r.getClientRects()]; return rs[0] || r.getBoundingClientRect(); };
  const out = [];
  document.querySelectorAll('#pile .film:not(.peeled)').forEach((f) => {
    f.querySelectorAll('.hit').forEach((h) => {
      const g = h.getClientRects()[0]; const o = rangeRect(+h.dataset.a, +h.dataset.b);
      out.push({ film: f.dataset.li, what: h.textContent, dx: g.x + g.width / 2 - (o.x + o.width / 2), dy: g.y + g.height / 2 - (o.y + o.height / 2) });
    });
    f.querySelectorAll('.caret').forEach((c) => {
      const g = c.getBoundingClientRect(); const k = +c.dataset.at; const end = c.classList.contains('end');
      const o = end ? rangeRect(k - 1, k) : rangeRect(k, k + 1);
      const ox = end ? o.right : o.left;
      out.push({ film: f.dataset.li, what: 'caret' + k, dx: g.x + g.width / 2 - ox, dy: g.y + g.height / 2 - (o.y + o.height / 2) });
    });
  });
  return out;
}"""

def align_report(pg):
    rows = pg.evaluate(ALIGN_JS)
    worst = max((max(abs(r["dx"]), abs(r["dy"])) for r in rows), default=99)
    return rows, worst

# WCAG 대비: 보이는 글자마다 글자색과 가장 가까운 불투명 바탕의 대비
CONTRAST_JS = """(root) => {
  const parse = (c) => { const m = c.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] ?? 1 }; };
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0.9) return c; } return { r: 255, g: 255, b: 255, a: 1 }; };
  const bad = []; let min = 99, count = 0;
  const walk = document.createTreeWalker(document.querySelector(root), NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walk.nextNode())) {
    if (!n.data.trim()) continue;
    const el = n.parentElement;
    if (el.closest('svg, [hidden], .spread, .demo, option')) continue;
    if (el.closest('button:disabled, input:disabled')) continue;
    const s = getComputedStyle(el);
    if (s.visibility === 'hidden' || s.display === 'none' || !el.getClientRects().length) continue;
    const fg = parse(s.color); if (!fg || fg.a < 0.5) continue;
    const bg = bgOf(el);
    const L1 = lum(fg), L2 = lum(bg); const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const size = parseFloat(s.fontSize); const bold = +s.fontWeight >= 700;
    const need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
    count++; min = Math.min(min, ratio);
    if (ratio < need) bad.push(`${n.data.trim().slice(0, 16)} ${ratio.toFixed(2)}`);
  }
  return { count, min: +min.toFixed(2), bad };
}"""

chrome = shutil.which("google-chrome") or shutil.which("chromium")
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=chrome) if chrome else p.chromium.launch()

        # ── 데스크톱 ─────────────────────────────────────
        ctx = b.new_context(viewport={"width": 1366, "height": 860}, locale="ko-KR")
        pg = ctx.new_page()
        watch(pg, "desktop")
        pg.goto(URL, wait_until="networkidle")
        check("첫 화면 안내", pg.is_visible("#welcome") and "옮겨 적는" in pg.inner_text("#welcome h2"))
        check("저장소: IndexedDB", pg.get_attribute("html", "data-store") == "idb")
        shot(pg, "desktop-start.png")

        pg.click("#welcome-new")
        pg.fill("#entry-title", "놀이터에 간 날")
        pg.fill("#original", ORIGINAL)
        pg.wait_for_timeout(100)
        dwe_row = pg.inner_text("#feat-table tr[data-feature=dwe]")
        check("원문에서 되/돼 짐작", "1번 중 1번" in dwe_row, dwe_row)
        sp_row = pg.inner_text("#feat-table tr[data-feature=space]")
        check("원문에서 띄어쓰기 짐작(시간가는줄 → 시간 가는 줄)", "1번 중 1번" in sp_row and "시간 가는 줄" in pg.inner_text("#hint-list"), pg.inner_text("#hint-list"))
        check("원문 칸 맞춤법 밑줄 꺼 둠", pg.get_attribute("#original", "spellcheck") == "false")

        # 겹 1: 맞춤법 검사기(기본 선택)
        pg.fill("#pasted", SPELL)
        pg.click("#add-layer")
        pg.wait_for_selector("#layer-list li")
        msg = pg.inner_text("#add-msg")
        check("겹 1 생김(연두, 3곳)", "연두 겹" in msg and "3곳" in msg, msg)
        # 겹 2: 보호자 → 이름 '엄마'
        pg.click(".who-chip[data-color=sky]")
        check("보호자 고르면 이름이 채워짐", pg.input_value("#layer-name") == "보호자", pg.input_value("#layer-name"))
        pg.fill("#layer-name", "엄마")
        check("붙여 넣기 칸에 맨 위 글이 미리 들어 있음", pg.input_value("#pasted") == SPELL)
        pg.fill("#pasted", GUARD)
        pg.click("#add-layer")
        pg.wait_for_function("document.querySelectorAll('#layer-list li').length === 2")
        spots = pg.eval_on_selector_all("#layer-list .layer-spots", "els => els.map(e => +e.dataset.spots)")
        check("겹마다 고친 자리 수", spots == [3, 3], spots)
        details = pg.eval_on_selector_all("#layer-list .layer-detail", "els => els.map(e => e.textContent)")
        check("겹 1 특징: 되/돼 1, 띄어쓰기 2", details[0] == "되/돼 1, 띄어쓰기 2", details)
        fixes = pg.eval_on_selector_all("#feat-table td.fix", "els => els.map(e => +e.textContent)")
        check("겹들이 고친 특징 합계(되/돼·안/않·띄어쓰기)", fixes == [1, 0, 2], fixes)
        check("맨 위 글 보기", pg.inner_text("#flat").replace("\n", "") == GUARD, pg.inner_text("#flat"))
        check("겹이 넣은 글자 표시", pg.locator("#flat .by-layer").count() >= 4)
        check("겹이 쌓이면 원문 잠김", pg.is_hidden("#original"))
        check("겹 펼치기 단추에 겹 색 가장자리", "rgb" in pg.evaluate("getComputedStyle(document.getElementById('spread-btn')).boxShadow"))
        pg.click("#seg-orig")
        check("원문 보기로 바꾸기", pg.inner_text("#flat") == ORIGINAL)
        pg.click("#seg-top")
        pg.evaluate("window.scrollTo(0, 0)")
        shot(pg, "desktop-layers.png")

        # 바뀐 곳 없는 겹
        pg.fill("#pasted", GUARD)
        pg.click("#add-layer")
        check("바뀐 곳 없으면 겹을 만들지 않음", "바뀐 곳이 없어요" in pg.inner_text("#add-msg") and pg.locator("#layer-list li").count() == 2)

        # 겹 펼치기
        pg.click("#spread-btn")
        pg.wait_for_selector("#spread.open")
        pg.wait_for_timeout(1700)
        check("겹 펼치기: 원문 1장 + 필름 2장", pg.locator("#pile .sheet.original").count() == 1 and pg.locator("#pile .sheet.film").count() == 2)
        tf = pg.evaluate("getComputedStyle(document.getElementById('pile')).transform")
        check("3D로 기울어짐", tf not in ("none", "") and tf.startswith("matrix3d"), tf)
        marks = pg.eval_on_selector_all("#pile .film", "els => els.map(f => new Set([...f.querySelectorAll('[data-edit]')].map(m => m.dataset.edit)).size)")
        check("필름은 고친 자리만 빛남", marks == [3, 3], marks)
        same = pg.eval_on_selector_all("#pile .sheet-body", "els => els.map(e => e.textContent)")
        check("필름 글은 원문과 똑같음(같은 글자 배치)", all(t == ORIGINAL for t in same), same)
        rows, worst = align_report(pg)
        check("기울어진 채로 빛이 원문 글자 위에(4px 안)", len(rows) == 6 and worst <= 4, f"{len(rows)}곳, 가장 먼 {worst:.1f}px")
        check("맨 위 필름에만 고친 글 작은 글씨", pg.evaluate("""() => { const op = (sel) => +getComputedStyle(document.querySelector(sel), '::after').opacity;
            return op('#pile .film.is-top .caret') === 1 && op('#pile .film:not(.is-top) .hit') === 0; }"""))
        check("겹 펼치기 안내", "2장" in pg.inner_text("#spread-cap"))
        shot(pg, "desktop-spread.png")
        pg.click("#pile .film[data-li='1']")
        pg.wait_for_timeout(1100)
        check("맨 위 필름 걷기", pg.locator("#pile .film.peeled").count() == 1 and "걷어 낸 겹 1장" in pg.inner_text("#spread-cap"), pg.inner_text("#spread-cap"))
        rows, worst = align_report(pg)
        check("남은 필름 빛도 원문 글자 위에", len(rows) == 3 and worst <= 4, f"{len(rows)}곳, {worst:.1f}px")
        shot(pg, "desktop-spread-peel1.png")
        pg.click("#peel-btn")
        pg.wait_for_timeout(1500)
        cap = pg.inner_text("#spread-cap")
        total = nonspace(ORIGINAL)
        check("모두 걷으면 아이가 혼자 쓴 부분", "아이가 혼자 쓴 부분" in cap and f"{total}자 중 {total - 1}자" in cap, cap)
        check("혼자 쓴 부분 밝힘", pg.locator("#pile.alone .own").count() >= 1 and pg.locator("#pile .touched").count() == 1)
        check("다 걷으면 걷기 단추 꺼짐", pg.is_disabled("#peel-btn"))
        shot(pg, "desktop-spread-alone.png")
        pg.click("#cover-btn")
        pg.wait_for_timeout(1200)
        check("다시 덮기", pg.locator("#pile .film.peeled").count() == 0)
        # 키보드로 걷기: 필름에 초점 → Enter, 걷힌 필름의 초점은 걷기 단추로
        pg.focus("#pile .film[data-li='1']")
        pg.keyboard.press("Enter")
        pg.wait_for_timeout(500)
        kb1 = pg.locator("#pile .film.peeled").count() == 1 and pg.evaluate("document.activeElement.id") == "peel-btn"
        pg.keyboard.press("Enter")  # 걷기 단추
        pg.wait_for_timeout(500)
        check("키보드로 필름 걷기(초점이 걷기 단추로 옮겨 감)", kb1 and pg.locator("#pile .film.peeled").count() == 2)
        pg.keyboard.press("Escape")
        check("Esc로 닫고 초점은 겹 펼치기 단추로", pg.is_hidden("#spread") and pg.evaluate("document.activeElement.id") == "spread-btn")

        # 새로 고침해도 그대로(IndexedDB)
        pg.wait_for_timeout(400)
        pg.reload(wait_until="networkidle")
        check("새로 고침 뒤에도 글·겹 그대로",
              pg.locator("#entry-list li").count() == 1 and pg.inner_text("#layer-count") == "2"
              and pg.inner_text("#flat").replace("\n", "") == GUARD and pg.input_value("#entry-title") == "놀이터에 간 날")
        idb = pg.evaluate("""() => new Promise((res) => { const r = indexedDB.open('two-layer-notebook');
            r.onsuccess = () => { const db = r.result; const tx = db.transaction(['entries', 'meta']); const out = {};
              tx.objectStore('entries').getAll().onsuccess = (e) => { out.entries = e.target.result.map((x) => [x.title, x.layers.length]); };
              tx.objectStore('meta').get('app').onsuccess = (e) => { out.meta = !!e.target.result; };
              tx.oncomplete = () => { db.close(); res(out); }; }; })""")
        check("IndexedDB에 글 한 편 = 기록 하나", idb.get("meta") and idb.get("entries") == [["놀이터에 간 날", 2]], idb)
        check("localStorage에는 글을 두지 않음", pg.evaluate(f"localStorage.getItem('{OLD_KEY}')") is None)

        # 도움 없이 쓰기
        check("도움 없이 쓰기 제안 알림", pg.is_visible("#solo-due") and "아직 혼자 쓴 글이 없어요" in pg.inner_text("#solo-due"))
        pg.click("#due-go")
        check("도움 없이 쓰기 칸: 맞춤법 밑줄 꺼 둠·잠김 안내", pg.get_attribute("#solo-text", "spellcheck") == "false" and pg.is_visible("#solo-lock"))
        prevented = pg.evaluate("""() => { const t = document.getElementById('solo-text');
            const ev = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: new DataTransfer() });
            t.dispatchEvent(ev); return ev.defaultPrevented; }""")
        check("도움 없이 쓰기에서 붙여 넣기 막힘", prevented)
        pg.fill("#solo-title", "첫눈")
        pg.click("#solo-text")
        pg.keyboard.type(SOLO)
        shot(pg, "desktop-solo.png")
        pg.click("#solo-save")
        res = pg.inner_text("#solo-result")
        check("혼자 쓴 글 저장·규칙 짐작", "남겼어요" in res and "되/돼" in res and "판단하지 않" in res, res[:80])
        check("혼자 쓴 글 목록", pg.locator("#solo-list .solo-item").count() == 1)
        pg.click("#solo-list .solo-item")
        check("공책에서 혼자 쓴 글: 겹 붙이기 없음·잠김 안내",
              pg.is_hidden("#add-box") and pg.is_visible("#lock-box") and pg.get_attribute("#original", "readonly") is not None)
        hints = pg.inner_text("#hint-list")
        check("혼자 쓴 글에서 살펴볼 자리", "되요" in hints and "할수" in hints, hints)

        # 두 줄: 혼자 쓴 글 1편 → 판단 보류
        pg.click("#tab-lines")
        verdicts = pg.eval_on_selector_all(".chart-row .verdict", "els => els.map(e => e.textContent)")
        check("혼자 쓴 글 3편 미만이면 판단 보류", verdicts == ["판단 보류"] * 3, verdicts)
        check("표본 수 함께 표시", "혼자 쓴 글 1편" in pg.inner_text("#charts"))
        # 보기 글 넣고 다시
        pg.click("#tab-notebook")
        pg.click("#sample-btn")
        check("보기 글 넣음 안내", "한 학기" in pg.inner_text("#shelf-msg"))
        pg.click("#tab-lines")
        verdicts = pg.eval_on_selector_all(".chart-row .verdict", "els => els.map(e => e.textContent)")
        # 띄어쓰기는 보기 글만 보면 '자라는 중'인데, 방금 혼자 쓴 '첫눈'(할수)이 더해져 '아직 아이 것이 아닌 것'이 된다
        check("보기 글 + 내 글: 판단이 셋 다 나옴(되/돼·띄어쓰기는 아직 아이 것이 아닌 것)", verdicts == ["아직 아이 것이 아닌 것", "이미 아이 것이 된 것", "아직 아이 것이 아닌 것"], verdicts)
        check("두 줄 선 그려짐", pg.locator(".chart-row .series.pencil .line").count() == 3 and pg.locator(".chart-row .series.crayon .line").count() == 3)
        check("상담 메모", "다음에 혼자 연습해 볼 것" in pg.inner_text("#summary-body"))
        shot(pg, "desktop-lines.png", full=True)
        con_lines = pg.evaluate(CONTRAST_JS, "main")
        pg.emulate_media(media="print")
        pg.set_viewport_size({"width": 794, "height": 1123})  # A4 너비로 본 인쇄 모양
        shot(pg, "print-lines.png", full=True)
        pg.set_viewport_size({"width": 1366, "height": 860})
        pdf = pg.pdf(format="A4", print_background=True)
        pages = pdf.count(b"/Type /Page") - pdf.count(b"/Type /Pages")
        check("상담용 인쇄는 A4 한 장", pages == 1, f"{pages}쪽")
        pg.emulate_media(media="screen")
        pg.click("#tab-notebook")
        con_nb = pg.evaluate(CONTRAST_JS, "body")
        pg.click("#tab-solo")
        con_solo = pg.evaluate(CONTRAST_JS, "main")
        bad = con_lines["bad"] + con_nb["bad"] + con_solo["bad"]
        check("글자 대비 WCAG AA", not bad, f"{con_lines['count'] + con_nb['count'] + con_solo['count']}곳, 가장 낮은 {min(con_lines['min'], con_nb['min'], con_solo['min'])}:1 {bad[:4]}")
        pg.click("#tab-notebook")
        pg.click("#sample-clear")
        check("보기 글 지우기(내 글은 남음)", pg.locator("#entry-list li").count() == 2)
        # 지우자마자 닫았다 열어도(IndexedDB 쓰기가 끝나기 전) 지운 대로 남는다
        pg.reload(wait_until="load")
        pg.wait_for_function("document.querySelectorAll('#entry-list li').length > 0", timeout=5000)
        n_now = pg.locator("#entry-list li").count()
        check("지우자마자 다시 열어도 그대로", n_now == 2 and pg.evaluate("localStorage.getItem('two-layer-notebook:pending')") is None, f"글 {n_now}편")

        # 서비스 워커·오프라인
        pg.evaluate("navigator.serviceWorker.ready.then(() => true)")
        pg.reload(wait_until="networkidle")
        pg.wait_for_timeout(500)
        ctx.set_offline(True)
        try:
            pg.reload(wait_until="load")
            try:  # 모듈의 top-level await(IndexedDB 열기)는 load 뒤에 끝날 수 있다
                pg.wait_for_function("document.querySelectorAll('#entry-list li').length === 2", timeout=5000)
            except Exception:
                pass
            n_off = pg.locator("#entry-list li").count()
            check("인터넷 없이 다시 열기", n_off == 2 and pg.is_visible(".brand"), f"글 {n_off}편, 서비스 워커 {pg.evaluate('!!navigator.serviceWorker.controller')}")
        finally:
            ctx.set_offline(False)
        ctx.close()

        # ── 옛 판(localStorage) 공책 옮기기 ──────────────
        ctx = b.new_context(viewport={"width": 1366, "height": 860}, locale="ko-KR")
        ctx.add_init_script(f"""if (!sessionStorage.getItem('seeded')) {{ localStorage.setItem({json.dumps(OLD_KEY)}, {json.dumps(OLD_DATA)}); sessionStorage.setItem('seeded', '1'); }}""")
        pg = ctx.new_page()
        watch(pg, "migrate")
        pg.goto(URL, wait_until="networkidle")
        pg.wait_for_timeout(300)
        check("옛 공책 옮김: 글 2편·겹·설정 그대로",
              pg.locator("#entry-list li").count() == 2 and pg.inner_text("#layer-count") == "1"
              and pg.input_value("#entry-title") == "옛 일기" and not pg.is_checked("#sound-toggle"))
        check("옮겼다고 알림", "옮겼어요" in pg.inner_text("#shelf-msg"), pg.inner_text("#shelf-msg"))
        check("옮긴 뒤 옛 자리는 비움", pg.evaluate(f"localStorage.getItem('{OLD_KEY}')") is None)
        pg.reload(wait_until="networkidle")
        check("옮긴 뒤 다시 열어도 그대로(IndexedDB)", pg.locator("#entry-list li").count() == 2 and pg.get_attribute("html", "data-store") == "idb")
        ctx.close()

        # ── 움직임 줄이기 ────────────────────────────────
        ctx = b.new_context(viewport={"width": 1100, "height": 800}, locale="ko-KR", reduced_motion="reduce")
        pg = ctx.new_page()
        watch(pg, "reduced")
        pg.goto(URL, wait_until="networkidle")
        pg.click("#welcome-sample")
        pg.click("#spread-btn")
        pg.wait_for_timeout(250)
        dur = pg.evaluate("getComputedStyle(document.getElementById('pile')).transitionDuration")
        rows, worst = align_report(pg)
        check("움직임 줄이기: 바로 기울고 빛도 맞음", dur in ("0.01s", "0s") and rows and worst <= 4, f"{dur}, {len(rows)}곳 {worst:.1f}px")
        ctx.close()

        # ── 모바일 390px ─────────────────────────────────
        ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, locale="ko-KR", device_scale_factor=2)
        pg = ctx.new_page()
        watch(pg, "mobile")
        pg.goto(URL, wait_until="networkidle")
        ov = {"start": overflow(pg)}
        shot(pg, "mobile-start.png")
        pg.click("#welcome-new")
        pg.fill("#original", ORIGINAL)
        pg.fill("#pasted", SPELL)
        pg.click("#add-layer")
        pg.click(".who-chip[data-color=violet]")
        pg.fill("#pasted", GUARD)
        pg.click("#add-layer")
        pg.wait_for_function("document.querySelectorAll('#layer-list li').length === 2")
        ov["editor"] = overflow(pg)
        pg.evaluate("window.scrollTo(0, 0)")
        shot(pg, "mobile-layers.png")
        pg.click("#spread-btn")
        pg.wait_for_timeout(1700)
        ov["spread"] = overflow(pg)
        rows, worst = align_report(pg)
        check("모바일: 빛이 원문 글자 위에(4px 안)", len(rows) == 6 and worst <= 4, f"{len(rows)}곳, {worst:.1f}px")
        shot(pg, "mobile-spread.png")
        pg.tap("#pile .film[data-li='1']")
        pg.tap("#peel-btn")
        pg.wait_for_timeout(1600)
        check("모바일: 터치로 모두 걷기", "아이가 혼자 쓴 부분" in pg.inner_text("#spread-cap"))
        shot(pg, "mobile-spread-alone.png")
        pg.click("#close-spread")
        pg.click("#sample-btn")
        for t in ["solo", "lines", "notebook"]:
            pg.click(f"#tab-{t}")
            pg.wait_for_timeout(150)
            ov[t] = overflow(pg)
        pg.click("#tab-lines")
        shot(pg, "mobile-lines.png")
        check("390px 가로 넘침 없음", all(v <= 0 for v in ov.values()), ov)
        ctx.close()
        b.close()
finally:
    srv.terminate()

check("다른 출처 요청 없음(오프라인·개인정보)", not external, external[:5])
check("콘솔·페이지 오류 없음", not errors, errors[:5])
with open(os.path.join(a.shots, "e2e.json"), "w", encoding="utf-8") as f:
    json.dump({"results": results, "errors": errors, "external": external}, f, ensure_ascii=False, indent=2)
failed = [k for k, v in results.items() if not v["ok"]]
print(f"\n{len(results) - len(failed)}/{len(results)} 통과")
sys.exit(1 if failed else 0)
