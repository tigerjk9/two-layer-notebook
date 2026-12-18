import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, serialize, deserialize, load, save, mergeImport, KEY, PENDING_KEY, toRecords, fromRecords, planWrites, makeStore, openStore } from '../js/storage.js';
import { makeSamples } from '../js/samples.js';
import { topText } from '../js/layers.js';

const memStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };
/** IndexedDB 대신 쓰는 가짜 backend: 구조화 복제처럼 JSON으로 복사해 둔다 */
const fakeBackend = () => {
  const db = { meta: null, entries: new Map() };
  const copy = (x) => JSON.parse(JSON.stringify(x));
  return {
    db, writes: [],
    async getAll() { return { meta: db.meta && copy(db.meta), entries: [...db.entries.values()].map(copy) }; },
    async apply(plan) {
      this.writes.push({ put: plan.put.map((e) => e.id), del: [...plan.del], meta: !!plan.meta });
      plan.put.forEach((e) => db.entries.set(e.id, copy(e)));
      plan.del.forEach((id) => db.entries.delete(id));
      if (plan.meta) db.meta = copy(plan.meta);
    },
  };
};
const sampleState = () => { const s = emptyState(); s.entries = makeSamples(1000); s.currentId = s.entries[2].id; return s; };

test('저장했다 다시 읽으면 같다', () => {
  const s = emptyState();
  s.entries = makeSamples(1000);
  s.currentId = s.entries[0].id;
  s.settings.sound = false;
  s.soloDraft = { title: '초안', date: '2026-12-18', text: '쓰는 중' };
  const back = deserialize(serialize(s));
  assert.deepEqual(back.entries, s.entries);
  assert.equal(back.currentId, s.currentId);
  assert.equal(back.settings.sound, false);
  assert.deepEqual(back.soloDraft, s.soloDraft);
  // 겹 다시 쌓기까지 같다
  assert.equal(topText(back.entries[0]), topText(s.entries[0]));
});

test('망가진 자료도 앱을 멈추지 않는다', () => {
  assert.deepEqual(deserialize(null).entries, []);
  assert.equal(deserialize('{망가짐').recovered, true);
  const bad = JSON.stringify({ entries: [
    { id: 'ok', kind: 'helped', original: '가', date: 'x', layers: [{ id: 'l', who: 'zzz', name: 1, edits: [{ pos: 0, del: '', ins: '!' }] }] },
    { id: 'no-original' },
    { id: 'b', kind: 'helped', original: '가', layers: [{ id: 'l1', edits: [{ pos: -1, del: '', ins: 'x' }] }, { id: 'l2', edits: [] }] },
    { id: 'solo', kind: 'solo', original: '혼자', layers: [{ id: 'l', edits: [{ pos: 0, del: '', ins: 'x' }] }] },
  ], currentId: 'gone', settings: { soloEveryDays: -3 } });
  const s = deserialize(bad);
  assert.deepEqual(s.entries.map((e) => e.id), ['ok', 'b', 'solo']);
  assert.equal(s.entries[0].layers[0].who, 'guardian');
  assert.equal(s.entries[0].date, '2026-01-01');
  assert.equal(s.entries[1].layers.length, 0); // 망가진 겹부터 위는 버림
  assert.equal(s.entries[2].layers.length, 0); // 혼자 쓴 글에는 겹이 없다
  assert.equal(s.currentId, null);
  assert.equal(s.settings.soloEveryDays, 14);
});

test('localStorage 읽고 쓰기', () => {
  const store = memStore();
  const s = emptyState();
  s.entries.push({ id: 'a', kind: 'solo', date: '2026-12-18', original: '눈이 왔다', layers: [], done: true, createdAt: 1, title: '' });
  assert.equal(save(s, store), true);
  assert.ok(store.m.has(KEY));
  assert.equal(load(store).entries[0].original, '눈이 왔다');
  const full = { getItem: () => null, setItem: () => { throw new Error('QuotaExceeded'); } };
  assert.equal(save(s, full), false);
});

test('들여오기: 같은 id는 새 id로', () => {
  const s = emptyState();
  s.entries = makeSamples(0).slice(0, 2);
  const file = serialize(s);
  const n = mergeImport(s, file);
  assert.equal(n, 2);
  assert.equal(new Set(s.entries.map((e) => e.id)).size, 4);
  assert.throws(() => mergeImport(s, '망가진 파일'));
});

test('IndexedDB 기록으로 나눴다 합쳐도 같다', () => {
  const s = sampleState();
  s.soloDraft = { title: '초안', date: '2026-12-18', text: '쓰는 중' };
  const r = toRecords(s);
  assert.equal(r.meta.id, 'app');
  assert.equal(r.entries.length, s.entries.length);
  const back = fromRecords(JSON.parse(JSON.stringify(r.meta)), JSON.parse(JSON.stringify(r.entries)).reverse());
  assert.deepEqual(new Set(back.entries.map((e) => e.id)), new Set(s.entries.map((e) => e.id)));
  assert.deepEqual(back.entries.find((e) => e.id === s.currentId), s.entries[2]);
  assert.equal(back.currentId, s.currentId);
  assert.deepEqual(back.soloDraft, s.soloDraft);
  assert.deepEqual(fromRecords(null, []).entries, []);
});

test('바뀐 글만 쓰고, 지운 글은 지운다', () => {
  const s = sampleState();
  const first = planWrites(null, s);
  assert.equal(first.put.length, s.entries.length);
  assert.ok(first.meta);
  const none = planWrites(first.next, s);
  assert.deepEqual([none.put.length, none.del.length, none.meta], [0, 0, null]);
  s.entries[0].title = '바꾼 제목';
  const gone = s.entries.pop();
  const p = planWrites(first.next, s);
  assert.deepEqual(p.put.map((e) => e.id), [s.entries[0].id]);
  assert.deepEqual(p.del, [gone.id]);
  assert.equal(p.meta, null);
  s.settings.sound = false;
  assert.ok(planWrites(p.next, s).meta);
});

