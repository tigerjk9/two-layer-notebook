// 기기 안 저장. 기본은 IndexedDB(글 한 편 = 기록 하나), 쓸 수 없는 브라우저에서는 localStorage.
// 예전 판이 localStorage에 남긴 공책은 처음 열 때 IndexedDB로 옮기고 옛 자리를 비운다.
// 아이 글은 이 기기 밖으로 나가지 않는다.
// 글 = { id, kind: 'helped'|'solo', title, date: 'YYYY-MM-DD', original, layers: [{id, who, name, edits:[{pos,del,ins}], createdAt}], createdAt, sample? }

export const KEY = 'two-layer-notebook:v1';
export const VERSION = 1;

export function emptyState() {
  return { version: VERSION, entries: [], currentId: null, settings: { soloEveryDays: 14, snoozeUntil: null, sound: true }, soloDraft: null };
}

const isStr = (x) => typeof x === 'string';
const isDate = (x) => isStr(x) && /^\d{4}-\d{2}-\d{2}$/.test(x);
const WHO_IDS = ['spell', 'guardian', 'ai', 'teacher'];

function cleanEdit(e) {
  if (!e || !Number.isInteger(e.pos) || e.pos < 0 || !isStr(e.del) || !isStr(e.ins)) return null;
  if (!e.del && !e.ins) return null;
  return { pos: e.pos, del: e.del, ins: e.ins };
}
function cleanLayer(l) {
  if (!l || !isStr(l.id) || !Array.isArray(l.edits)) return null;
  const edits = l.edits.map(cleanEdit);
  if (edits.some((e) => !e)) return null;
  return {
    id: l.id,
    who: WHO_IDS.includes(l.who) ? l.who : 'guardian',
    name: isStr(l.name) ? l.name.slice(0, 40) : '',
    edits,
    createdAt: Number.isFinite(l.createdAt) ? l.createdAt : 0,
  };
}
export function cleanEntry(e) {
  if (!e || !isStr(e.id) || !isStr(e.original)) return null;
  const kind = e.kind === 'solo' ? 'solo' : 'helped';
  const layers = [];
  for (const l of Array.isArray(e.layers) ? e.layers : []) {
    const c = cleanLayer(l);
    if (!c) break; // 하나가 망가지면 그 위 겹들은 기준이 어긋나므로 거기서 멈춘다
    layers.push(c);
  }
  const out = {
    id: e.id,
    kind,
    title: isStr(e.title) ? e.title.slice(0, 80) : '',
    date: isDate(e.date) ? e.date : '2026-01-01',
    original: e.original,
    layers: kind === 'solo' ? [] : layers,
    createdAt: Number.isFinite(e.createdAt) ? e.createdAt : 0,
  };
  if (kind === 'solo') out.done = !!e.done;
  if (e.sample) out.sample = true;
  return out;
}

function cleanDraft(d) {
  if (!d || typeof d !== 'object' || !isStr(d.text)) return null;
  return { title: isStr(d.title) ? d.title.slice(0, 80) : '', date: isDate(d.date) ? d.date : null, text: d.text };
}

export function serialize(state) {
  return JSON.stringify({ version: VERSION, entries: state.entries, currentId: state.currentId, settings: state.settings, soloDraft: state.soloDraft || null });
}

export function deserialize(str) {
  const base = emptyState();
  if (!str) return base;
  let raw;
  try { raw = JSON.parse(str); } catch { return { ...base, recovered: true }; }
  if (!raw || typeof raw !== 'object') return { ...base, recovered: true };
  const entries = (Array.isArray(raw.entries) ? raw.entries : []).map(cleanEntry).filter(Boolean);
  const ids = new Set(entries.map((e) => e.id));
  const s = raw.settings || {};
  return {
    version: VERSION,
    entries,
    currentId: ids.has(raw.currentId) ? raw.currentId : null,
    settings: {
      soloEveryDays: Number.isInteger(s.soloEveryDays) && s.soloEveryDays > 0 ? s.soloEveryDays : 14,
      snoozeUntil: isDate(s.snoozeUntil) ? s.snoozeUntil : null,
      sound: s.sound !== false,
    },
    soloDraft: cleanDraft(raw.soloDraft),
  };
}

