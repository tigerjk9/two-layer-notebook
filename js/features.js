// 규칙으로 세는 글쓰기 특징 3가지: 되/돼, 안/않, 띄어쓰기(붙여 쓴 의존 명사, 자주 나오는 명사+동사).
// 형태소 분석기 없이 '조심스러운' 규칙만 쓴다: 틀렸다고 거의 확실한 꼴만 잡고, 헷갈리면 세지 않는다.
// 그래서 놓치는 것이 많다(덜 세는 쪽으로 틀린다). 화면에도 '규칙으로 짐작한 수'라고 밝힌다.

import { chars } from './diff.js';

export const FEATURES = [
  { id: 'dwe', name: '되/돼', hint: '됬다→됐다, 되요→돼요, 되서→돼서' },
  { id: 'an', name: '안/않', hint: '않 해→안 해, 하지 안았다→하지 않았다' },
  { id: 'space', name: '띄어쓰기', hint: '갈수 있다→갈 수 있다, 시간가는줄→시간 가는 줄' },
];

const SBASE = 0xac00;
const isHangul = (c) => { const x = c?.codePointAt(0); return x >= SBASE && x <= 0xd7a3; };
/** 한글 음절을 첫소리·가운뎃소리·끝소리 번호로 */
export function jamo(c) {
  if (!isHangul(c)) return null;
  const s = c.codePointAt(0) - SBASE;
  return { L: Math.floor(s / 588), V: Math.floor((s % 588) / 28), T: s % 28 };
}
const T_N = 4; // ㄴ
const T_L = 8; // ㄹ
const L_D = 3; // ㄷ
const V_WAE = 10; // ㅙ
const V_OE = 11; // ㅚ

/** '되'·'돼' 무리 음절(ㄷ+ㅚ 또는 ㄷ+ㅙ): 되 돼 된 됐 될 됨 됩 됬 됀 … */
export function isDweFamily(c) { const j = jamo(c); return !!j && j.L === L_D && (j.V === V_OE || j.V === V_WAE); }
/** 두 음절이 되↔돼(받침은 같음)로만 다른가 */
export function isDweSwap(a, b) {
  const x = jamo(a); const y = jamo(b);
  return !!x && !!y && x.L === L_D && y.L === L_D && x.T === y.T && x.V !== y.V
    && [V_OE, V_WAE].includes(x.V) && [V_OE, V_WAE].includes(y.V);
}
export function isAnSwap(a, b) { return (a === '안' && b === '않') || (a === '않' && b === '안'); }

