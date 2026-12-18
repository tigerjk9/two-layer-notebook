// 화면에 그릴 글 조각(순수 함수). DOM은 main.js/spread.js가 만든다.
import { chars } from './diff.js';

/** 겹 한 장: 아래 글(src) 위에서 고친 자리만 빛나고 나머지는 투명. [{type:'same'|'del'|'ins', text, edit?}] */
export function filmSegments(src, edits) {
  const S = chars(src);
  const out = [];
  const push = (type, text, edit) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && last.type === type && last.edit === edit) last.text += text;
    else out.push(edit === undefined ? { type, text } : { type, text, edit });
  };
  let i = 0;
  [...edits].sort((a, b) => a.pos - b.pos).forEach((e, k) => {
    push('same', S.slice(i, e.pos).join(''));
    push('del', e.del, k); // edit: 몇 번째 고친 자리인지(지움+넣음이 한 자리)
    push('ins', e.ins, k);
    i = e.pos + chars(e.del).length;
  });
  push('same', S.slice(i).join(''));
  return out;
}

/** 맨 위 글을 '누가 넣은 글자인지'로 묶는다. [{text, owner}] (owner -1 = 아이 원문) */
export function ownerSegments(text, owner) {
  const C = chars(text);
  const out = [];
  C.forEach((c, i) => {
    const o = owner[i] ?? -1;
    const last = out[out.length - 1];
    if (last && last.owner === o) last.text += c; else out.push({ text: c, owner: o });
  });
  return out;
}

/**
 * 원문 장: 글자마다 끝까지 그대로 남았는지(own) 또는 어느 겹이 처음 고쳤는지(touched),
 * 그리고 글자 앞 틈에 무언가 넣어졌는지(gap). [{text, touched, gap}]
 */
export function originalSegments(original, touched, gaps) {
  const C = chars(original);
  const out = [];
  C.forEach((c, i) => {
    const t = touched[i] ?? -1;
    const gap = gaps[i];
    const last = out[out.length - 1];
    if (last && last.touched === t && gap === undefined) last.text += c;
    else out.push({ text: c, touched: t, gap });
  });
  if (gaps[C.length] !== undefined) out.push({ text: '', touched: -1, gap: gaps[C.length] });
  return out;
}

/**
 * 고친 자리 하나를 필름 위 작은 글씨로: 띄어 씀 ∨, 붙여 씀 ⌒(원고지 교정 부호), 지움은 빈 글(필름에서 줄을 긋는다).
 * 반환 { text, cut } — cut: 지우기만 한 자리
 */
export function editLabel(del, ins) {
  const d = String(del ?? '');
  const n = String(ins ?? '');
  if (!n) return { text: /^\s+$/u.test(d) ? '⌒' : '', cut: !/^\s+$/u.test(d) };
  const shown = n.replace(/\s+/gu, ' ').trim();
  if (!shown) return { text: '∨', cut: false };
  const C = chars(shown);
  return { text: C.length > 10 ? `${C.slice(0, 9).join('')}…` : shown, cut: false };
}

/**
 * 겹 한 장을 '원문과 똑같은 글자 배치'로 그릴 조각.
 * 필름 위 글은 원문 글자 그대로(화면에서는 투명)라서, 원문 장과 줄바꿈·글자 위치가 똑같다.
 * 그 위에 이 겹이 고친 원문 글자만 빛나고, 고친 글은 작은 글씨(label)로 얹는다.
 *
 * original: 원문, edits: 이 겹의 고친 자리(이 겹 바로 아래 글 기준), origin: 그 글의 글자마다 원문 위치(-1 = 앞 겹이 넣은 글자)
 * 반환 [{ text, a, b, edit?, label?, cut?, gap?, gapLabel?, gapEnd?, gapEndLabel? }]
 *   a, b  — 원문에서 이 조각의 자리(코드 포인트, b는 끝 다음)
 *   edit  — 이 조각 글자를 지우거나 바꾼 고친 자리 번호(라벨은 그 자리의 첫 조각에만)
 *   gap   — 이 조각 첫 글자 앞 틈에 글을 넣은 고친 자리 번호(앞 겹이 넣은 글만 고친 자리도 여기로 모은다)
 *   gapEnd — 글 끝에 넣은 고친 자리 번호(마지막 조각에만)
 */