test('옛 localStorage 공책을 IndexedDB로 옮기고 옛 자리를 비운다', async () => {
  const local = memStore();
  const old = sampleState();
  save(old, local);
  const be = fakeBackend();
  const store = makeStore(be, local);
  const st = await store.load();
  assert.equal(st.migrated, old.entries.length);
  assert.equal(st.entries.length, old.entries.length);
  assert.equal(st.currentId, old.currentId);
  assert.equal(be.db.entries.size, old.entries.length);
  assert.equal(local.getItem(KEY), null);
  // 다시 열면 옮기지 않고 그대로 읽는다
  const again = await makeStore(be, local).load();
  assert.equal(again.migrated, undefined);
  assert.equal(again.entries.length, old.entries.length);
});

test('IndexedDB에 이미 공책이 있으면 localStorage는 건드리지 않는다', async () => {
  const be = fakeBackend();
  const store = makeStore(be, memStore());
  await store.load();
  const s = emptyState();
  s.entries.push({ id: 'a', kind: 'solo', title: '', date: '2026-12-18', original: '눈', layers: [], done: true, createdAt: 1 });
  assert.equal(await store.save(s), true);
  const local = memStore();
  local.setItem(KEY, serialize(sampleState()));
  const st = await makeStore(be, local).load();
  assert.deepEqual(st.entries.map((e) => e.id), ['a']);
  assert.notEqual(local.getItem(KEY), null);
});

test('망가진 옛 자료는 옮기지 않고 남겨 둔다', async () => {
  const local = memStore();
  local.setItem(KEY, '{망가짐');
  const be = fakeBackend();
  const st = await makeStore(be, local).load();
  assert.deepEqual(st.entries, []);
  assert.equal(local.getItem(KEY), '{망가짐');
  assert.equal(be.writes.length, 0);
});

test('저장은 바뀐 것만, 차례대로', async () => {
  const be = fakeBackend();
  const store = makeStore(be, memStore());
  const s = await store.load();
  s.entries = makeSamples(0).slice(0, 3);
  await store.save(s);
  s.entries[1].title = '고침';
  const r = await Promise.all([store.save(s), store.save(s)]);
  assert.deepEqual(r, [true, true]);
  assert.deepEqual(be.writes.map((w) => w.put.length), [3, 1]); // 두 번째 저장은 바뀐 것이 없어 쓰지 않음
});

test('쓰기에 실패하면 false, 다음 저장은 다시 시도한다', async () => {
  const be = fakeBackend();
  const store = makeStore(be, memStore());
  const s = await store.load();
  s.entries = makeSamples(0).slice(0, 1);
  const real = be.apply;
  be.apply = async () => { throw new Error('QuotaExceeded'); };
  assert.equal(await store.save(s), false);
  be.apply = real;
  assert.equal(await store.save(s), true);
  assert.equal(be.db.entries.size, 1);
});

test('IndexedDB가 없으면 localStorage로', async () => {
  const local = memStore();
  const store = await openStore({ idb: undefined, local });
  assert.equal(store.kind, 'local');
  const s = emptyState();
  s.entries.push({ id: 'z', kind: 'solo', title: '', date: '2026-12-18', original: '혼자', layers: [], done: true, createdAt: 1 });
  assert.equal(await store.save(s), true);
  assert.deepEqual((await store.load()).entries.map((e) => e.id), ['z']);
});

test('쓰는 도중에 페이지를 닫아도: 맡겨 둔 것으로 다음에 채운다', async () => {
  const be = fakeBackend();
  const local = memStore();
  let t = 100;
  const store = makeStore(be, local, 'idb', () => t);
  const s = await store.load();
  s.entries = makeSamples(0).slice(0, 4);
  await store.save(s);
  // 보기 글 둘을 지우는 쓰기가 끝나기 전에 페이지가 닫힌다
  const real = be.apply;
  be.apply = () => new Promise(() => {});
  s.entries = s.entries.slice(0, 2);
  store.save(s);
  t = 200;
  assert.equal(store.flush(s), true);
  assert.ok(local.getItem(PENDING_KEY));
  be.apply = real;
  const back = await makeStore(be, local, 'idb', () => 300).load();
  assert.deepEqual(back.entries.map((e) => e.id), s.entries.map((e) => e.id));
  assert.equal(be.db.entries.size, 2);
  assert.equal(local.getItem(PENDING_KEY), null);
});

test('맡겨 둔 것이 IndexedDB보다 오래됐으면 버린다, 바뀐 것이 없으면 맡기지 않는다', async () => {
  const be = fakeBackend();
  const local = memStore();
  const s = emptyState();
  s.entries = makeSamples(0).slice(0, 1);
  local.setItem(PENDING_KEY, JSON.stringify({ at: 50, data: serialize(emptyState()) }));
  const store = makeStore(be, local, 'idb', () => 100);
  await store.load(); // 비어 있는 IndexedDB(meta 없음)에는 맡겨 둔 빈 공책이 들어간다
  await store.save(s);
  assert.equal(store.flush(s), false); // 다 썼으니 맡길 것이 없다
  local.setItem(PENDING_KEY, JSON.stringify({ at: 60, data: serialize(emptyState()) })); // 마지막 쓰기(100)보다 옛것
  const back = await makeStore(be, local).load();
  assert.equal(back.entries.length, 1);
  assert.equal(local.getItem(PENDING_KEY), null);
});
