// '보기 글': 가상의 5학년 아이가 9월~12월에 쓴 일기(지어낸 글). 두 줄 화면을 미리 볼 수 있게 한다.
// 도움 받은 글은 원문과 '누가 고친 글'을 차례로 붙여 넣은 것처럼 겹을 만든다.

import { computeEdits } from './diff.js';
import { newId } from './layers.js';

const HELPED = [
  {
    date: '2026-09-05', title: '운동회 연습',
    original: '오늘 운동회 연습을 했다 달리기를 하다가 넘어질뻔했는데 괜찮았다 선생님이 내일은 더 잘하면 되요 라고 하셨다',
    layers: [
      { who: 'spell', name: '맞춤법 검사기', text: '오늘 운동회 연습을 했다. 달리기를 하다가 넘어질 뻔했는데 괜찮았다. 선생님이 내일은 더 잘하면 돼요라고 하셨다.' },
      { who: 'guardian', name: '엄마', text: '오늘 운동회 연습을 했다. 달리기를 하다가 넘어질 뻔했는데 다행히 괜찮았다. 선생님께서 내일은 더 잘하면 돼요라고 하셨다.' },
    ],
  },
  {
    date: '2026-09-12', title: '줄넘기',
    original: '줄넘기를 100개 했다. 처음에는 50개도 못 했는데 이제는 할수 있다. 동생은 아직 않 된다고 울었다.',
    layers: [
      { who: 'spell', name: '맞춤법 검사기', text: '줄넘기를 100개 했다. 처음에는 50개도 못 했는데 이제는 할 수 있다. 동생은 아직 안 된다고 울었다.' },
      { who: 'ai', name: 'AI', text: '줄넘기를 100개나 했다. 처음에는 50개도 못 했는데, 이제는 거뜬히 할 수 있다. 동생은 아직 안 된다며 울었다.' },
    ],
  },
  {
    date: '2026-09-26', title: '윷놀이',
    original: '추석에 사촌들이랑 윷놀이를 했다. 내가 이길줄 알았는데 졌다. 그래도 재미있었다. 다음 추석이 빨리 왔으면 좋겠다.',
    layers: [
      { who: 'guardian', name: '아빠', text: '추석에 사촌들이랑 윷놀이를 했다. 내가 이길 줄 알았는데 졌다. 그래도 재미있었다. 다음 추석이 빨리 왔으면 좋겠다.' },
    ],
  },
  {
    date: '2026-10-10', title: '과학관',
    original: '과학관에 갔다. 로봇이 춤을 추는 것을 봤다. 나도 커서 로봇 박사가 되고 싶다. 로봇을 만들려면 수학을 잘해야 되서 공부를 열심히 할거다.',
    layers: [
      { who: 'spell', name: '맞춤법 검사기', text: '과학관에 갔다. 로봇이 춤을 추는 것을 봤다. 나도 커서 로봇 박사가 되고 싶다. 로봇을 만들려면 수학을 잘해야 돼서 공부를 열심히 할 거다.' },
      { who: 'teacher', name: '담임 선생님', text: '과학관에 갔다. 로봇이 춤추는 모습을 보았다. 나도 커서 로봇 박사가 되고 싶다. 로봇을 만들려면 수학을 잘해야 해서 공부를 열심히 할 거다.' },
    ],
  },
  {
    date: '2026-10-24', title: '학예회',
    original: '학예회에서 리코더를 불었다. 너무 떨려서 손이 덜덜 떨렸다. 끝나고 엄마가 잘했다고 안아 주셨다. 이제 무대에 서는 것이 무섭지 안다.',
    layers: [
      { who: 'spell', name: '맞춤법 검사기', text: '학예회에서 리코더를 불었다. 너무 떨려서 손이 덜덜 떨렸다. 끝나고 엄마가 잘했다고 안아 주셨다. 이제 무대에 서는 것이 무섭지 않다.' },
    ],
  },
  {
    date: '2026-11-22', title: '어린 왕자',
    original: '어린 왕자를 읽었다. 여우가 길들인다는 것은 관계를 맺는 거라고 했다. 무슨 말인지 잘 모르겠지만 멋있는 말 같다. 다음에 또 읽으면 알게 되겠지.',
    layers: [
      { who: 'ai', name: 'AI', text: '어린 왕자를 읽었다. 여우는 길들인다는 것이 관계를 맺는 것이라고 말했다. 무슨 뜻인지 아직 다 알지는 못하지만 마음에 남는 말이다. 다음에 다시 읽으면 더 알게 되겠지.' },
    ],
  },
  {
    date: '2026-12-13', title: '크리스마스 트리',
    original: '크리스마스 트리를 꾸몄다. 별을 맨 위에 달았는데 삐뚤어져서 다시 달아야 됬다. 동생이 전구를 감다가 넘어질뻔 했다.',
    layers: [
      { who: 'spell', name: '맞춤법 검사기', text: '크리스마스 트리를 꾸몄다. 별을 맨 위에 달았는데 삐뚤어져서 다시 달아야 됐다. 동생이 전구를 감다가 넘어질 뻔했다.' },
      { who: 'guardian', name: '엄마', text: '크리스마스트리를 꾸몄다. 별을 맨 위에 달았는데 삐뚤어져서 다시 달아야 했다. 동생이 전구를 감다가 넘어질 뻔했다.' },
    ],
  },
];

