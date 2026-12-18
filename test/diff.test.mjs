import test from 'node:test';
import assert from 'node:assert/strict';
import { diffOps, computeEdits, applyEdits, opsToEdits, cleanupEdits } from '../js/diff.js';

const roundTrip = (a, b, opts) => {
  const e = computeEdits(a, b, opts);
  assert.equal(applyEdits(a, e), b, `round trip failed: ${a} → ${b}`);
  return e;
};

test('같은 글은 고친 자리가 없다', () => {
  assert.deepEqual(computeEdits('오늘은 맑음', '오늘은 맑음'), []);
  assert.deepEqual(computeEdits('', ''), []);
});

test('빈 글에서/빈 글로', () => {
  assert.deepEqual(roundTrip('', '새 글'), [{ pos: 0, del: '', ins: '새 글' }]);
  assert.deepEqual(roundTrip('지울 글', ''), [{ pos: 0, del: '지울 글', ins: '' }]);
});

test('되요→돼요, 띄어쓰기 두 곳: 고친 자리 3곳', () => {
  const a = '오늘은 친구랑 놀이터에 갔다 너무 재미있어서 시간가는줄 몰랐다 내일도 놀러 가면 되요';
  const b = '오늘은 친구랑 놀이터에 갔다 너무 재미있어서 시간 가는 줄 몰랐다 내일도 놀러 가면 돼요';
  const e = roundTrip(a, b);
  assert.equal(e.length, 3);
  assert.deepEqual(e.map((x) => [x.del, x.ins]), [['', ' '], ['', ' '], ['되', '돼']]);
});

test('위치는 코드 포인트 기준(이모지가 쪼개지지 않음)', () => {
  const a = '좋아😀 되요';
  const b = '좋아😀 돼요';
  const e = roundTrip(a, b);
  assert.deepEqual(e, [{ pos: 4, del: '되', ins: '돼' }]);
  assert.deepEqual(diffOps('😀a', '😀b').map((o) => o.type), ['eq', 'del', 'ins']);
});

test('무작위 글 쌍 왕복(적용하면 목표 글이 그대로 나온다)', () => {
  const alphabet = ['가', '나', '되', '돼', ' ', '.', '안', '않', '다', '😀', '\n'];
  let seed = 42;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const make = (n) => Array.from({ length: n }, () => alphabet[rnd(alphabet.length)]).join('');
  for (let i = 0; i < 300; i++) {
    const a = make(rnd(40));
    const b = make(rnd(40));
    roundTrip(a, b);
    roundTrip(a, b, { cleanup: false });
    // 비슷한 글(한두 글자만 다름)
    const arr = Array.from(a);
    if (arr.length) arr[rnd(arr.length)] = alphabet[rnd(alphabet.length)];
    roundTrip(a, arr.join(''));
  }
});

test('긴 글도 처리한다', () => {
  const a = '오늘은 즐거운 하루였다. '.repeat(200);
  const b = a.replace(/즐거운/g, (m, off) => (off % 3 === 0 ? '신나는' : m));
  roundTrip(a, b);
});

test('maxD를 넘으면 통째로 바꾼 것으로 처리해도 왕복은 맞다', () => {
  const e = computeEdits('가나다라마바사', '아자차카타파하', { maxD: 2 });
  assert.equal(applyEdits('가나다라마바사', e), '아자차카타파하');
});

test('뜻 단위 정리: 짧은 같은 글이 낀 큰 고침은 합치고, 한 글자 고침 사이는 그대로', () => {
  const src = '하였다고 말하였습니다';
  const raw = opsToEdits(diffOps(src, '했다며 말했어요'));
  const cleaned = cleanupEdits(raw, src);
  assert.ok(cleaned.length <= raw.length);
  assert.equal(applyEdits(src, cleaned), '했다며 말했어요');
  const e = computeEdits('되 되', '돼 돼');
  assert.equal(e.length, 2);
});

test('applyEdits는 맞지 않는 고친 자리를 거부한다', () => {
  assert.throws(() => applyEdits('가나다', [{ pos: 0, del: '나', ins: '' }]));
  assert.throws(() => applyEdits('가나다', [{ pos: 9, del: '', ins: 'x' }]));
  assert.throws(() => applyEdits('가나다', [{ pos: 1, del: '나다', ins: '' }, { pos: 2, del: '다', ins: '' }]));
});