const WORD = /[^\s.,!?~…"'“”‘’()\[\]{}<>:;·\-]+/gu;
/** 어절(띄어 쓴 덩이)을 위치와 함께. 문장부호는 어절에서 뗀다. */
export function words(text) {
  const out = [];
  const S = String(text ?? '');
  for (const m of S.matchAll(WORD)) {
    // 위치는 코드 포인트 기준으로 바꾼다(diff.js와 맞춘다)
    const start = chars(S.slice(0, m.index)).length;
    const w = chars(m[0]);
    const after = S.slice(m.index + m[0].length);
    out.push({ text: m[0], start, end: start + w.length, after });
  }
  return out;
}
const sentenceEnd = (after) => /^\s*([.!?~…]|$)/u.test(after);

// ── 되/돼 ────────────────────────────────────────────────
const DWE_BAD_SYL = new Set(['됬', '됀', '됄', '됌']); // 표준어에 없는 음절: 됐·된·될·됨으로 써야 함
function dweInWord(w, i, all) {
  // w: 어절 글자 배열, i: 되/돼 무리 음절 위치 → 틀린 꼴이면 이유, 아니면 null
  const c = w[i];
  const next = w[i + 1];
  const rest = w.slice(i + 1).join('');
  if (DWE_BAD_SYL.has(c)) return `${c} → ${({ 됬: '됐', 됀: '된', 됄: '될', 됌: '됨' })[c]}`;
  if (c === '되') {
    if (next === '요') return "되요 → 돼요";
    if (next === '서') return "되서 → 돼서";
    if (next === '야') return "되야 → 돼야";
    if (next === '있' || next === '버') return `되${next} → 돼 ${next}`;
    if (next === '도' && w[i + 2] !== '록') return "되도 → 돼도";
    if (i === w.length - 1 && /^(안|못|잘)?되$/u.test(w.join('')) && all.sentenceEnd) return "문장 끝 되 → 돼";
  }
  if (c === '돼') {
    if (rest.startsWith('지')) return null; // 돼지(동물) 등은 세지 않는다
    if (next === '었' || next === '어') return `돼${next} → 되${next}`;
    if (['고', '는', '면', '며', '기', '게', '니'].includes(next)) return `돼${next} → 되${next}`;
    if (next === '다' && i + 2 === w.length) return "돼다 → 되다";
  }
  return null;
}

// ── 안/않 ────────────────────────────────────────────────
// '않' 바로 뒤에 오면 틀린 꼴(앞에서 '안'으로 써야 함): 않해, 않했다, 않가, 않먹어 …
const AN_VERB_START = new Set(['해', '했', '하', '가', '갔', '갈', '먹', '와', '왔', '돼', '됐', '되', '된', '될', '좋', '싫', '보', '봤', '놀', '쓰', '써', '썼', '읽', '울', '웃', '씻', '입', '할', '잤', '잘', '들']);
// '-지 안…' 처럼 '않'이 와야 할 자리에 '안'이 온 꼴의 뒤 글자
const ANH_TAIL = new Set(['았', '아', '고', '는', '다', '을', '은', '게', '기', '으', '습', '겠', '던', '니', '죠', '네']);

// ── 띄어쓰기 ─────────────────────────────────────────────
// 관형형(-ㄴ/-는/-ㄹ/-을) 뒤에 붙여 쓴 의존 명사. 앞말을 보는 방법은 셋 중 하나다.
//   finals: 앞 음절의 받침(ㄴ·ㄹ)만 본다 — 수·줄·것·때처럼 명사로 오해할 꼴이 드문 것
//   prev:   앞 음절이 이 목록에 있어야 한다 — 만큼·뿐(하늘만큼·말뿐은 명사+조사라 붙여 쓴다)
//   before: 앞말 전체가 이 목록에 있어야 한다 — 적(기본적·정신적·산적 같은 한자어가 많다)
// 데는 '-는데·-ㄴ데'(연결 어미)와 모양이 같아 뒤에 조사(가·를·에)가 붙은 꼴만 본다.
const DEP = [
  { dep: '수', finals: [T_L], tails: ['', '있', '없', '도', '가', '는', '를', '밖', '만', '조', '야'] },
  { dep: '줄', finals: [T_N, T_L], tails: ['', '도', '을', '를', '은', '만', '로', '알', '몰'] },
  { dep: '것', finals: [T_N, T_L], tails: ['', '이', '은', '을', '도', '만', '같', '처', '으', '에', '들', '보', '과', '부'] },
  { dep: '때', finals: [T_L], tails: ['', '는', '도', '에', '부', '까', '마', '의', '만', '처', '가', '면'] },
  { dep: '적', before: ['본', '간', '온', '한', '탄', '쓴', '먹은', '읽은', '들은', '받은', '만난', '가본', '해본', '먹어본', '타본', '와본', '어릴', '어렸을', '갔을', '했을', '봤을', '왔을'], tails: ['', '이', '도', '은', '에', '엔'] },
  { dep: '만큼', prev: ['는', '을', '할', '한', '은', '갈', '볼', '올', '될'], tails: ['', '은', '이', '도', '만', '씩'] },
  { dep: '뿐', prev: ['을', '할', '갈', '볼', '올', '될'], tails: ['', '이', '만', '인'] },
  { dep: '데', finals: [T_N, T_L], notPrev: ['운', '군', '한'], tails: ['가', '를', '에'] },
];
const SPACE_EXCEPT = new Set(['날것', '탈것', '들것', '별것', '물때', '한때', '할수록', '갈수록', '볼수록']);
const tailOk = (rule, tail) => rule.tails.some((t) => (t === '' ? tail === '' : tail.startsWith(t)));
/** 앞말(글자 배열)이 이 의존 명사 앞에 올 관형형으로 보이는가 */
function headOk(rule, head) {
  if (!head.length) return false;
  const last = head.at(-1);
  if (rule.before) return rule.before.includes(head.join(''));
  if (rule.prev) return rule.prev.includes(last);
  if (rule.notPrev?.includes(last)) return false;
  const j = jamo(last);
  return !!j && rule.finals.includes(j.T);
}
const depAt = (w, i) => DEP.find((r) => chars(r.dep).every((c, k) => w[i + k] === c));

// 명사+동사를 붙여 쓴 꼴. 형태소 분석 없이는 위험해서, 일기에 자주 나오는 것만 적어 둔다.
// (공부하다·숙제하다처럼 '명사+하다'는 한 낱말이라 넣지 않는다. '학교가'는 조사 '가'일 수 있어 넣지 않는다.)
const NOUN_VERB = [
  { noun: '시간', verb: /^(가는|간다|갈|갔|가고|가서|가니)/u },
  { noun: '밥', verb: /^먹/u },
];

/** 어절 안에서 띄어 써야 할 자리(글자 위치 목록). 없으면 [] */
export function spaceSplits(w) {
  const word = w.join('');
  const out = new Set();
  if (!SPACE_EXCEPT.has(word)) {
    for (let i = 1; i < w.length; i++) {
      const rule = depAt(w, i);
      if (!rule) continue;
      if (SPACE_EXCEPT.has(w[i - 1] + w[i])) continue;
      const tail = w.slice(i + chars(rule.dep).length).join('');
      if (!tailOk(rule, tail) || !headOk(rule, w.slice(0, i))) continue;
      out.add(i);
      break;
    }
  }
  for (const { noun, verb } of NOUN_VERB) {
    const at = word.indexOf(noun);
    if (at < 0) continue;
    const i = chars(word.slice(0, at)).length + chars(noun).length;
    if (i < w.length && verb.test(w.slice(i).join(''))) out.add(i);
  }
  return [...out].sort((a, b) => a - b);
}
const withSpaces = (w, splits) => w.map((c, i) => (splits.includes(i) ? ` ${c}` : c)).join('');

/**
 * 글 한 편에서 특징마다 '쓴 횟수(uses)'와 '헷갈린 자리(errors)'를 규칙으로 센다.
 * errors: [{ feature, start, end, word, why }] (위치는 코드 포인트 기준)
 */
export function scanText(text) {
  const ws = words(text);
  const res = { dwe: { uses: 0, errors: [] }, an: { uses: 0, errors: [] }, space: { uses: 0, errors: [] } };
  ws.forEach((wd, wi) => {
    const w = chars(wd.text);
    const prev = ws[wi - 1];
    const prevJoined = prev && /^\s+$/u.test(gapText(text, prev, wd)) ? prev : null; // 공백만 사이에 둔 앞 어절
    const err = (feature, why) => res[feature].errors.push({ feature, start: wd.start, end: wd.end, word: wd.text, why });

    // 되/돼
    w.forEach((c, i) => {
      if (!isDweFamily(c)) return;
      if (c === '돼' && w[i + 1] === '지') return; // 돼지
      res.dwe.uses++;
      const why = dweInWord(w, i, { sentenceEnd: sentenceEnd(wd.after) });
      if (why) err('dwe', why);
    });

    // 안/않
    if (w[0] === '않') {
      res.an.uses++;
      if (w.length === 1 && ws[wi + 1] && !sentenceEnd(wd.after)) err('an', "않 → 안 (뒤 낱말을 꾸밀 때)");
      else if (AN_VERB_START.has(w[1])) err('an', `않${w[1]} → 안 ${w[1]}`);
    } else if (w[0] === '안') {
      const afterJi = prevJoined && chars(prevJoined.text).at(-1) === '지';
      if (afterJi && (w.length === 1 || ANH_TAIL.has(w[1]))) {
        res.an.uses++;
        err('an', "-지 안 → -지 않");
      } else if (w.length === 1 && ws[wi + 1] && !sentenceEnd(wd.after)) {
        res.an.uses++; // 안 해, 안 가 … (바르게 쓴 자리)
      } else if (w.length > 1 && AN_VERB_START.has(w[1])) {
        res.an.uses++; // 안해·안가: 안/않은 맞음(띄어쓰기는 여기서 세지 않음)
      }
    } else {
      // 붙여 쓴 '-지않': 하지않았다 → 안/않은 맞음, '-지안았다' → 틀림
      for (let i = 1; i < w.length; i++) {
        if (w[i - 1] !== '지') continue;
        if (w[i] === '않') { res.an.uses++; break; }
        if (w[i] === '안' && ANH_TAIL.has(w[i + 1])) { res.an.uses++; err('an', "-지 안 → -지 않"); break; }
      }
    }
    // 어절 안 다른 자리의 '않'(하지않고 등은 위에서 셈) — '않'이 어절 첫 글자가 아니고 '지' 뒤도 아니면 쓴 횟수만
    for (let i = 1; i < w.length; i++) {
      if (w[i] === '않' && w[i - 1] !== '지') res.an.uses++;
    }

    // 띄어쓰기: 붙여 쓴 의존 명사·명사+동사(어절 하나에 헷갈린 자리 하나로 센다)
    const splits = spaceSplits(w);
    if (splits.length) {
      res.space.uses++;
      err('space', `${wd.text} → ${withSpaces(w, splits)}`);
    }
    // 띄어쓰기: 바르게 띄어 쓴 의존 명사·명사+동사(쓴 횟수만)
    if (prevJoined && !SPACE_EXCEPT.has(wd.text)) {
      const pw = chars(prevJoined.text);
      const rule = depAt(w, 0);
      const okDep = rule && tailOk(rule, w.slice(chars(rule.dep).length).join('')) && headOk(rule, pw);
      const okNV = NOUN_VERB.some(({ noun, verb }) => prevJoined.text.endsWith(noun) && verb.test(wd.text));
      if (okDep || okNV) res.space.uses++;
    }
  });
  return res;
}

// 두 어절 사이 글(공백만 있으면 '이어진' 어절로 본다)
function gapText(text, a, b) {
  const C = chars(text);
  return C.slice(a.end, b.start).join('');
}

/** 짐작 결과를 특징별 {uses, errors(수)}로 줄인다 */
export function summarize(scan) {
  const out = {};
  for (const f of FEATURES) out[f.id] = { uses: scan[f.id].uses, errors: scan[f.id].errors.length };
  return out;
}

/**
 * 겹 하나의 고친 자리를 특징으로 나눈다.
 * edit: {pos, del, ins} (source 기준), source: 고치기 전 글, sourceScan: scanText(source)
 * 반환: ['dwe'|'an'|'space'|'other', ...]
 */
export function classifyEdit(edit, sourceScan) {
  const cats = new Set();
  const d = chars(edit.del);
  const n = chars(edit.ins);
  const ds = d.filter((c) => !/\s/u.test(c));
  const ns = n.filter((c) => !/\s/u.test(c));
  const spaceChanged = d.filter((c) => /\s/u.test(c)).length !== n.filter((c) => /\s/u.test(c)).length
    || d.join('') !== n.join('') && ds.join('') === ns.join('');
  let explained = ds.join('') === ns.join('');
  if (!explained && ds.length === ns.length) {
    let ok = true;
    for (let i = 0; i < ds.length; i++) {
      if (ds[i] === ns[i]) continue;
      if (isDweSwap(ds[i], ns[i])) cats.add('dwe');
      else if (isAnSwap(ds[i], ns[i])) cats.add('an');
      else { ok = false; }
    }
    explained = ok;
    if (!ok) { cats.delete('dwe'); cats.delete('an'); }
  }
  // 규칙이 찾아 둔 헷갈린 자리와 겹치는 고침도 그 특징으로 센다(예: '되요'→'돼요.'처럼 다른 고침과 섞인 경우)
  const s = edit.pos;
  const e = edit.pos + d.length;
  const hits = (er) => (d.length ? er.start < e && s < er.end : er.start < s && s < er.end); // 넣기만 한 고침은 어절 안쪽일 때만
  if (sourceScan) {
    for (const f of ['dwe', 'an', 'space']) {
      if (sourceScan[f].errors.some(hits)) cats.add(f);
    }
  }
  if (spaceChanged && (explained || cats.size)) cats.add('space');
  if (!explained) cats.add('other');
  if (!cats.size) cats.add('other');
  return [...cats];
}
