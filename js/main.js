// 두 겹 공책: 화면 연결
import { openStore, mergeImport, serialize } from './storage.js';
import { WHO, whoOf, stack, makeLayer, layerStats, fixTotals, topText, newId } from './layers.js';
import { scanText, FEATURES } from './features.js';
import { ownerSegments } from './segments.js';
import { allCharts, soloDue, MIN_SOLO, MIN_USES, RECENT } from './chartdata.js';
import { drawChart } from './chart.js';
import { openSpread, initSpread } from './spread.js';
import { setSound } from './sound.js';
import { makeSamples, SAMPLE_COUNTS } from './samples.js';

const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (date, n) => { const d = new Date(`${date}T12:00:00`); d.setDate(d.getDate() + n); return localDate(d); };
const fmtDate = (date) => { const [, m, d] = date.split('-').map(Number); return `${m}월 ${d}일`; };
const TODAY = localDate();

const store = await openStore();
const state = await store.load();
const ui = { who: 'spell', view: 'top', pastedFor: null, armed: {} };
setSound(state.settings.sound);

// ── 저장 ────────────────────────────────────────────────
let saveTimer = 0;
function persist(now = false) {
  clearTimeout(saveTimer);
  const run = () => store.save(state).then((ok) => {
    if (!ok) flash('add-msg', '저장하지 못했어요. 저장 공간이 모자랄 수 있으니 공책 파일로 내보내 두세요.', true);
  });
  if (now) run(); else saveTimer = setTimeout(run, 250);
}
// 떠날 때: 비동기 쓰기가 끝나기 전에 닫힐 수 있으므로, 못 쓴 것은 동기로 맡겨 두고(flush) 쓰기도 시작해 둔다
const leave = () => { clearTimeout(saveTimer); store.flush(state); store.save(state); };
window.addEventListener('pagehide', leave);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') leave(); });

const current = () => state.entries.find((e) => e.id === state.currentId) || null;

function flash(id, text, warn = false) {
  const n = $(id);
  if (!n) return;
  n.textContent = text;
  n.classList.toggle('warn', warn);
  n.classList.remove('pop');
  void n.offsetWidth; // 같은 글도 다시 보이게
  n.classList.add('pop');
}

/** 두 번 눌러야 실행되는 단추(지우기 등) */
function armed(btn, label, confirmLabel, action) {
  btn.addEventListener('click', () => {
    if (ui.armed[btn.id]) {
      clearTimeout(ui.armed[btn.id]);
      delete ui.armed[btn.id];
      btn.textContent = label;
      btn.classList.remove('armed');
      action();
      return;
    }
    btn.textContent = confirmLabel;
    btn.classList.add('armed');
    ui.armed[btn.id] = setTimeout(() => { btn.textContent = label; btn.classList.remove('armed'); delete ui.armed[btn.id]; }, 3500);
  });
}

const make = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };

// ── 탭 ──────────────────────────────────────────────────
const TABS = ['notebook', 'solo', 'lines'];
function showTab(name, focus = false) {
  TABS.forEach((t) => {
    const on = t === name;
    $(`tab-${t}`).setAttribute('aria-selected', String(on));
    $(`tab-${t}`).tabIndex = on ? 0 : -1;
    $(`view-${t}`).hidden = !on;
  });
  if (focus) $(`tab-${name}`).focus();
  if (name === 'lines') renderLines();
  if (name === 'solo') renderSolo();
  if (name === 'notebook') renderAll();
  window.scrollTo(0, 0);
}
TABS.forEach((t, i) => {
  $(`tab-${t}`).addEventListener('click', () => showTab(t));
  $(`tab-${t}`).addEventListener('keydown', (ev) => {
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[ev.key];
    if (to !== undefined) { ev.preventDefault(); showTab(TABS[(to + TABS.length) % TABS.length], true); }
  });
});

// ── 공책 목록 ───────────────────────────────────────────
function sortedEntries() {
  return [...state.entries].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.createdAt || 0) - (a.createdAt || 0)));
}