export function load(storage = globalThis.localStorage) {
  try { return deserialize(storage?.getItem(KEY)); } catch { return emptyState(); }
}

export function save(state, storage = globalThis.localStorage) {
  try { storage?.setItem(KEY, serialize(state)); return true; } catch { return false; }
}

/** 내보낸 파일을 다시 들여온다. 같은 id가 있으면 들여온 쪽에 새 id를 준다. */
export function mergeImport(state, text) {
  const inc = deserialize(text);
  if (inc.recovered) throw new Error('공책 파일을 읽지 못했어요');
  const have = new Set(state.entries.map((e) => e.id));
  let added = 0;
  for (const e of inc.entries) {
    const copy = { ...e };
    if (have.has(copy.id)) copy.id = `${copy.id}-${Math.random().toString(36).slice(2, 7)}`;
    have.add(copy.id);
    state.entries.push(copy);
    added++;
  }
  return added;
}

// ── IndexedDB ─────────────────────────────────────────────
// 저장 방식과 상관없는 부분(기록 나누기·바뀐 것만 쓰기·옮겨 오기)은 순수 함수와 makeStore에 두고,
// IndexedDB를 직접 만지는 부분(idbBackend)은 얇게 둔다. 시험은 가짜 backend로 한다.

export const DB_NAME = 'two-layer-notebook';
export const DB_VERSION = 1;
const META_ID = 'app';
// IndexedDB 쓰기는 비동기라, 쓰는 도중에 페이지를 닫으면 그 쓰기가 사라질 수 있다.
// 그래서 페이지를 떠날 때 아직 쓰지 못한 것이 있으면 localStorage에 동기로 잠시 맡겨 두고(PENDING_KEY),
// 다음에 열 때 IndexedDB보다 새것이면 그것으로 채운 뒤 지운다.
export const PENDING_KEY = 'two-layer-notebook:pending';

/** 상태 → IndexedDB 기록: meta 한 건 + 글마다 한 건 */
export function toRecords(state) {
  return {
    meta: { id: META_ID, version: VERSION, currentId: state.currentId ?? null, settings: state.settings, soloDraft: state.soloDraft || null },
    entries: state.entries,
  };
}

/** IndexedDB 기록 → 상태(저장 파일과 똑같이 검사한다) */
export function fromRecords(meta, entries) {
  const { id, ...rest } = meta || {};
  return deserialize(JSON.stringify({ ...rest, entries: entries || [] }));
}

const metaJson = (meta) => { const { savedAt, ...rest } = meta || {}; return JSON.stringify(rest); };
const snapshotOf = (records) => ({
  meta: metaJson(records.meta),
  entries: new Map(records.entries.map((e) => [e.id, JSON.stringify(e)])),
});

/** 지난번 쓴 것(snap)과 비교해 바뀐 글만 넣고, 없어진 글은 지운다 */
export function planWrites(snap, state) {
  const rec = toRecords(state);
  const next = snapshotOf(rec);
  const put = rec.entries.filter((e) => snap?.entries.get(e.id) !== next.entries.get(e.id));
  const del = snap ? [...snap.entries.keys()].filter((id) => !next.entries.has(id)) : [];
  const meta = snap?.meta === next.meta ? null : rec.meta;
  return { put, del, meta, next };
}
const hasChanges = (plan) => plan.put.length > 0 || plan.del.length > 0 || !!plan.meta;

/**
 * backend: { getAll(): Promise<{meta, entries}>, apply({put, del, meta}): Promise<void> }
 * local:   옛 공책이 있을 수 있는 localStorage(옮겨 오기용)
 */
