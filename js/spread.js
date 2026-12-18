// 겹 펼치기: 글이 3D로 기울고, 원문(연필층) 위로 색 필름들이 떠오른다. 필름을 눌러 하나씩 걷는다.
// 필름은 원문과 똑같은 글자 배치로 그리고(글은 투명), 떠 있는 높이만큼 tilt.js로 보정해
// 화면에서 빛나는 자리가 원문 글자 바로 위에 오게 한다.
import { stack, whoOf, layerStats, ownShare } from './layers.js';
import { filmOverlay, originalSegments } from './segments.js';
import { filmFix } from './tilt.js';
import { rustle } from './sound.js';

const $ = (id) => document.getElementById(id);
const GAP = 48; // 겹 사이 높이(px)

let st = null; // { entry, n, peeled, timers, onClose, lastFocus }

const span = (cls, text) => { const s = document.createElement('span'); if (cls) s.className = cls; if (text !== undefined) s.textContent = text; return s; };

function sheetTag(text, i, color) {
  const t = span('tag', text);
  t.style.setProperty('--tab', String(i % 4));
  if (color) t.dataset.color = color;
  t.setAttribute('aria-hidden', 'true');
  return t;
}

function build(entry) {
  const pile = $('pile');
  pile.textContent = '';
  const s = stack(entry);
  const stats = layerStats(entry);
  const layers = entry.layers.slice(0, s.originAt.length); // 맞지 않아 쌓지 못한 겹은 펼치지 않는다

  const orig = document.createElement('div');
  orig.className = 'sheet original';
  orig.style.setProperty('--i', '0');
  orig.appendChild(sheetTag('원문', 0));
  const ob = document.createElement('div');
  ob.className = 'sheet-body';
  for (const seg of originalSegments(entry.original, s.touched, s.gaps)) {
    if (seg.gap !== undefined && layers[seg.gap]) {
      const g = span('gap', '');
      g.dataset.color = whoOf(layers[seg.gap].who).color;
      ob.appendChild(g);
    }
    if (!seg.text) continue;
    const isOwn = seg.touched < 0 || !layers[seg.touched];
    const sp = span(isOwn ? 'own' : 'touched', seg.text);
    if (!isOwn) sp.dataset.color = whoOf(layers[seg.touched].who).color;
    ob.appendChild(sp);
  }
  orig.appendChild(ob);
  pile.appendChild(orig);

  layers.forEach((layer, li) => {
    const w = whoOf(layer.who);
    const film = document.createElement('div');
    film.className = 'sheet film';
    film.dataset.color = w.color;
    film.dataset.li = String(li);
    film.style.setProperty('--i', String(li + 1));
    film.tabIndex = 0;
    film.setAttribute('role', 'button');
    film.setAttribute('aria-label', `${li + 1}겹 ${layer.name}(${w.colorName}), 고친 자리 ${stats[li].spots}곳. 누르면 이 겹까지 걷힙니다.`);
    film.appendChild(sheetTag(`${layer.name} ${stats[li].spots}곳`, li + 1, w.color));
    const body = document.createElement('div');
    body.className = 'sheet-body';
    body.setAttribute('aria-hidden', 'true');
    for (const seg of filmOverlay(entry.original, layer.edits, s.originAt[li])) {
      const m = span(seg.edit !== undefined ? 'hit' : '', seg.text);
      if (seg.edit !== undefined) {
        m.dataset.edit = String(seg.edit);
        m.dataset.a = String(seg.a);
        m.dataset.b = String(seg.b);
        if (seg.label !== undefined) m.dataset.label = seg.label;
        if (seg.cut) m.classList.add('cut');
      }
      if (seg.gap !== undefined) {
        const c = span('caret');
        c.dataset.label = seg.gapLabel;
        c.dataset.edit = String(seg.gap);
        c.dataset.at = String(seg.a);
        m.prepend(c);
      }
      if (seg.gapEnd !== undefined) {
        const c = span('caret end');
        c.dataset.label = seg.gapEndLabel;
        c.dataset.edit = String(seg.gapEnd);
        c.dataset.at = String(seg.b);
        m.appendChild(c);
      }
      body.appendChild(m);
    }
    film.appendChild(body);
    film.addEventListener('click', () => peelTo(li));
    film.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); peelTo(li); }
    });
    pile.appendChild(film);
  });
  pile.style.setProperty('--gap', `${GAP}px`);
  return layers.length;
}

const deg = (v) => parseFloat(v) || 0;

/** 필름마다 글 보정값을 계산해 CSS 변수로 넣는다(배치가 바뀔 때마다 다시). 변형 전 배치만 쓰므로 움직이는 중에도 값이 같다. */
function align() {
  if (!st) return;
  const stage = $('stage');
  const pile = $('pile');
  const cs = getComputedStyle(stage);
  const [px, py] = cs.perspectiveOrigin.split(' ').map(parseFloat);
  const sp = getComputedStyle($('spread'));
  const scene = {
    perspective: parseFloat(cs.perspective) || 1800,
    origin: [px, py],
    pile: { left: pile.offsetLeft, top: pile.offsetTop, width: pile.offsetWidth, height: pile.offsetHeight },
    tilt: deg(sp.getPropertyValue('--tilt')),
    turn: deg(sp.getPropertyValue('--turn')),
  };
  let maxRise = 0;
  pile.querySelectorAll('.film').forEach((film) => {
    const lift = (Number(film.dataset.li) + 1) * GAP;
    const fix = filmFix({ ...scene, lift });
    const body = film.querySelector('.sheet-body');
    film.style.setProperty('--fs', fix.scale.toFixed(6));
    film.style.setProperty('--fox', `${(fix.ox - body.offsetLeft).toFixed(2)}px`);
    film.style.setProperty('--foy', `${(fix.oy - body.offsetTop).toFixed(2)}px`);
    // 글이 '눈의 발' 쪽(아래)으로 옮겨 가므로, 필름 아래쪽을 그만큼 늘여 빛이 필름 밖으로 나가지 않게 한다
    const bottom = body.offsetTop + body.offsetHeight;
    film.style.setProperty('--ext', `${Math.max(0, (fix.oy - bottom) * (1 - fix.scale) + 8).toFixed(1)}px`);
    maxRise = Math.max(maxRise, lift * Math.sin(scene.tilt * Math.PI / 180));
  });
  stage.style.setProperty('--lift', `${Math.round(maxRise + 30)}px`); // 떠오른 필름 윗부분이 들어갈 자리
}

