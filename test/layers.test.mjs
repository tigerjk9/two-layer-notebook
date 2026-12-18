import test from 'node:test';
import assert from 'node:assert/strict';
import { stack, makeLayer, layerStats, fixTotals, topText, ownShare } from '../js/layers.js';
import { filmSegments, ownerSegments, originalSegments } from '../js/segments.js';
import { applyEdits } from '../js/diff.js';

const ORIGINAL = '오늘은 친구랑 놀이터에 갔다 너무 재미있어서 시간가는줄 몰랐다 내일도 놀러 가면 되요';
const SPELL = '오늘은 친구랑 놀이터에 갔다 너무 재미있어서 시간 가는 줄 몰랐다 내일도 놀러 가면 돼요';
const GUARD = '오늘은 친구랑 놀이터에 갔다. 너무 재미있어서 시간 가는 줄 몰랐다. 내일도 놀러 가면 돼요.';

function entryWithTwo() {
  const e = { id: 'e1', kind: 'helped', original: ORIGINAL, layers: [] };
  e.layers.push(makeLayer(e, SPELL, 'spell', ''));
  e.layers.push(makeLayer(e, GUARD, 'guardian', '엄마'));
  return e;
}

test('겹을 붙이면 고친 자리만 기록되고, 쌓으면 마지막 글이 나온다', () => {
  const e = entryWithTwo();
  assert.equal(e.layers.length, 2);
  assert.equal(e.layers[0].name, '맞춤법 검사기'); // 이름을 비우면 고른 사람 이름
  assert.equal(e.layers[1].name, '엄마');
  const s = stack(e);
  assert.deepEqual(s.texts, [ORIGINAL, SPELL, GUARD]);
  assert.equal(topText(e), GUARD);
  assert.equal(s.broken, -1);
  // 각 겹은 바로 아래 글 기준
  assert.equal(applyEdits(s.texts[1], e.layers[1].edits), GUARD);
});

test('바뀐 곳이 없으면 겹을 만들지 않는다', () => {
  const e = { id: 'e', kind: 'helped', original: '그대로', layers: [] };
  assert.equal(makeLayer(e, '그대로', 'ai', ''), null);
  assert.equal(makeLayer(e, '그대로\r\n', 'ai', '').edits[0].ins, '\n'); // 줄바꿈 맞춤
});

test('겹마다 고친 자리 수와 특징', () => {
  const st = layerStats(entryWithTwo());
  assert.equal(st[0].spots, 3);
  assert.deepEqual(st[0].byFeature, { dwe: 1, an: 0, space: 2, other: 0 });
  assert.equal(st[1].spots, 3);
  assert.deepEqual(st[1].byFeature, { dwe: 0, an: 0, space: 0, other: 3 });
  const t = fixTotals(entryWithTwo());
  assert.equal(t.spots, 6);
  assert.equal(t.dwe, 1);
  assert.equal(t.space, 2);
});

test('글자 주인과 아이가 혼자 쓴 부분', () => {
  const e = entryWithTwo();
  const s = stack(e);
  const segs = ownerSegments(topText(e), s.owner);
  assert.equal(segs.map((x) => x.text).join(''), GUARD);
  assert.ok(segs.some((x) => x.owner === 0 && x.text === ' '));
  assert.ok(segs.some((x) => x.owner === 1 && x.text === '.'));
  assert.ok(segs.some((x) => x.owner === 0 && x.text === '돼'));
  // 원문 중 '되'만 바뀌었다 → 공백 빼고 1자 빼고 그대로
  const share = ownShare(e);
  assert.equal(share.total - share.kept, 1);
  const os = originalSegments(e.original, s.touched, s.gaps);
  assert.equal(os.map((x) => x.text).join(''), ORIGINAL);
  assert.equal(os.filter((x) => x.touched === 0).map((x) => x.text).join(''), '되');
  const gapLayers = os.filter((x) => x.gap !== undefined).map((x) => x.gap);
  assert.deepEqual(gapLayers, [1, 0, 0, 1, 1]); // 갔다. / 시간 가는 / 가는 줄 / 몰랐다. / 끝 마침표
});

test('겹 한 장 그리기 조각', () => {
  const segs = filmSegments('가면 되요', [{ pos: 3, del: '되', ins: '돼' }]);
  assert.deepEqual(segs, [{ type: 'same', text: '가면 ' }, { type: 'del', text: '되', edit: 0 }, { type: 'ins', text: '돼', edit: 0 }, { type: 'same', text: '요' }]);
});

test('맞지 않는 겹은 거기서 멈추고 표시한다', () => {
  const e = entryWithTwo();
  e.layers[0].edits[0].pos = 999;
  const s = stack(e);
  assert.equal(s.broken, 0);
  assert.equal(s.texts.length, 1);
  assert.ok(layerStats(e).every((x) => x.broken));
});