export function filmOverlay(original, edits, origin) {
  const C = chars(original);
  const n = C.length;
  const hit = new Array(n).fill(-1);
  const gapAt = new Map(); // 원문 위치(0..n) → { k, del, ins }
  [...edits].sort((x, y) => x.pos - y.pos).forEach((e, k) => {
    const dl = chars(e.del).length;
    const own = [];
    for (let j = e.pos; j < e.pos + dl; j++) if (origin[j] >= 0) own.push(origin[j]);
    if (own.length) { own.forEach((o) => { if (hit[o] < 0) hit[o] = k; }); return; }
    // 원문 글자를 건드리지 않은 고침: 바로 뒤 원문 글자 앞 틈(없으면 글 끝)
    let j = e.pos + dl;
    while (j < origin.length && !(origin[j] >= 0)) j++;
    const at = j < origin.length ? origin[j] : n;
    const prev = gapAt.get(at);
    gapAt.set(at, prev ? { k: prev.k, del: prev.del + e.del, ins: prev.ins + e.ins } : { k, del: e.del, ins: e.ins });
  });
  const editOf = new Map([...edits].sort((x, y) => x.pos - y.pos).map((e, k) => [k, e]));
  const labeled = new Set();
  const out = [];
  for (let i = 0; i < n; i++) {
    const g = gapAt.get(i);
    const k = hit[i] >= 0 ? hit[i] : undefined;
    const last = out[out.length - 1];
    if (last && last.edit === k && !g) { last.text += C[i]; last.b = i + 1; continue; }
    const seg = { text: C[i], a: i, b: i + 1 };
    if (k !== undefined) {
      seg.edit = k;
      if (!labeled.has(k)) {
        labeled.add(k);
        const e = editOf.get(k);
        const lab = editLabel(e.del, e.ins);
        seg.label = lab.text;
        if (lab.cut) seg.cut = true;
      }
    }
    if (g) { seg.gap = g.k; seg.gapLabel = editLabel(g.del, g.ins).text || '⌒'; }
    out.push(seg);
  }
  const end = gapAt.get(n);
  if (end && out.length) {
    const last = out[out.length - 1];
    last.gapEnd = end.k;
    last.gapEndLabel = editLabel(end.del, end.ins).text || '⌒';
  }
  return out.flatMap(splitMarked);
}

/**
 * 틈 표시·작은 글씨가 붙은 조각은 그 글자 하나만 따로 뗀다.
 * 여러 줄에 걸친 inline 조각 안의 absolute 요소는 자리가 일정하지 않기 때문이다(글자 하나는 줄을 넘지 않는다).
 */
function splitMarked(seg) {
  const C = chars(seg.text);
  if (C.length < 2) return [seg];
  const pieces = [];
  let rest = { ...seg };
  if (seg.gap !== undefined || seg.label !== undefined) {
    const head = { ...seg, text: C[0], b: seg.a + 1 };
    delete head.gapEnd; delete head.gapEndLabel;
    pieces.push(head);
    rest = { text: C.slice(1).join(''), a: seg.a + 1, b: seg.b };
    if (seg.edit !== undefined) rest.edit = seg.edit;
    if (seg.gapEnd !== undefined) { rest.gapEnd = seg.gapEnd; rest.gapEndLabel = seg.gapEndLabel; }
  }
  const R = chars(rest.text);
  if (rest.gapEnd !== undefined && R.length > 1) {
    const body = { ...rest, text: R.slice(0, -1).join(''), b: rest.b - 1 };
    delete body.gapEnd; delete body.gapEndLabel;
    const tail = { text: R.at(-1), a: rest.b - 1, b: rest.b, gapEnd: rest.gapEnd, gapEndLabel: rest.gapEndLabel };
    if (rest.edit !== undefined) tail.edit = rest.edit;
    pieces.push(body, tail);
  } else pieces.push(rest);
  return pieces;
}