const SOLO = [
  { date: '2026-09-20', title: '추석', original: '추석에 할머니 댁에 갔다. 송편을 만들었는데 모양이 이상하게 됬다. 그래도 맛있어서 괜찮았다. 할머니가 많이 먹으면 안된다고 하셨다.' },
  { date: '2026-10-04', title: '피구', original: '체육 시간에 피구를 했다. 공을 피할수 있을 줄 알았는데 맞았다. 그래도 화가 나지 않았다. 다음에는 꼭 이기면 되요.' },
  { date: '2026-10-18', title: '도서관', original: '도서관에서 책을 빌렸다. 책이 너무 재미있어서 밥 먹을 때도 읽었다. 엄마가 밥 먹을 때는 책을 읽으면 안 된다고 하셨다. 이제 그러면 안 돼.' },
  { date: '2026-11-15', title: '김장', original: '김장을 도왔다. 배추를 나르는 게 힘들었지만 재미있었다. 할머니께서 이제 다 됬다고 하셨다. 나도 커서 김치를 잘 담글수 있게 되면 좋겠다.' },
  { date: '2026-12-06', title: '첫눈', original: '눈이 왔다. 친구들이랑 눈사람을 만들었다. 손이 시려서 장갑을 꼈는데도 추웠다. 집에 와서 코코아를 마셨더니 몸이 따뜻해졌다. 내일도 눈이 오면 되요.' },
];

/** 보기 글 묶음(새 id). 겹은 차례로 붙여 넣은 것처럼 차이를 계산해 만든다. */
export function makeSamples(now = Date.now()) {
  const out = [];
  HELPED.forEach((h, i) => {
    let prev = h.original;
    const layers = h.layers.map((l, j) => {
      const edits = computeEdits(prev, l.text);
      prev = l.text;
      return { id: newId('layer'), who: l.who, name: l.name, edits, createdAt: now + i * 10 + j };
    });
    out.push({ id: newId('entry'), kind: 'helped', title: h.title, date: h.date, original: h.original, layers, createdAt: now + i * 10, sample: true });
  });
  SOLO.forEach((s, i) => {
    out.push({ id: newId('entry'), kind: 'solo', title: s.title, date: s.date, original: s.original, layers: [], done: true, createdAt: now + 100 + i, sample: true });
  });
  return out;
}

export const SAMPLE_COUNTS = { helped: HELPED.length, solo: SOLO.length };