export function makeStore(backend, local, kind = 'idb', now = () => Date.now()) {
  let snap = null;
  let chain = Promise.resolve(true);
  const write = async (state) => {
    const plan = planWrites(snap, state);
    if (!hasChanges(plan)) return;
    // 무엇이든 바뀌면 meta에 쓴 때를 남긴다(맡겨 둔 것과 어느 쪽이 새것인지 견줄 때 쓴다)
    plan.meta = { ...toRecords(state).meta, savedAt: now() };
    await backend.apply(plan);
    snap = plan.next;
  };
  const readPending = () => {
    try {
      const raw = local?.getItem(PENDING_KEY);
      if (!raw) return null;
      const p = JSON.parse(raw);
      return p && typeof p.data === 'string' && Number.isFinite(p.at) ? p : null;
    } catch { return null; }
  };
  const dropPending = () => { try { local?.removeItem(PENDING_KEY); } catch { /* 없어도 된다 */ } };
  return {
    kind,
    async load() {
      let got = await backend.getAll();
      const pending = readPending();
      if (pending) {
        const newer = !got.meta || pending.at >= (got.meta.savedAt || 0);
        const st = deserialize(pending.data);
        if (newer && !st.recovered) {
          snap = got.meta ? snapshotOf({ meta: got.meta, entries: got.entries }) : null;
          await write(st);
          got = await backend.getAll();
        }
        dropPending();
      }
      let oldText = null;
      try { oldText = got.meta ? null : local?.getItem(KEY) ?? null; } catch { oldText = null; }
      if (oldText) {
        const old = deserialize(oldText);
        if (!old.recovered) {
          await write(old);
          const back = await backend.getAll();
          const ok = back.meta && back.entries.length === old.entries.length;
          if (ok) { try { local.removeItem(KEY); } catch { /* 지우지 못해도 다음에 다시 옮기지 않는다(meta가 있으므로) */ } }
          const st = fromRecords(back.meta, back.entries);
          snap = snapshotOf(toRecords(st));
          st.migrated = old.entries.length;
          return st;
        }
      }
      const st = fromRecords(got.meta, got.entries);
      snap = got.meta ? snapshotOf({ meta: got.meta, entries: got.entries }) : null;
      return st;
    },
    /** 차례로 쓴다(앞의 쓰기가 끝난 뒤). 성공하면 true */
    save(state) {
      chain = chain.then(() => write(state)).then(() => true, () => false);
      return chain;
    },
    /** 페이지를 떠날 때(동기): 아직 IndexedDB에 다 쓰지 못한 것이 있으면 localStorage에 맡겨 둔다 */
    flush(state) {
      if (!hasChanges(planWrites(snap, state))) return false;
      try { local?.setItem(PENDING_KEY, JSON.stringify({ at: now(), data: serialize(state) })); return true; } catch { return false; }
    },
  };
}

/** localStorage만 쓰는 저장소(IndexedDB를 열 수 없을 때) */
export function localStore(storage = globalThis.localStorage) {
  return { kind: 'local', load: async () => load(storage), save: async (state) => save(state, storage), flush: (state) => save(state, storage) };
}

const req2p = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

/** 실제 IndexedDB backend */
export function idbBackend(idb = globalThis.indexedDB, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    if (!idb) { reject(new Error('IndexedDB 없음')); return; }
    const timer = setTimeout(() => reject(new Error('IndexedDB 열기 시간 초과')), timeoutMs);
    const req = idb.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('entries')) db.createObjectStore('entries', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'id' });
    };
    req.onerror = () => { clearTimeout(timer); reject(req.error); };
    req.onblocked = () => { clearTimeout(timer); reject(new Error('IndexedDB 막힘')); };
    req.onsuccess = () => {
      clearTimeout(timer);
      const db = req.result;
      db.onversionchange = () => db.close(); // 다른 탭이 판을 올리거나 지울 때 막지 않는다
      const done = (tx) => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('abort')); });
      resolve({
        async getAll() {
          const tx = db.transaction(['entries', 'meta'], 'readonly');
          const [entries, meta] = await Promise.all([req2p(tx.objectStore('entries').getAll()), req2p(tx.objectStore('meta').get(META_ID))]);
          await done(tx);
          return { entries: entries || [], meta: meta || null };
        },
        apply({ put, del, meta }) {
          const tx = db.transaction(['entries', 'meta'], 'readwrite');
          const es = tx.objectStore('entries');
          put.forEach((e) => es.put(e));
          del.forEach((id) => es.delete(id));
          if (meta) tx.objectStore('meta').put(meta);
          return done(tx);
        },
      });
    };
  });
}

/** 쓸 수 있는 저장소를 연다: IndexedDB → 안 되면 localStorage */
export async function openStore({ idb = globalThis.indexedDB, local = globalThis.localStorage } = {}) {
  try {
    return makeStore(await idbBackend(idb), local, 'idb');
  } catch {
    return localStore(local);
  }
}
