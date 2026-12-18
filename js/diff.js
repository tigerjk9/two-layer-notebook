// 글자 단위 차이 비교 (Myers O(ND) 알고리즘을 직접 구현).
// 한글 음절·이모지가 쪼개지지 않게 문자열을 '코드 포인트' 배열로 바꿔서 비교한다.
// 결과는 '고친 자리(edit)' 목록: { pos, del, ins }
//   pos — 고치기 전 글(코드 포인트 기준)에서 고친 자리가 시작하는 위치
//   del — 그 자리에서 지운 글, ins — 그 자리에 넣은 글
// applyEdits(원래 글, edits) 를 하면 고친 글이 그대로 다시 만들어진다.

export const chars = (s) => Array.from(s ?? '');

/** Myers 차이 비교: 같은 글자는 'eq', 지운 글자 'del', 넣은 글자 'ins' 묶음 목록 */
export function diffOps(a, b, { maxD = 6000 } = {}) {
  const A = chars(a);
  const B = chars(b);
  // 앞뒤 같은 부분을 먼저 떼어 내면 일기처럼 대부분 같은 글이 훨씬 빨라진다.
  let pre = 0;
  while (pre < A.length && pre < B.length && A[pre] === B[pre]) pre++;
  let suf = 0;
  while (suf < A.length - pre && suf < B.length - pre && A[A.length - 1 - suf] === B[B.length - 1 - suf]) suf++;
  const a2 = A.slice(pre, A.length - suf);
  const b2 = B.slice(pre, B.length - suf);
  const mid = myers(a2, b2, maxD);
  const ops = [];
  const push = (type, arr) => {
    if (!arr.length) return;
    const last = ops[ops.length - 1];
    if (last && last.type === type) last.text += arr.join('');
    else ops.push({ type, text: arr.join('') });
  };
  push('eq', A.slice(0, pre));
  for (const op of mid) push(op.type, op.chars);
  push('eq', A.slice(A.length - suf));
  return ops;
}

function myers(A, B, maxD) {
  const N = A.length;
  const M = B.length;
  if (N === 0 && M === 0) return [];
  if (N === 0) return [{ type: 'ins', chars: B }];
  if (M === 0) return [{ type: 'del', chars: A }];
  const MAX = Math.min(N + M, maxD);
  const off = MAX + 1;
  let V = new Int32Array(2 * MAX + 3);
  V[off + 1] = 0;
  const trace = [];
  let found = -1;
  for (let d = 0; d <= MAX; d++) {
    trace.push(V.slice(off - d - 1, off + d + 2)); // k ∈ [-d-1, d+1] 만 담아 기억 공간을 아낀다
    for (let k = -d; k <= d; k += 2) {
      let x;
      if (k === -d || (k !== d && V[off + k - 1] < V[off + k + 1])) x = V[off + k + 1];
      else x = V[off + k - 1] + 1;
      let y = x - k;
      while (x < N && y < M && A[x] === B[y]) { x++; y++; }
      V[off + k] = x;
      if (x >= N && y >= M) { found = d; break; }
    }
    if (found >= 0) break;
  }
  if (found < 0) {
    // 너무 많이 달라 끝까지 따라가지 못하면 가운데를 통째로 바꾼 것으로 본다.
    return [{ type: 'del', chars: A }, { type: 'ins', chars: B }];
  }
  // 거꾸로 따라가며 경로를 되살린다.
  const out = [];
  let x = N;
  let y = M;
  for (let d = found; d > 0; d--) {
    const T = trace[d];
    const at = (kk) => T[kk + d + 1];
    const k = x - y;
    let prevK;
    if (k === -d || (k !== d && at(k - 1) < at(k + 1))) prevK = k + 1;
    else prevK = k - 1;
    const prevX = at(prevK);
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) { out.push({ type: 'eq', chars: [A[x - 1]] }); x--; y--; }
    if (x === prevX) { out.push({ type: 'ins', chars: [B[y - 1]] }); y--; }
    else { out.push({ type: 'del', chars: [A[x - 1]] }); x--; }
  }
  while (x > 0 && y > 0) { out.push({ type: 'eq', chars: [A[x - 1]] }); x--; y--; }
  out.reverse();
  return out;
}

/** 차이 묶음을 '고친 자리' 목록으로. 붙어 있는 지움·넣음은 한 자리로 합친다. */
export function opsToEdits(ops) {
  const edits = [];
  let pos = 0;
  let cur = null;
  for (const op of ops) {
    const n = chars(op.text).length;
    if (op.type === 'eq') {
      if (cur) { edits.push(cur); cur = null; }
      pos += n;
    } else {
      if (!cur) cur = { pos, del: '', ins: '' };
      if (op.type === 'del') { cur.del += op.text; pos += n; }
      else cur.ins += op.text;
    }
  }
  if (cur) edits.push(cur);
  return edits;
}

const size = (e) => Math.max(chars(e.del).length, chars(e.ins).length);

/**
 * 뜻 단위 정리: 두 고친 자리 사이에 낀 '같은 글'이 양쪽 고친 자리보다 짧으면 한 자리로 합친다.
 * (AI가 문장을 통째로 다듬었을 때 우연히 같은 글자 '다'·' ' 때문에 자리가 잘게 쪼개지는 것을 막는다.)
 * 한 글자 고침(되→돼) 두 개 사이의 한 글자는 합치지 않는다(같은 길이는 합치지 않음).
 */
export function cleanupEdits(edits, source) {
  const S = chars(source);
  let list = edits.map((e) => ({ ...e }));
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i + 1 < list.length; i++) {
      const a = list[i];
      const b = list[i + 1];
      const aEnd = a.pos + chars(a.del).length;
      const gap = b.pos - aEnd;
      if (gap < 0) continue;
      if (gap < Math.min(size(a), size(b))) {
        const eq = S.slice(aEnd, b.pos).join('');
        list.splice(i, 2, { pos: a.pos, del: a.del + eq + b.del, ins: a.ins + eq + b.ins });
        changed = true;
        break;
      }
    }
  }
  return list;
}

/** 두 글의 차이를 고친 자리 목록으로 */
export function computeEdits(source, target, opts = {}) {
  const edits = opsToEdits(diffOps(source, target, opts));
  return opts.cleanup === false ? edits : cleanupEdits(edits, source);
}

/** 고친 자리 목록을 원래 글에 적용한다. 원래 글과 맞지 않으면 오류를 던진다. */
export function applyEdits(source, edits) {
  const S = chars(source);
  const out = [];
  let i = 0;
  const sorted = [...edits].sort((x, y) => x.pos - y.pos);
  for (const e of sorted) {
    if (e.pos < i || e.pos > S.length) throw new Error('고친 자리가 서로 겹치거나 글 밖에 있어요');
    while (i < e.pos) out.push(S[i++]);
    const del = chars(e.del);
    for (let k = 0; k < del.length; k++) {
      if (S[i + k] !== del[k]) throw new Error('고친 자리가 원래 글과 맞지 않아요');
    }
    i += del.length;
    out.push(...chars(e.ins));
  }
  while (i < S.length) out.push(S[i++]);
  return out.join('');
}
