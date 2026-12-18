import test from 'node:test';
import assert from 'node:assert/strict';
import { scanText, classifyEdit, isDweSwap, isAnSwap, jamo, words } from '../js/features.js';
import { computeEdits } from '../js/diff.js';

const errs = (text, f) => scanText(text)[f].errors.map((e) => e.word);
const uses = (text, f) => scanText(text)[f].uses;

test('자모 나누기', () => {
  assert.deepEqual(jamo('됐'), { L: 3, V: 10, T: 20 }); // ㄷ+ㅙ+ㅆ
  assert.equal(jamo('a'), null);
  assert.ok(isDweSwap('되', '돼'));
  assert.ok(isDweSwap('됬', '됐'));
  assert.ok(!isDweSwap('되', '됐')); // 받침이 다르면 단순 바꿈이 아님
  assert.ok(!isDweSwap('되', '대'));
  assert.ok(isAnSwap('않', '안'));
});

test('어절 나누기: 문장부호를 떼고 위치를 코드 포인트로', () => {
  const w = words('😀 됬다. "되요"');
  assert.deepEqual(w.map((x) => x.text), ['😀', '됬다', '되요']);
  assert.equal(w[1].start, 2); // 이모지는 코드 포인트 1개
  assert.equal(w[2].start, 7);
});

test('되/돼: 틀린 꼴을 찾는다', () => {
  assert.deepEqual(errs('내일도 놀러 가면 되요', 'dwe'), ['되요']);
  assert.deepEqual(errs('숙제를 다 했더니 마음이 편해졌고 잘 됬다', 'dwe'), ['됬다']);
  assert.deepEqual(errs('비가 와서 안되서 집에 있었다', 'dwe'), ['안되서']);
  assert.deepEqual(errs('일찍 자야 되야지', 'dwe'), ['되야지']);
  assert.deepEqual(errs('선생님이 되고 싶다. 의사가 돼고 싶다.', 'dwe'), ['돼고']);
  assert.deepEqual(errs('그러면 안되.', 'dwe'), ['안되']);
  assert.deepEqual(errs('불이 꺼져 있게 되있었다', 'dwe'), ['되있었다']);
  assert.deepEqual(errs('이제 돼었다', 'dwe'), ['돼었다']);
});

test('되/돼: 바른 꼴은 틀렸다고 하지 않는다', () => {
  const ok = '되도록 빨리 가면 돼요. 그러면 안 돼. 의사가 되고 싶다. 다 됐다. 숙제가 끝나게 되었다. 이렇게 하면 된다. 돼지가 귀엽다. 가도 돼서 기뻤다. 말하되 조용히 해라';
  assert.deepEqual(errs(ok, 'dwe'), []);
  assert.ok(uses(ok, 'dwe') >= 8);
  assert.equal(uses('돼지 저금통', 'dwe'), 0); // 돼지는 세지 않는다
});

test('안/않: 틀린 꼴을 찾는다', () => {
  assert.deepEqual(errs('숙제를 않 했다', 'an'), ['않']);
  assert.deepEqual(errs('밥을 않먹었다', 'an'), ['않먹었다']);
  assert.deepEqual(errs('밥을 먹지 안았다', 'an'), ['안았다']);
  assert.deepEqual(errs('무섭지 안다', 'an'), ['안다']);
  assert.deepEqual(errs('하지안고 놀았다', 'an'), ['하지안고']);
});

test('안/않: 바른 꼴과 상관없는 "안"은 틀렸다고 하지 않는다', () => {
  const ok = '숙제를 안 했다. 먹지 않았다. 하지 않고 놀았다. 엄마가 안아 주셨다. 안녕하세요. 상자 안에 있다. 가지 안에 씨가 있다. 그렇지 않아. 하지않았다';
  assert.deepEqual(errs(ok, 'an'), []);
  assert.ok(uses(ok, 'an') >= 4);
  assert.equal(uses('안경을 썼다. 안전하게 건넜다', 'an'), 0);
});

test('띄어쓰기(의존 명사): 붙여 쓴 꼴을 찾는다', () => {
  assert.deepEqual(errs('재미있어서 시간가는줄 몰랐다', 'space'), ['시간가는줄']);
  assert.deepEqual(errs('나도 할수 있다', 'space'), ['할수']);
  assert.deepEqual(errs('집에 갈때 비가 왔다', 'space'), ['갈때']);
  assert.deepEqual(errs('먹을것이 많다', 'space'), ['먹을것이']);
  assert.deepEqual(errs('태어날때부터 그랬다', 'space'), ['태어날때부터']);
});

