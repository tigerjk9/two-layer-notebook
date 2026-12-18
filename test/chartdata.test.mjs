import test from 'node:test';
import assert from 'node:assert/strict';
import { chartData, verdict, soloDue, xOf, allCharts, MIN_SOLO } from '../js/chartdata.js';
import { makeSamples } from '../js/samples.js';
import { computeEdits } from '../js/diff.js';

const solo = (id, date, original) => ({ id, kind: 'solo', date, original, layers: [], done: true });
const helped = (id, date, original, fixed) => ({ id, kind: 'helped', date, original, layers: fixed ? [{ id: `${id}l`, who: 'spell', name: '맞춤법 검사기', edits: computeEdits(original, fixed) }] : [] });

test('혼자 쓴 글이 3편 미만이면 판단 보류', () => {
  const es = [
    helped('h1', '2026-09-01', '가면 되요', '가면 돼요'),
    solo('s1', '2026-09-10', '가면 되요. 이제 됬다.'),
    solo('s2', '2026-09-20', '가면 되요.'),
  ];
  const c = chartData(es, 'dwe');
  assert.equal(c.totals.solo.entries, 2);
  assert.equal(c.verdict.kind, 'hold');
  assert.match(c.verdict.why, /2편/);
  assert.equal(MIN_SOLO, 3);
});

test('고쳐진 글은 깨끗한데 혼자 쓴 글은 헷갈리면 "아직 아이 것이 아닌 것"', () => {
  const es = [
    helped('h1', '2026-09-01', '가면 되요', '가면 돼요'),
    helped('h2', '2026-09-08', '다 됬다', '다 됐다'),
    solo('s1', '2026-09-10', '가면 되요.'),
    solo('s2', '2026-09-20', '이제 됬다. 가면 돼요.'),
    solo('s3', '2026-09-30', '가면 되요. 다 됐다.'),
  ];
  const c = chartData(es, 'dwe');
  assert.deepEqual(c.totals.helped, { entries: 2, uses: 2, errors: 0 });
  assert.deepEqual(c.totals.solo, { entries: 3, uses: 5, errors: 3 });
  assert.equal(c.verdict.kind, 'not-yet');
  assert.equal(c.verdict.label, '아직 아이 것이 아닌 것');
  // 고쳐진 글 줄은 겹을 다 쌓은 최종본 기준
  assert.deepEqual(c.helped.map((p) => p.rate), [0, 0]);
  assert.deepEqual(c.solo.map((p) => p.date), ['2026-09-10', '2026-09-20', '2026-09-30']);
});

test('판단 종류: 이미 아이 것 / 자라는 중 / 나온 횟수가 적으면 보류', () => {
  const T = (u, e) => ({ entries: 3, uses: u, errors: e });
  assert.equal(verdict({ solo: T(10, 1), helped: T(10, 0) }, { solo: T(10, 1), helped: T(10, 0) }).kind, 'owned');
  assert.equal(verdict({ solo: T(10, 2), helped: T(10, 0) }, { solo: T(10, 2), helped: T(10, 0) }).kind, 'growing');
  assert.equal(verdict({ solo: T(10, 5), helped: T(10, 4) }, { solo: T(10, 5), helped: T(10, 4) }).kind, 'growing'); // 두 줄이 같이 높으면 벌어진 것이 아님
  assert.equal(verdict({ solo: T(2, 2), helped: T(10, 0) }, { solo: T(2, 2), helped: T(10, 0) }).kind, 'hold');
});

test('판단은 최근 5편만 쓴다', () => {
  const es = [];
  for (let i = 0; i < 4; i++) es.push(solo(`old${i}`, `2026-09-0${i + 1}`, '가면 되요. 다 됬다.'));
  for (let i = 0; i < 5; i++) es.push(solo(`new${i}`, `2026-11-0${i + 1}`, '가면 돼요.'));
  const c = chartData(es, 'dwe');
  assert.equal(c.totals.solo.errors, 8);
  assert.equal(c.recent.solo.errors, 0);
  assert.equal(c.verdict.kind, 'owned');
});

test('이 특징이 없는 글은 점을 찍지 않지만 편 수에는 든다', () => {
  const c = chartData([solo('s', '2026-09-01', '하늘이 파랗다')], 'dwe');
  assert.equal(c.totals.solo.entries, 1);
  assert.equal(c.solo[0].rate, null);
});

test('가로 위치', () => {
  const r = { from: '2026-09-01', to: '2026-09-11' };
  assert.equal(xOf('2026-09-01', r), 0);
  assert.equal(xOf('2026-09-06', r), 0.5);
  assert.equal(xOf('2026-09-01', { from: '2026-09-01', to: '2026-09-01' }), 0.5);
});

test('보기 글: 세 특징이 서로 다른 판단을 보여 준다', () => {
  const cs = allCharts(makeSamples(0));
  const v = Object.fromEntries(cs.map((c) => [c.feature.id, c.verdict.kind]));
  assert.deepEqual(v, { dwe: 'not-yet', an: 'owned', space: 'growing' });
  for (const c of cs) assert.equal(c.helped.filter((p) => p.errors > 0).length, 0); // 고쳐진 글은 깨끗
});

test('도움 없이 쓰기 제안: 2주가 지나면, 미뤄 두지 않았을 때', () => {
  const st = (entries, snoozeUntil = null) => ({ entries, settings: { soloEveryDays: 14, snoozeUntil } });
  assert.equal(soloDue(st([]), '2026-12-18'), true);
  assert.equal(soloDue(st([solo('a', '2026-12-10', 'x')]), '2026-12-18'), false);
  assert.equal(soloDue(st([solo('a', '2026-12-04', 'x')]), '2026-12-18'), true);
  assert.equal(soloDue(st([solo('a', '2026-12-01', 'x')], '2026-12-19'), '2026-12-18'), false);
  assert.equal(soloDue(st([{ ...solo('a', '2026-12-17', 'x'), sample: true }]), '2026-12-18'), true); // 보기 글은 세지 않음
});
