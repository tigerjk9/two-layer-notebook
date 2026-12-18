// 겹 모형: 원문(맨 아래 연필층) 위에 '누가 고쳤는지'마다 겹을 하나씩 쌓는다.
// 겹 i 의 고친 자리(edits)는 '겹 i 바로 아래까지 쌓인 글' 기준이다.
// 원문과 겹들(고친 자리 목록)만 저장하고, 각 층의 글은 언제든 다시 계산한다.

import { applyEdits, chars, computeEdits } from './diff.js';
import { classifyEdit, scanText, FEATURES } from './features.js';

export const WHO = [
  { id: 'spell', label: '맞춤법 검사기', color: 'lime', colorName: '연두' },
  { id: 'guardian', label: '보호자', color: 'sky', colorName: '하늘' },
  { id: 'ai', label: 'AI', color: 'violet', colorName: '보라' },
  { id: 'teacher', label: '선생님', color: 'orange', colorName: '주황' },
];
export const whoOf = (id) => WHO.find((w) => w.id === id) || WHO[1];

let seq = 0;
export const newId = (p = 'id') => `${p}-${Date.now().toString(36)}-${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** 맨 위까지 쌓인 글 */
export function topText(entry) {
  return stack(entry).texts.at(-1);
}

/**
 * 원문 위에 겹을 차례로 쌓는다.
 * 반환:
 *  texts[i]   — 겹 i 를 붙이기 전 글(texts[0] = 원문, texts[n] = 맨 위 글)
 *  owner      — 맨 위 글의 글자마다 '누가 넣은 글자인지'(-1 = 아이 원문, 0.. = 겹 번호)
 *  touched    — 원문 글자마다 처음 지우거나 바꾼 겹 번호(-1 = 끝까지 그대로 = 아이가 혼자 쓴 부분)
 *  gaps       — 원문 글자 앞 틈에 처음 글을 넣은 겹 번호 { [원문 위치]: 겹 번호 } (끝 틈은 원문 길이)
 *  ownerAt[i] — 겹 i 를 붙이기 전 글의 글자 주인
 *  originAt[i] — 겹 i 를 붙이기 전 글의 글자마다 원문 위치(-1 = 앞 겹이 넣은 글자). 겹 펼치기에서 필름을 원문 배치로 그릴 때 쓴다
 *  broken     — 맞지 않아 쌓지 못한 첫 겹 번호(없으면 -1)
 */
export function stack(entry) {
  const original = entry.original ?? '';
  let C = chars(original);
  let origin = C.map((_, i) => i);
  let owner = C.map(() => -1);
  const touched = C.map(() => -1);
  const gaps = {};
  const texts = [original];
  const ownerAt = [owner.slice()];
  const originAt = [];
  let broken = -1;
  (entry.layers || []).forEach((layer, li) => {
    if (broken >= 0) return;
    const src = C.join('');
    try { applyEdits(src, layer.edits); } catch { broken = li; return; }
    originAt.push(origin.slice());
    const nextC = []; const nextO = []; const nextW = [];
    let i = 0;
    const sorted = [...layer.edits].sort((a, b) => a.pos - b.pos);
    for (const e of sorted) {
      while (i < e.pos) { nextC.push(C[i]); nextO.push(origin[i]); nextW.push(owner[i]); i++; }
      const dl = chars(e.del).length;
      for (let k = 0; k < dl; k++) {
        const o = origin[i + k];
        if (o >= 0 && touched[o] < 0) touched[o] = li;
      }
      if (dl === 0 && e.ins) {
        // 넣기만 한 자리: 다음에 오는 원문 글자 앞 틈으로 기록
        let k = i; while (k < origin.length && origin[k] < 0) k++;
        const gapAt = k < origin.length ? origin[k] : chars(original).length;
        if (gaps[gapAt] === undefined) gaps[gapAt] = li;
      }
      i += dl;
      for (const c of chars(e.ins)) { nextC.push(c); nextO.push(-1); nextW.push(li); }
    }
    while (i < C.length) { nextC.push(C[i]); nextO.push(origin[i]); nextW.push(owner[i]); i++; }
    C = nextC; origin = nextO; owner = nextW;
    texts.push(C.join(''));
    ownerAt.push(owner.slice());
  });
  return { texts, owner, touched, gaps, ownerAt, originAt, broken };
}

/** 붙여 넣은 고친 글로 새 겹을 만든다. 바뀐 곳이 없으면 null */
export function makeLayer(entry, pasted, who, name, now = Date.now()) {
  const base = topText(entry);
  const target = String(pasted ?? '').replace(/\r\n?/g, '\n');
  const edits = computeEdits(base, target);
  if (!edits.length) return null;
  const w = whoOf(who);
  return { id: newId('layer'), who: w.id, name: (name || '').trim() || w.label, edits, createdAt: now };
}

/** 겹마다 고친 자리 수와 특징별 고침 수 */
export function layerStats(entry) {
  const st = stack(entry);
  return (entry.layers || []).map((layer, li) => {
    const src = st.texts[li];
    const scan = src !== undefined ? scanText(src) : null;
    const byFeature = { dwe: 0, an: 0, space: 0, other: 0 };
    const kinds = layer.edits.map((e) => {
      const cats = classifyEdit(e, scan);
      cats.forEach((c) => { byFeature[c]++; });
      return cats;
    });
    return { id: layer.id, spots: layer.edits.length, byFeature, kinds, broken: st.broken >= 0 && li >= st.broken };
  });
}

/** 글 전체에서 겹들이 고친 특징 수 합계 */
export function fixTotals(entry) {
  const t = { dwe: 0, an: 0, space: 0, other: 0, spots: 0 };
  for (const s of layerStats(entry)) {
    t.spots += s.spots;
    for (const k of Object.keys(s.byFeature)) t[k] += s.byFeature[k];
  }
  return t;
}

/** 원문 중 아이가 혼자 쓴 채로 끝까지 남은 글자 수 */
export function ownShare(entry) {
  const st = stack(entry);
  const visible = chars(entry.original).filter((c) => !/\s/u.test(c)).length;
  let kept = 0;
  chars(entry.original).forEach((c, i) => { if (!/\s/u.test(c) && st.touched[i] < 0) kept++; });
  return { kept, total: visible };
}

export const featureNames = Object.fromEntries(FEATURES.map((f) => [f.id, f.name]));