test('필름은 원문과 같은 글자 배치로: 고친 원문 글자에만 빛', async () => {
  const { filmOverlay } = await import('../js/segments.js');
  const e = entryWithTwo();
  const s = stack(e);
  assert.equal(s.originAt.length, 2);
  e.layers.forEach((l, li) => {
    const segs = filmOverlay(e.original, l.edits, s.originAt[li]);
    assert.equal(segs.map((x) => x.text).join(''), ORIGINAL); // 글은 언제나 원문 그대로
    segs.forEach((x, i) => { if (i) assert.equal(x.a, segs[i - 1].b); });
  });
  // 겹 1(맞춤법 검사기): '되'→'돼' 한 글자, 시간|가는, 가는|줄 두 틈
  const f1 = filmOverlay(e.original, e.layers[0].edits, s.originAt[0]);
  const hit1 = f1.filter((x) => x.edit !== undefined);
  assert.deepEqual(hit1.map((x) => [x.text, x.label]), [['되', '돼']]);
  assert.deepEqual(f1.filter((x) => x.gap !== undefined).map((x) => [x.text[0], x.gapLabel]), [['가', '∨'], ['줄', '∨']]);
  // 겹 2(엄마): 마침표 셋. 셋째는 글 끝
  const f2 = filmOverlay(e.original, e.layers[1].edits, s.originAt[1]);
  assert.equal(f2.filter((x) => x.edit !== undefined).length, 0);
  assert.deepEqual(f2.filter((x) => x.gap !== undefined).map((x) => x.gapLabel), ['.', '.']);
  assert.equal(f2.at(-1).gapEndLabel, '.');
  // 틈 표시·작은 글씨는 글자 하나짜리 조각에만(여러 줄에 걸친 조각에 붙으면 자리가 틀어진다)
  for (const x of [...f1, ...f2]) {
    if (x.gap !== undefined || x.gapEnd !== undefined || x.label !== undefined) assert.equal([...x.text].length, 1, JSON.stringify(x));
  }
});

test('필름: 앞 겹이 넣은 글만 고친 자리는 그 틈으로, 지운 자리는 줄 긋기', async () => {
  const { filmOverlay, editLabel } = await import('../js/segments.js');
  const e = { id: 'x', kind: 'helped', original: '밥을 먹었다', layers: [] };
  e.layers.push(makeLayer(e, '밥을 맛있게 먹었다', 'ai', ''));
  e.layers.push(makeLayer(e, '밥을 먹었다', 'guardian', '')); // AI가 넣은 말을 엄마가 다시 뺌
  const s = stack(e);
  const f2 = filmOverlay(e.original, e.layers[1].edits, s.originAt[1]);
  assert.equal(f2.filter((x) => x.edit !== undefined).length, 0);
  const g = f2.find((x) => x.gap !== undefined);
  assert.ok(g && g.text.startsWith('먹'));
  assert.deepEqual(editLabel('되', ''), { text: '', cut: true });
  assert.deepEqual(editLabel(' ', ''), { text: '⌒', cut: false });
  assert.deepEqual(editLabel('', ' '), { text: '∨', cut: false });
  assert.equal(editLabel('', '아주 길고 긴 문장을 새로 넣었다').text, '아주 길고 긴 문…');
});

test('겹 펼치기 기하: 보정한 필름 글자는 원문 글자와 같은 화면 자리에 찍힌다', async () => {
  const { filmFix, project } = await import('../js/tilt.js');
  const scene = { perspective: 1800, origin: [640, 360], pile: { left: 160, top: 200, width: 960, height: 300 }, tilt: 40, turn: -5 };
  for (const lift of [48, 96, 192]) {
    const fix = filmFix({ ...scene, lift });
    assert.ok(fix.scale < 1 && fix.scale > 0.8);
    for (const [x, y] of [[40, 60], [900, 60], [480, 150], [30, 280], [930, 290]]) {
      const want = project(scene, [x, y, 0]);
      const fx = fix.ox + (x - fix.ox) * fix.scale;
      const fy = fix.oy + (y - fix.oy) * fix.scale;
      const got = project(scene, [fx, fy, lift]);
      assert.ok(Math.hypot(got[0] - want[0], got[1] - want[1]) < 1e-6, `lift ${lift} (${x},${y})`);
    }
    // 보정 없이 띄우기만 하면 한참 어긋난다
    const raw = project(scene, [480, 150, lift]);
    const want = project(scene, [480, 150, 0]);
    assert.ok(Math.hypot(raw[0] - want[0], raw[1] - want[1]) > lift * 0.5);
  }
});
