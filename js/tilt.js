// 겹 펼치기의 기하: 떠 있는 필름 위 글이 화면에서 원문 글자 바로 위에 보이게 하는 보정값(순수 함수).
//
// 무대(.stage)에 perspective P와 시점 원점(px, py)이 있고, 더미(.pile)는 제 중심을 축으로
// rotateX(tilt) rotateZ(turn)만큼 기울어 있다. 필름은 더미 면에서 lift만큼 떠 있다.
// 눈에서 원문 글자로 가는 시선이 필름 면을 지나는 자리에 필름 글자가 와야 겹쳐 보인다.
// 평행한 두 면 사이의 중심 사영은 닮음 변환이므로, 필름 위 글을 '눈의 발'(눈을 더미 면에 수직으로 내린 점)
// 쪽으로 (h_eye - lift) / h_eye 배 줄이면 된다. h_eye는 더미 면에서 눈까지의 높이다.

const RAD = Math.PI / 180;

/**
 * @param {object} o
 * @param {number} o.perspective 무대의 perspective(px)
 * @param {[number, number]} o.origin 무대 기준 시점 원점(px)
 * @param {{left:number, top:number, width:number, height:number}} o.pile 무대 기준 더미 상자(변형 전 배치)
 * @param {number} o.tilt rotateX(도)
 * @param {number} o.turn rotateZ(도)
 * @param {number} o.lift 필름이 떠 있는 높이(px)
 * @returns {{ scale:number, ox:number, oy:number, eye:number }} ox, oy: 더미 상자 왼쪽 위 기준 '눈의 발'
 */
export function filmFix({ perspective, origin, pile, tilt, turn, lift }) {
  const ex = origin[0] - (pile.left + pile.width / 2);
  const ey = origin[1] - (pile.top + pile.height / 2);
  const ez = perspective;
  const t = tilt * RAD;
  const r = turn * RAD;
  // 무대 좌표 → 더미 좌표: rotateX(-tilt) 다음 rotateZ(-turn)
  const y1 = ey * Math.cos(t) + ez * Math.sin(t);
  const z1 = -ey * Math.sin(t) + ez * Math.cos(t);
  const x2 = ex * Math.cos(r) + y1 * Math.sin(r);
  const y2 = -ex * Math.sin(r) + y1 * Math.cos(r);
  return { scale: (z1 - lift) / z1, ox: x2 + pile.width / 2, oy: y2 + pile.height / 2, eye: z1 };
}

/**
 * 더미 좌표의 점 (x, y, z)가 화면(무대 좌표)에 찍히는 자리. 시험과 검산용.
 */
export function project({ perspective, origin, pile, tilt, turn }, [x, y, z]) {
  const t = tilt * RAD;
  const r = turn * RAD;
  const lx = x - pile.width / 2;
  const ly = y - pile.height / 2;
  // rotateZ(turn) 다음 rotateX(tilt) (CSS 'rotateX(a) rotateZ(b)'의 행렬 곱 순서)
  const x1 = lx * Math.cos(r) - ly * Math.sin(r);
  const y1 = lx * Math.sin(r) + ly * Math.cos(r);
  const y2 = y1 * Math.cos(t) - z * Math.sin(t);
  const z2 = y1 * Math.sin(t) + z * Math.cos(t);
  const wx = x1 + pile.left + pile.width / 2;
  const wy = y2 + pile.top + pile.height / 2;
  const k = perspective / (perspective - z2);
  return [origin[0] + (wx - origin[0]) * k, origin[1] + (wy - origin[1]) * k];
}
