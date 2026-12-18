// '두 줄' 그래프의 자료: 특징마다 '고쳐진 글(제출한 최종본)'과 '혼자 쓴 글'에서
// 규칙으로 짐작한 헷갈린 비율을 날짜 순으로 늘어놓고, 표본 수와 판단(또는 판단 보류)을 붙인다.

import { scanText, summarize, FEATURES } from './features.js';
import { topText } from './layers.js';

export const MIN_SOLO = 3; // 혼자 쓴 글이 이보다 적으면 판단을 보류한다(진단의 불확실성)
export const RECENT = 5; // 판단에는 최근 5편까지만 쓴다
export const MIN_USES = 3; // 이 특징이 최근 혼자 쓴 글에 나온 횟수가 이보다 적어도 보류

const textOf = (entry) => (entry.kind === 'solo' ? entry.original : topText(entry));

/** 글마다 특징별 {uses, errors} (계산이 무거우므로 글 내용으로 기억해 둔다) */
const memo = new Map();
export function entryFeatures(entry) {
  const t = textOf(entry) || '';
  if (memo.has(t)) return memo.get(t);
  const s = summarize(scanText(t));
  if (memo.size > 500) memo.clear();
  memo.set(t, s);
  return s;
}

const sum = (pts) => pts.reduce((a, p) => ({ entries: a.entries + 1, uses: a.uses + p.uses, errors: a.errors + p.errors }), { entries: 0, uses: 0, errors: 0 });
export const rate = (t) => (t.uses > 0 ? t.errors / t.uses : null);

/** 한 특징의 두 줄 자료 */
export function chartData(entries, featureId) {
  const usable = (entries || []).filter((e) => (textOf(e) || '').trim());
  const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.createdAt || 0) - (b.createdAt || 0));
  const toPoint = (e) => {
    const f = entryFeatures(e)[featureId];
    return { id: e.id, date: e.date, uses: f.uses, errors: f.errors, rate: f.uses ? f.errors / f.uses : null, sample: !!e.sample };
  };
  const helped = usable.filter((e) => e.kind !== 'solo').sort(byDate).map(toPoint);
  const solo = usable.filter((e) => e.kind === 'solo').sort(byDate).map(toPoint);
  const totals = { helped: sum(helped), solo: sum(solo) };
  const recent = { helped: sum(helped.slice(-RECENT)), solo: sum(solo.slice(-RECENT)) };
  return { featureId, helped, solo, totals, recent, verdict: verdict(totals, recent), range: dateRange([...helped, ...solo]) };
}

export function verdict(totals, recent) {
  const n = totals.solo.entries;
  if (n < MIN_SOLO) {
    return { kind: 'hold', label: '판단 보류', why: `혼자 쓴 글이 ${n}편이에요. ${MIN_SOLO}편 이상 모이면 함께 살펴봐요.` };
  }
  if (recent.solo.uses < MIN_USES) {
    return { kind: 'hold', label: '판단 보류', why: `최근 혼자 쓴 글에 이 특징이 ${recent.solo.uses}번만 나왔어요. 더 모이면 살펴봐요.` };
  }
  const s = rate(recent.solo);
  const h = rate(recent.helped);
  const gap = h === null ? s : s - h;
  if (s >= 0.3 && gap >= 0.2) {
    return { kind: 'not-yet', label: '아직 아이 것이 아닌 것', why: `고쳐진 글에서는 잘 보이지 않지만, 혼자 쓴 글에서는 ${recent.solo.uses}번 중 ${recent.solo.errors}번 헷갈렸어요.` };
  }
  if (s <= 0.15) {
    return { kind: 'owned', label: '이미 아이 것이 된 것', why: `혼자 쓴 글에서도 ${recent.solo.uses}번 중 ${recent.solo.uses - recent.solo.errors}번을 스스로 바르게 썼어요.` };
  }
  return { kind: 'growing', label: '자라는 중', why: `혼자 쓴 글에서 ${recent.solo.uses}번 중 ${recent.solo.uses - recent.solo.errors}번을 바르게 썼어요. 조금 더 지켜봐요.` };
}

export function dateRange(points) {
  if (!points.length) return null;
  const ds = points.map((p) => p.date).sort();
  return { from: ds[0], to: ds.at(-1) };
}

/** 날짜 문자열을 [0,1] 가로 위치로 */
export function xOf(date, range) {
  if (!range || range.from === range.to) return 0.5;
  const t = (d) => Date.parse(`${d}T00:00:00Z`);
  return (t(date) - t(range.from)) / (t(range.to) - t(range.from));
}

/** 세 특징 모두 */
export function allCharts(entries) {
  return FEATURES.map((f) => ({ feature: f, ...chartData(entries, f.id) }));
}

/** 도움 없이 쓰기를 제안할 때인가: 마지막 혼자 쓴 글이 everyDays일 넘게 지났고, 미뤄 두지 않았을 때 */
export function soloDue(state, today) {
  const every = state.settings?.soloEveryDays ?? 14;
  if (state.settings?.snoozeUntil && state.settings.snoozeUntil > today) return false;
  const solos = state.entries.filter((e) => e.kind === 'solo' && !e.sample).map((e) => e.date).sort();
  if (!solos.length) return true;
  const days = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${solos.at(-1)}T00:00:00Z`)) / 86400000;
  return days >= every;
}
