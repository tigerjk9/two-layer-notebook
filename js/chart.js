// '두 줄' 그래프를 SVG로 그린다: 연필선(혼자 쓴 글) vs 색연필선(고쳐진 최종본).
import { xOf } from './chartdata.js';

const NS = 'http://www.w3.org/2000/svg';
const PAD = { l: 46, r: 84, t: 16, b: 34 };
const el = (tag, attrs = {}, parent) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
};
const pct = (r) => `${Math.round(r * 100)}%`;
let uid = 0;

/** 손으로 그은 듯 조금 흔들리는 선 경로 */
function wobblyPath(pts, seed) {
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return (s / 2147483647) - 0.5; };
  let d = '';
  pts.forEach((p, i) => {
    if (i === 0) { d += `M${p.x.toFixed(1)},${p.y.toFixed(1)}`; return; }
    const q = pts[i - 1];
    const mx = (p.x + q.x) / 2 + rnd() * 3;
    const my = (p.y + q.y) / 2 + rnd() * 3;
    d += ` Q${mx.toFixed(1)},${my.toFixed(1)} ${p.x.toFixed(1)},${p.y.toFixed(1)}`;
  });
  return d;
}

function monthTicks(range) {
  if (!range) return [];
  const [fy, fm] = range.from.split('-').map(Number);
  const [ty, tm] = range.to.split('-').map(Number);
  const out = [];
  let y = fy; let m = fm;
  while (y < ty || (y === ty && m <= tm)) {
    const d = `${y}-${String(m).padStart(2, '0')}-01`;
    if (d >= range.from && d <= range.to) out.push({ date: d, label: `${m}월` });
    m++; if (m > 12) { m = 1; y++; }
    if (out.length > 24) break;
  }
  if (!out.length) out.push({ date: range.from, label: `${fm}월` });
  return out;
}

/** 특징 하나의 두 줄 그래프 SVG. width: 그려질 실제 너비(px) — 글자가 늘거나 줄지 않게 그 너비로 그린다 */
export function drawChart(data, featureName, width = 460) {
  const id = `c${uid++}`;
  const W = Math.max(280, Math.round(width));
  const H = Math.round(Math.min(250, Math.max(190, W * 0.36)));
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'chart-svg', role: 'img' });
  const solo = data.solo.filter((p) => p.rate !== null);
  const helped = data.helped.filter((p) => p.rate !== null);
  const label = `${featureName}: 혼자 쓴 글 ${data.totals.solo.entries}편에서 ${data.totals.solo.uses}번 중 ${data.totals.solo.errors}번, 고쳐진 글 ${data.totals.helped.entries}편에서 ${data.totals.helped.uses}번 중 ${data.totals.helped.errors}번 헷갈림`;
  el('title', {}, svg).textContent = label;
  const defs = el('defs', {}, svg);
  const f = el('filter', { id: `${id}-pencil`, x: '-5%', y: '-5%', width: '110%', height: '110%' }, defs);
  el('feTurbulence', { type: 'fractalNoise', baseFrequency: '0.9', numOctaves: '2', seed: '3', result: 'n' }, f);
  el('feDisplacementMap', { in: 'SourceGraphic', in2: 'n', scale: '2.4' }, f);

  const iw = W - PAD.l - PAD.r;
  const ih = H - PAD.t - PAD.b;
  const X = (date) => PAD.l + xOf(date, data.range) * iw;
  const Y = (r) => PAD.t + (1 - r) * ih;

  // 눈금(원고지 결처럼 옅은 선)
  const grid = el('g', { class: 'grid' }, svg);
  [0, 0.5, 1].forEach((r) => {
    el('line', { x1: PAD.l, x2: W - PAD.r, y1: Y(r), y2: Y(r) }, grid);
    el('text', { x: PAD.l - 8, y: Y(r) + 5, 'text-anchor': 'end', class: 'tick' }, grid).textContent = pct(r);
  });
  monthTicks(data.range).forEach((t) => {
    el('line', { x1: X(t.date), x2: X(t.date), y1: PAD.t, y2: H - PAD.b, class: 'vgrid' }, grid);
    el('text', { x: X(t.date), y: H - PAD.b + 22, 'text-anchor': 'middle', class: 'tick' }, grid).textContent = t.label;
  });

  const drawLine = (pts, cls, seed, mark) => {
    if (!pts.length) return null;
    const P = pts.map((p) => ({ x: X(p.date), y: Y(p.rate), p }));
    const g = el('g', { class: `series ${cls}` }, svg);
    if (P.length > 1) el('path', { d: wobblyPath(P, seed), filter: `url(#${id}-pencil)`, class: 'line' }, g);
    P.forEach(({ x, y, p }) => {
      const m = mark === 'circle'
        ? el('circle', { cx: x, cy: y, r: 5.5, class: 'dot' }, g)
        : el('rect', { x: x - 5, y: y - 5, width: 10, height: 10, rx: 1.5, class: 'dot' }, g);
      el('title', {}, m).textContent = `${p.date} · ${p.uses}번 중 ${p.errors}번 헷갈림${p.sample ? ' (보기 글)' : ''}`;
    });
    return P.at(-1);
  };
  const endH = drawLine(helped, 'crayon', 7, 'square');
  const endS = drawLine(solo, 'pencil', 11, 'circle');
  // 줄 끝 이름표(겹치면 위아래로 떼어 놓는다)
  const tags = [];
  if (endS) tags.push({ y: endS.y, x: endS.x, text: '혼자', cls: 'pencil' });
  if (endH) tags.push({ y: endH.y, x: endH.x, text: '고쳐진 글', cls: 'crayon' });
  if (tags.length === 2 && Math.abs(tags[0].y - tags[1].y) < 24) {
    const [a, b] = tags[0].y <= tags[1].y ? tags : [tags[1], tags[0]];
    const mid = (a.y + b.y) / 2; a.y = mid - 12; b.y = mid + 12;
  }
  tags.forEach((t) => {
    el('text', { x: W - PAD.r + 10, y: t.y + 5, class: `end-tag ${t.cls}` }, svg).textContent = t.text;
  });
  if (!solo.length && !helped.length) {
    el('text', { x: W / 2, y: H / 2, 'text-anchor': 'middle', class: 'tick' }, svg).textContent = '이 특징이 나온 글이 아직 없어요';
  }
  return svg;
}