test('띄어쓰기: 바른 꼴과 한 낱말은 틀렸다고 하지 않는다', () => {
  const ok = '할 수 있다. 갈 때 보자. 가는 줄 몰랐다. 먹을 것이 많다. 할수록 좋다. 한때 그랬다. 그때 웃었다. 날것은 싫다. 물수건을 줬다. 물줄기가 세다. 별것 아니다';
  assert.deepEqual(errs(ok, 'space'), []);
  assert.equal(uses(ok, 'space'), 4);
});

test('띄어쓰기: 관형형 뒤 의존 명사 적·만큼·뿐·데', () => {
  assert.deepEqual(errs('어릴적에 자주 갔다', 'space'), ['어릴적에']);
  assert.deepEqual(errs('제주도에 가본적이 있다', 'space'), ['가본적이']);
  assert.deepEqual(errs('먹을만큼 먹었다', 'space'), ['먹을만큼']);
  assert.deepEqual(errs('아는만큼 보인다', 'space'), ['아는만큼']);
  assert.deepEqual(errs('그냥 웃을뿐이었다', 'space'), ['웃을뿐이었다']);
  assert.deepEqual(errs('아픈데가 없다', 'space'), ['아픈데가']);
  assert.deepEqual(errs('갈데를 찾았다', 'space'), ['갈데를']);
});

test('띄어쓰기: 명사+동사는 자주 나오는 것만', () => {
  const sc = scanText('시간가는줄 몰랐다');
  assert.equal(sc.space.errors.length, 1); // 어절 하나에 한 자리로 센다
  assert.equal(sc.space.errors[0].why, '시간가는줄 → 시간 가는 줄');
  assert.equal(scanText('시간가는 게 아까웠다').space.errors[0].why, '시간가는 → 시간 가는');
  assert.deepEqual(errs('볶음밥먹고 놀았다', 'space'), ['볶음밥먹고']);
});

test('띄어쓰기: 명사·한자어·연결 어미는 틀렸다고 하지 않는다', () => {
  const ok = [
    '수학 시간에 줄넘기를 했다. 그것이 처음이었다. 물때가 끼었다.',
    '기본적으로 정신적인 힘이 필요하다. 현실적이다. 산적이 나타났다. 일반적인 일이다. 한적한 길이었다.',
    '하늘만큼 땅만큼 사랑해. 그만큼 좋았다. 너만큼 크다. 산만큼 쌓였다.',
    '말뿐이었다. 너뿐이야. 하나뿐인 동생.',
    '비가 오는데 우산이 없다. 갔는데 문이 닫혔다. 좋은데요. 오는데도 갔다. 가운데가 비었다. 가운데에 섰다. 한군데에 모였다.',
    '학교가 끝났다. 공부하는 시간이 길다. 숙제했다. 시간이 갔다. 밥을 먹었다.',
  ].join(' ');
  assert.deepEqual(errs(ok, 'space'), []);
});

test('띄어쓰기: 바르게 띄어 쓴 적·만큼·명사+동사도 쓴 횟수에 든다', () => {
  assert.equal(uses('어릴 적에 갔다. 먹을 만큼 먹었다. 시간 가는 줄 몰랐다.', 'space'), 4);
});

test('겹의 고친 자리 나누기', () => {
  const src = '오늘은 시간가는줄 몰랐다 가면 되요 않 했다';
  const tgt = '오늘은 시간 가는 줄 몰랐다. 가면 돼요 안 했다';
  const scan = scanText(src);
  const kinds = computeEdits(src, tgt).map((e) => classifyEdit(e, scan));
  assert.deepEqual(kinds, [['space'], ['space'], ['other'], ['dwe'], ['an']]);
});

test('되/돼 고침이 다른 고침과 섞여도 규칙 자리와 겹치면 센다', () => {
  const src = '가면 되요';
  const scan = scanText(src);
  const e = { pos: 3, del: '되요', ins: '돼요.' };
  assert.ok(classifyEdit(e, scan).includes('dwe'));
});

test('않했다→안 했다: 안/않과 띄어쓰기를 함께 고친 자리', () => {
  const src = '숙제를 않했다';
  const e = computeEdits(src, '숙제를 안 했다');
  assert.equal(e.length, 1);
  const k = classifyEdit(e[0], scanText(src));
  assert.ok(k.includes('an') && k.includes('space'));
});

test('문장을 다듬은 고침은 그 밖의 고침', () => {
  const src = '로봇이 춤을 추는 것을 봤다';
  const e = computeEdits(src, '로봇이 춤추는 모습을 보았다');
  const kinds = e.flatMap((x) => classifyEdit(x, scanText(src)));
  assert.ok(kinds.includes('other'));
  assert.ok(!kinds.includes('dwe') && !kinds.includes('an'));
});
