// 셀로판 넘기는 사각 소리: 파일 없이 Web Audio로 그 자리에서 만든다.
// 짧은 잡음 덩이 여러 개(바삭거림) + 높은 대역 통과 필터 + 빠르게 줄어드는 소리 크기.

let ctx = null;
let enabled = true;
export const setSound = (on) => { enabled = !!on; };
export const soundOn = () => enabled;

function audio() {
  if (!enabled) return null;
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AC) return null;
  if (!ctx) ctx = new AC();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

/** 셀로판 한 장을 걷는 소리 (길이 약 0.45초) */
export function rustle(intensity = 1) {
  const ac = audio();
  if (!ac) return;
  try {
    const dur = 0.45;
    const sr = ac.sampleRate;
    const n = Math.floor(sr * dur);
    const buf = ac.createBuffer(1, n, sr);
    const d = buf.getChannelData(0);
    // 바삭거림: 무작위 시각에 짧게 터지는 잡음 알갱이
    let grain = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      if (Math.random() < 0.012 * (1 - t * 0.7)) grain = 0.6 + Math.random() * 0.4;
      grain *= 0.985;
      const bed = (Math.random() * 2 - 1) * 0.12; // 바탕 '스스' 소리
      d[i] = ((Math.random() * 2 - 1) * grain + bed) * Math.pow(1 - t, 1.6);
    }
    const src = ac.createBufferSource();
    src.buffer = buf;
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.8;
    const now = ac.currentTime;
    bp.frequency.setValueAtTime(2600, now);
    bp.frequency.exponentialRampToValueAtTime(5200, now + dur * 0.8);
    const hp = ac.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 900;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.55 * intensity, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(bp).connect(hp).connect(g).connect(ac.destination);
    src.start(now);
    src.stop(now + dur + 0.05);
  } catch { /* 소리가 안 나도 화면은 그대로 동작 */ }
}