function renderShelf() {
  const list = $('entry-list');
  list.textContent = '';
  for (const e of sortedEntries()) {
    const li = make('li');
    const b = make('button', 'entry-item');
    b.dataset.id = e.id;
    if (e.id === state.currentId) b.setAttribute('aria-current', 'true');
    const top = make('span', 'entry-top');
    top.append(make('span', 'entry-date', fmtDate(e.date)));
    if (e.kind === 'solo') top.append(make('span', 'tag-solo', '혼자'));
    else if (e.layers.length) {
      const films = make('span', 'films');
      films.setAttribute('aria-label', `겹 ${e.layers.length}장`);
      films.setAttribute('role', 'img');
      e.layers.forEach((l) => { const d = make('span', 'f'); d.dataset.color = whoOf(l.who).color; films.append(d); });
      top.append(films);
    }
    if (e.sample) top.append(make('span', 'tag-sample', '보기 글'));
    b.append(top, make('span', 'entry-title', e.title || '제목 없음'));
    b.addEventListener('click', () => {
      state.currentId = e.id; ui.pastedFor = null; ui.view = 'top'; persist(); renderAll();
      if (matchMedia('(max-width: 820px)').matches) window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    li.append(b);
    list.append(li);
  }
  $('shelf-empty').hidden = state.entries.length > 0;
  const hasSample = state.entries.some((e) => e.sample);
  $('sample-btn').hidden = hasSample;
  $('sample-clear').hidden = !hasSample;
}

// ── 글 편집 ─────────────────────────────────────────────
function renderWhoRow() {
  const row = $('who-row');
  row.textContent = '';
  WHO.forEach((w) => {
    const lab = make('label', 'who-chip');
    lab.dataset.color = w.color;
    const r = make('input');
    r.type = 'radio'; r.name = 'who'; r.value = w.id; r.checked = ui.who === w.id;
    r.addEventListener('change', () => {
      const prevLabel = whoOf(ui.who).label;
      ui.who = w.id;
      const nm = $('layer-name');
      if (!nm.value.trim() || nm.value === prevLabel || WHO.some((x) => x.label === nm.value)) nm.value = w.label;
    });
    const sw = make('span', 'sw');
    sw.setAttribute('aria-hidden', 'true');
    lab.append(r, sw, make('span', '', w.label), make('small', '', w.colorName));
    row.append(lab);
  });
}

function renderFlat(entry) {
  const flat = $('flat');
  flat.textContent = '';
  const s = stack(entry);
  if (ui.view === 'orig') { flat.textContent = entry.original; return; }
  for (const seg of ownerSegments(s.texts.at(-1), s.owner)) {
    if (seg.owner < 0) { flat.append(document.createTextNode(seg.text)); continue; }
    const sp = make('span', 'by-layer', seg.text);
    const l = entry.layers[seg.owner];
    sp.dataset.color = whoOf(l.who).color;
    sp.title = `${l.name} 겹`;
    flat.append(sp);
  }
}

function featureRows(entry) {
  const table = $('feat-table');
  table.textContent = '';
  const hints = $('hint-list');
  hints.textContent = '';
  const thead = make('thead');
  const hr = make('tr');
  const tbody = make('tbody');
  const hint = (name, why) => { const li = make('li'); li.append(make('span', 'k', name), make('span', '', why)); hints.append(li); };
  if (entry.kind === 'solo') {
    ['특징', '쓴 횟수', '헷갈린 자리'].forEach((h) => hr.append(make('th', '', h)));
    const sc = scanText(entry.original);
    FEATURES.forEach((f) => {
      const tr = make('tr');
      tr.append(make('th', '', f.name), make('td', 'num', String(sc[f.id].uses)), make('td', 'num', String(sc[f.id].errors.length)));
      tbody.append(tr);
      sc[f.id].errors.forEach((er) => hint(f.name, er.why));
    });
  } else {
    ['특징', '겹들이 고친 자리', '원문', '맨 위 글'].forEach((h) => hr.append(make('th', '', h)));
    const totals = fixTotals(entry);
    const so = scanText(entry.original);
    const st = scanText(topText(entry));
    const cell = (sc) => (sc.uses || sc.errors.length ? `${sc.uses}번 중 ${sc.errors.length}번 헷갈림` : '없음');
    FEATURES.forEach((f) => {
      const tr = make('tr');
      tr.dataset.feature = f.id;
      tr.append(make('th', '', f.name), make('td', 'num fix', String(totals[f.id])), make('td', '', cell(so[f.id])), make('td', '', cell(st[f.id])));
      tbody.append(tr);
      so[f.id].errors.forEach((er) => hint(f.name, er.why));
    });
    const tr = make('tr', 'other');
    tr.append(make('th', '', '그 밖의 고침'), make('td', 'num', String(totals.other)), make('td', 'dim', '문장 다듬기, 문장부호'), make('td', '', ''));
    tbody.append(tr);
  }
  thead.append(hr);
  table.append(thead, tbody);
}

function renderLayers(entry) {
  const list = $('layer-list');
  list.textContent = '';
  const stats = layerStats(entry);
  entry.layers.forEach((l, i) => {
    const w = whoOf(l.who);
    const s = stats[i];
    const li = make('li', 'layer-item');
    li.dataset.color = w.color;
    const name = make('span', 'layer-name', `${i + 1}. ${l.name}`);
    name.append(make('small', '', w.colorName));
    const n = make('span', 'layer-spots', `고친 자리 ${s.spots}곳`);
    n.dataset.spots = String(s.spots);
    const parts = FEATURES.filter((f) => s.byFeature[f.id]).map((f) => `${f.name} ${s.byFeature[f.id]}`);
    if (s.byFeature.other) parts.push(`그 밖의 고침 ${s.byFeature.other}`);
    li.append(name, n, make('span', 'layer-detail', parts.join(', ')));
    if (s.broken) li.append(make('span', 'layer-detail warn', '아래 글과 맞지 않아 쌓지 못한 겹이에요.'));
    list.append(li);
  });
  $('layer-count').textContent = String(entry.layers.length);
  $('layers-empty').hidden = entry.layers.length > 0;
  $('spread-btn').disabled = entry.layers.length === 0;
  $('pop-layer').disabled = entry.layers.length === 0;
  // 겹 펼치기 단추 뒤로 이 글의 겹 색이 한 장씩 비친다
  const edge = entry.layers.slice(0, 4).map((l, i) => {
    const c = { lime: '143 209 79', sky: '90 180 240', violet: '167 139 250', orange: '251 146 60' }[whoOf(l.who).color];
    return `${(i + 1) * 4}px ${-(i + 1) * 4}px 0 0 rgb(${c} / 0.85)`;
  });
  $('spread-btn').style.setProperty('--films', edge.length ? edge.join(', ') : 'none');
}

function renderEditor() {
  const entry = current();
  $('welcome').hidden = !!entry;
  $('editor').hidden = !entry;
  if (!entry) return;
  const solo = entry.kind === 'solo';
  if (document.activeElement !== $('entry-title')) $('entry-title').value = entry.title;
  $('entry-date').value = entry.date;
  $('solo-mark').hidden = !solo;

  const hasLayers = entry.layers.length > 0;
  const orig = $('original');
  orig.readOnly = solo;
  orig.hidden = hasLayers;
  if (document.activeElement !== orig) orig.value = entry.original;
  $('flat').hidden = !hasLayers;
  $('view-seg').hidden = !hasLayers;
  $('seg-top').setAttribute('aria-pressed', String(ui.view === 'top'));
  $('seg-orig').setAttribute('aria-pressed', String(ui.view === 'orig'));
  if (solo) {
    $('paper-label').textContent = '혼자 쓴 글';
    $('paper-note').textContent = '';
  } else if (hasLayers) {
    $('paper-label').textContent = ui.view === 'top' ? '맨 위 글: 색 밑줄은 겹이 넣은 글자' : '원문: 아이가 쓴 그대로';
    $('paper-note').textContent = '겹이 있는 동안에는 원문을 고칠 수 없어요. 고치려면 겹을 모두 떼어 내세요.';
    renderFlat(entry);
  } else {
    $('paper-label').textContent = '원문';
    $('paper-note').textContent = '틀린 곳도 고치지 않고 적어 주세요. 이 칸은 맞춤법 밑줄을 꺼 두었어요.';
  }
  $('layers-box').hidden = solo;
  $('add-box').hidden = solo;
  $('lock-box').hidden = !solo;
  if (!solo) {
    renderLayers(entry);
    // 붙여 넣기 칸에는 지금 맨 위 글을 미리 넣어 둔다(고친 글을 통째로 붙여 넣어도, 직접 고쳐도 된다)
    if (ui.pastedFor !== `${entry.id}:${entry.layers.length}`) {
      $('pasted').value = topText(entry);
      ui.pastedFor = `${entry.id}:${entry.layers.length}`;
    }
  }
  featureRows(entry);
}

function lastSolo() {
  return state.entries.filter((e) => e.kind === 'solo' && !e.sample).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
}

function renderDue() {
  const due = state.entries.length > 0 && soloDue(state, TODAY);
  $('solo-due').hidden = !due;
  if (!due) return;
  const last = lastSolo();
  $('due-why').textContent = last ? `마지막으로 혼자 쓴 날은 ${fmtDate(last.date)}이에요.` : '아직 혼자 쓴 글이 없어요.';
}

function renderAll() {
  renderShelf();
  renderEditor();
  renderDue();
}

function newEntry() {
  const e = { id: newId('entry'), kind: 'helped', title: '', date: TODAY, original: '', layers: [], createdAt: Date.now() };
  state.entries.push(e);
  state.currentId = e.id;
  ui.pastedFor = null;
  ui.view = 'top';
  persist();
  showTab('notebook');
  $('entry-title').focus();
}
$('new-entry').addEventListener('click', newEntry);
$('welcome-new').addEventListener('click', newEntry);

$('entry-title').addEventListener('input', (ev) => { const e = current(); if (!e) return; e.title = ev.target.value; persist(); renderShelf(); });
$('entry-date').addEventListener('change', (ev) => { const e = current(); if (!e || !ev.target.value) return; e.date = ev.target.value; persist(); renderShelf(); renderDue(); });
$('original').addEventListener('input', (ev) => {
  const e = current();
  if (!e || e.layers.length || e.kind === 'solo') return;
  e.original = ev.target.value.replace(/\r\n?/g, '\n');
  $('pasted').value = e.original;
  ui.pastedFor = `${e.id}:0`;
  persist();
  featureRows(e);
});
$('seg-top').addEventListener('click', () => { ui.view = 'top'; renderEditor(); });
$('seg-orig').addEventListener('click', () => { ui.view = 'orig'; renderEditor(); });

$('add-layer').addEventListener('click', () => {
  const e = current();
  if (!e) return;
  if (!e.original.trim()) { flash('add-msg', '먼저 원문을 적어 주세요.', true); $('original').focus(); return; }
  const pasted = $('pasted').value;
  if (!pasted.trim()) { flash('add-msg', '고친 글을 붙여 넣어 주세요.', true); $('pasted').focus(); return; }
  const layer = makeLayer(e, pasted, ui.who, $('layer-name').value);
  if (!layer) { flash('add-msg', '바뀐 곳이 없어요. 고친 글이 맞는지 확인해 주세요.', true); return; }
  e.layers.push(layer);
  persist(true);
  renderAll();
  flash('add-msg', `${whoOf(layer.who).colorName} 겹을 붙였어요. 고친 자리 ${layer.edits.length}곳.`);
});
armed($('pop-layer'), '맨 위 겹 떼기', '한 번 더 누르면 뗍니다', () => {
  const e = current();
  if (!e || !e.layers.length) return;
  const l = e.layers.pop();
  persist(true);
  renderAll();
  flash('add-msg', `'${l.name}' 겹을 뗐어요.`);
});
armed($('delete-entry'), '이 글 지우기', '한 번 더 누르면 지웁니다', () => {
  const e = current();
  if (!e) return;
  state.entries = state.entries.filter((x) => x.id !== e.id);
  state.currentId = sortedEntries()[0]?.id || null;
  persist(true);
  renderAll();
});

$('spread-btn').addEventListener('click', () => { const e = current(); if (e) openSpread(e); });

// ── 보기 글·내보내기·들여오기 ───────────────────────────
function addSamples() {
  const s = makeSamples();
  state.entries.push(...s);
  state.currentId = s.filter((e) => e.kind === 'helped').at(-1).id;
  ui.pastedFor = null;
  persist(true);
  renderAll();
  shelfMsg(`가상의 5학년 한 학기를 넣었어요. 도움 받은 글 ${SAMPLE_COUNTS.helped}편, 혼자 쓴 글 ${SAMPLE_COUNTS.solo}편.`);
}
$('sample-btn').addEventListener('click', addSamples);
$('welcome-sample').addEventListener('click', addSamples);
$('sample-clear').addEventListener('click', () => {
  state.entries = state.entries.filter((e) => !e.sample);
  if (!current()) state.currentId = sortedEntries()[0]?.id || null;
  persist(true);
  renderAll();
  shelfMsg('보기 글을 지웠어요.');
});
$('export-btn').addEventListener('click', () => {
  const blob = new Blob([serialize(state)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `두겹공책-${TODAY}.json`;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
});
$('import-file').addEventListener('change', async (ev) => {
  const file = ev.target.files?.[0];
  ev.target.value = '';
  if (!file) return;
  try {
    const n = mergeImport(state, await file.text());
    persist(true);
    renderAll();
    shelfMsg(`글 ${n}편을 들여왔어요.`);
  } catch {
    shelfMsg('공책 파일을 읽지 못했어요. 이 앱에서 내보낸 .json 파일인지 확인해 주세요.');
  }
});
let shelfTimer = 0;
function shelfMsg(text) {
  $('shelf-msg').textContent = text;
  clearTimeout(shelfTimer);
  shelfTimer = setTimeout(() => { $('shelf-msg').textContent = ''; }, 6000);
}

// ── 도움 없이 쓰기 알림 ─────────────────────────────────
$('due-go').addEventListener('click', () => showTab('solo'));
$('due-later').addEventListener('click', () => { state.settings.snoozeUntil = addDays(TODAY, 1); persist(); renderDue(); });

// ── 도움 없이 쓰기 화면 ─────────────────────────────────
function renderSolo() {
  const draft = state.soloDraft || {};
  if (document.activeElement !== $('solo-title')) $('solo-title').value = draft.title || '';
  $('solo-date').value = draft.date || TODAY;
  if (document.activeElement !== $('solo-text')) $('solo-text').value = draft.text || '';
  const solos = state.entries.filter((e) => e.kind === 'solo').sort((a, b) => (a.date < b.date ? 1 : -1));
  const last = lastSolo();
  $('solo-next').textContent = last
    ? `2주에 한 번. 다음은 ${fmtDate(addDays(last.date, state.settings.soloEveryDays))}쯤`
    : '2주에 한 번';
  const list = $('solo-list');
  list.textContent = '';
  if (!solos.length) list.append(make('li', 'quiet', '아직 없어요.'));
  for (const e of solos) {
    const li = make('li');
    const b = make('button', 'solo-item');
    b.append(make('span', 'entry-date', fmtDate(e.date)), make('span', 'entry-title', e.title || '제목 없음'));
    if (e.sample) b.append(make('span', 'tag-sample', '보기 글'));
    b.addEventListener('click', () => { state.currentId = e.id; persist(); showTab('notebook'); });
    li.append(b);
    list.append(li);
  }
}
const saveDraft = () => {
  state.soloDraft = { title: $('solo-title').value, date: $('solo-date').value || TODAY, text: $('solo-text').value };
  persist();
};
['solo-title', 'solo-text'].forEach((id) => $(id).addEventListener('input', saveDraft));
$('solo-date').addEventListener('change', saveDraft);
// 붙여 넣기를 막는다(다른 곳에서 고친 글이 들어오지 않게)
$('solo-text').addEventListener('paste', (ev) => { ev.preventDefault(); flash('solo-msg', '여기서는 붙여 넣을 수 없어요. 직접 써 주세요.', true); });
$('solo-save').addEventListener('click', () => {
  const text = $('solo-text').value.replace(/\r\n?/g, '\n');
  if (!text.trim()) { flash('solo-msg', '아직 쓴 글이 없어요.', true); $('solo-text').focus(); return; }
  const e = { id: newId('entry'), kind: 'solo', title: $('solo-title').value.trim(), date: $('solo-date').value || TODAY, original: text, layers: [], done: true, createdAt: Date.now() };
  state.entries.push(e);
  state.soloDraft = null;
  state.settings.snoozeUntil = null;
  persist(true);
  const sc = scanText(text);
  const res = $('solo-result');
  res.hidden = false;
  res.textContent = '';
  res.append(make('h3', '', '공책에 남겼어요.'));
  const ul = make('ul');
  FEATURES.forEach((f) => {
    const s = sc[f.id];
    const li = make('li');
    const good = s.uses - s.errors.length;
    li.append(make('b', '', f.name), document.createTextNode(!s.uses ? ': 이번 글에는 나오지 않았어요.'
      : !good ? `: ${s.uses}번 썼어요. 아직 헷갈리는 중이에요.`
        : `: ${s.uses}번 중 ${good}번을 스스로 바르게 썼어요.`));
    ul.append(li);
  });
  res.append(ul, make('p', 'quiet', '한 편으로는 판단하지 않아요. 여러 편이 모이면 두 줄에서 함께 봐요.'));
  flash('solo-msg', '');
  renderSolo();
  renderShelf();
});

// ── 두 줄 ───────────────────────────────────────────────
function renderLines() {
  const box = $('charts');
  box.textContent = '';
  const usable = state.entries.filter((e) => (e.kind === 'solo' ? e.original : topText(e)).trim());
  $('lines-empty').hidden = usable.length > 0;
  $('summary').hidden = usable.length === 0;
  box.hidden = usable.length === 0;
  if (!usable.length) return;
  const charts = allCharts(state.entries);
  const groups = { 'not-yet': [], growing: [], owned: [], hold: [] };
  for (const c of charts) {
    const row = make('article', `chart-row v-${c.verdict.kind}`);
    row.dataset.feature = c.feature.id;
    const side = make('div', 'chart-side');
    side.append(make('h3', '', c.feature.name), make('span', `verdict v-${c.verdict.kind}`, c.verdict.label), make('p', 'why', c.verdict.why));
    const counts = make('ul', 'counts');
    counts.append(
      make('li', '', `혼자 쓴 글 ${c.totals.solo.entries}편, ${c.totals.solo.uses}번 나옴`),
      make('li', 'c', `고쳐진 글 ${c.totals.helped.entries}편, ${c.totals.helped.uses}번 나옴`),
    );
    side.append(counts, make('p', 'chart-hint', c.feature.hint));
    const main = make('div', 'chart-main');
    row.append(side, main);
    box.append(row);
    main.append(drawChart(c, c.feature.name, main.clientWidth || 460));
    // 숫자로 보기(화면 읽기 프로그램용)
    const det = make('details', 'num-table');
    det.append(make('summary', '', '숫자로 보기'));
    const t = make('table');
    const hr = make('tr');
    ['날짜', '글', '나온 횟수', '헷갈린 횟수'].forEach((h) => hr.append(make('th', '', h)));
    t.append(hr);
    [...c.solo.map((p) => ({ ...p, k: '혼자' })), ...c.helped.map((p) => ({ ...p, k: '고쳐진 글' }))]
      .sort((a, b) => (a.date < b.date ? -1 : 1))
      .forEach((p) => { const tr = make('tr'); [fmtDate(p.date), p.k, p.uses, p.errors].forEach((v) => tr.append(make('td', '', String(v)))); t.append(tr); });
    det.append(t);
    main.append(det);
    groups[c.verdict.kind].push(c);
  }
  const sum = $('summary-body');
  sum.textContent = '';
  const names = (list) => list.map((c) => c.feature.name).join(', ');
  const line = (title, list) => { if (!list.length) return; const p = make('p'); p.append(make('b', '', `${title}: `), document.createTextNode(names(list))); sum.append(p); };
  const soloN = state.entries.filter((e) => e.kind === 'solo').length;
  const helpedN = state.entries.length - soloN;
  line('아직 아이 것이 아닌 것', groups['not-yet']);
  line('자라는 중', groups.growing);
  line('이미 아이 것이 된 것', groups.owned);
  line('판단 보류', groups.hold);
  if (groups['not-yet'].length) {
    sum.append(make('p', 'next', `다음에 혼자 연습해 볼 것: ${names(groups['not-yet'])}. 고쳐 주기 전에 아이가 먼저 살펴보게 해 주세요.`));
  }
  sum.append(make('p', 'fine', `도움 받은 글 ${helpedN}편, 혼자 쓴 글 ${soloN}편. 형태소 분석 없이 규칙으로 센 수라 놓친 자리가 있을 수 있어요. 판단에는 최근 ${RECENT}편씩만 쓰고, 혼자 쓴 글이 ${MIN_SOLO}편보다 적거나 그 특징이 ${MIN_USES}번보다 적게 나오면 판단하지 않아요.`));
}
$('print-btn').addEventListener('click', () => window.print());
// 그래프는 실제 너비로 그리므로, 너비가 바뀌면 다시 그린다
let linesW = 0;
let linesTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(linesTimer);
  linesTimer = setTimeout(() => {
    if ($('view-lines').hidden || $('charts').clientWidth === linesW) return;
    linesW = $('charts').clientWidth;
    renderLines();
  }, 150);
});

// ── 소리 ────────────────────────────────────────────────
$('sound-toggle').checked = state.settings.sound;
$('sound-toggle').addEventListener('change', (ev) => { state.settings.sound = ev.target.checked; setSound(state.settings.sound); persist(); });

// ── 시작 ────────────────────────────────────────────────
initSpread();
renderWhoRow();
$('layer-name').value = whoOf(ui.who).label;
if (!current() && state.entries.length) state.currentId = sortedEntries()[0].id;
renderAll();
if (state.migrated) shelfMsg(`예전 공책 ${state.migrated}편을 새 저장 공간(IndexedDB)으로 옮겼어요.`);
document.documentElement.dataset.store = store.kind; // 시험용 표시

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