function update() {
  const { entry, n, peeled } = st;
  document.querySelectorAll('#pile .film').forEach((f) => {
    const li = Number(f.dataset.li);
    const off = li >= n - peeled;
    f.classList.toggle('peeled', off);
    f.classList.toggle('is-top', li === n - peeled - 1);
    f.tabIndex = off ? -1 : 0;
    f.setAttribute('aria-hidden', off ? 'true' : 'false');
  });
  const alone = peeled >= n;
  $('pile').classList.toggle('alone', alone);
  $('spread').classList.toggle('alone', alone);
  const cap = $('spread-cap');
  if (alone) {
    const { kept, total } = ownShare(entry);
    cap.textContent = '';
    cap.append(span('cap-strong', '이 글에서 아이가 혼자 쓴 부분'), document.createTextNode(`. 원문 ${total}자 중 ${kept}자가 끝까지 그대로예요. 점선 밑줄은 겹이 바꾼 글자, 세로 막대는 겹이 글을 넣은 자리입니다.`));
  } else if (peeled === 0) {
    cap.textContent = `겹 ${n}장. 맨 위 겹부터 하나씩 눌러 걷어요.`;
  } else {
    cap.textContent = `걷어 낸 겹 ${peeled}장. 지금 맨 위는 '${entry.layers[n - peeled - 1].name}' 겹이에요.`;
  }
  $('peel-btn').disabled = alone;
  $('cover-btn').disabled = peeled === 0;
}

function clearTimers() { (st?.timers || []).forEach(clearTimeout); if (st) st.timers = []; }

/** 걷힌 필름에 있던 초점을 걷기 단추(다 걷었으면 다시 덮기)로 옮긴다 */
function rescueFocus() {
  const a = document.activeElement;
  if (a && a !== document.body && !a.classList?.contains('peeled') && !a.disabled) return;
  ($('peel-btn').disabled ? $('cover-btn') : $('peel-btn')).focus({ preventScroll: true });
}

/** li 번째 겹까지(그 위 겹들 포함) 위에서부터 차례로 걷는다 */
export function peelTo(li) {
  if (!st) return;
  const target = st.n - li; // 걷힌 장 수가 이만큼 되어야 함
  if (target <= st.peeled) return;
  clearTimers();
  for (let k = 0; k < target - st.peeled; k++) {
    st.timers.push(setTimeout(() => {
      if (!st) return;
      st.peeled++;
      rustle(0.8 + Math.random() * 0.4);
      update();
      rescueFocus();
    }, k * 260));
  }
}
export const peelTop = () => st && peelTo(st.n - st.peeled - 1);

export function cover() {
  if (!st || st.peeled === 0) return;
  clearTimers();
  st.peeled = 0;
  rustle(0.5);
  update();
  $('peel-btn').focus({ preventScroll: true });
}

let resizeTimer = 0;
const onResize = () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(align, 120); };

export function openSpread(entry, onClose) {
  if (!entry?.layers?.length) return;
  const sp = $('spread');
  sp.hidden = false;
  st = { entry, n: 0, peeled: 0, timers: [], onClose, lastFocus: document.activeElement };
  st.n = build(entry);
  sp.classList.remove('open', 'alone');
  document.body.classList.add('no-scroll');
  update();
  align();
  window.addEventListener('resize', onResize);
  // 다음 그림판에서 'open'을 붙여야 기울어지며 떠오르는 움직임이 보인다
  requestAnimationFrame(() => requestAnimationFrame(() => sp.classList.add('open')));
  rustle(0.6);
  $('peel-btn').focus({ preventScroll: true });
}

export function closeSpread() {
  if (!st) return;
  clearTimers();
  const sp = $('spread');
  sp.classList.remove('open');
  sp.hidden = true;
  document.body.classList.remove('no-scroll');
  window.removeEventListener('resize', onResize);
  const { onClose, lastFocus } = st;
  st = null;
  lastFocus?.focus?.({ preventScroll: true });
  onClose?.();
}

export const isOpen = () => !!st;

export function initSpread() {
  $('peel-btn').addEventListener('click', peelTop);
  $('cover-btn').addEventListener('click', cover);
  $('close-spread').addEventListener('click', closeSpread);
  document.addEventListener('keydown', (ev) => {
    if (!st) return;
    if (ev.key === 'Escape') { ev.preventDefault(); closeSpread(); return; }
    if (ev.key === 'Tab') { // 대화 상자 안에서만 초점이 돌게
      const f = [...$('spread').querySelectorAll('button:not([disabled]), [tabindex="0"]')];
      if (!f.length) return;
      const first = f[0]; const last = f.at(-1);
      if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
      else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
    }
  });
}
