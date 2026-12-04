import test from 'node:test'; import assert from 'node:assert/strict';
import { Doc } from '../docs/crdt.js';
import { makeServer } from '../server.js';
import { WebSocket } from 'ws';

const typeAll = (d, s, at = 0) => { const ops = []; for (let i = 0; i < s.length; i++) ops.push(d.localInsert(at + i, s[i])); return ops; };
const shuffle = (a, seed) => { a = a.slice(); let x = seed; for (let i = a.length - 1; i > 0; i--) { x = (x * 1103515245 + 12345) & 0x7fffffff; const j = x % (i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

test('local edits', () => { const d = new Doc('a'); typeAll(d, 'hello'); d.localDelete(1); assert.equal(d.text(), 'hllo'); });
test('concurrent inserts at same spot converge', () => {
  const a = new Doc('a'), b = new Doc('b'); const base = typeAll(a, 'ab'); base.forEach(o => b.apply(o));
  const oa = typeAll(a, 'XX', 1), ob = typeAll(b, 'YY', 1);
  oa.forEach(o => b.apply(o)); ob.forEach(o => a.apply(o));
  assert.equal(a.text(), b.text()); assert.equal(a.text().length, 6);
});
test('insert and delete of same char concurrently', () => {
  const a = new Doc('a'), b = new Doc('b'); typeAll(a, 'abc').forEach(o => b.apply(o));
  const da = a.localDelete(1); const ob = b.localInsert(2, 'Z'); a.apply(ob); b.apply(da);
  assert.equal(a.text(), b.text()); assert.equal(a.text(), 'aZc');
});
test('idempotent and out-of-order delivery', () => {
  const a = new Doc('a'); const ops = typeAll(a, 'hello world'); ops.push(a.localDelete(0)); ops.push(a.localDelete(0));
  for (let seed = 1; seed <= 20; seed++) { const b = new Doc('b'); const sh = shuffle(ops, seed); sh.forEach(o => b.apply(o)); sh.forEach(o => b.apply(o)); assert.equal(b.text(), a.text(), 'seed ' + seed); }
});
test('three replicas, random concurrent edits, all converge', () => {
  const docs = ['a', 'b', 'c'].map(s => new Doc(s)); let seed = 7; const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const log = [[], [], []];
  for (let round = 0; round < 30; round++) {
    docs.forEach((d, k) => { for (let e = 0; e < 4; e++) { if (d.length > 0 && rnd(3) === 0) { const o = d.localDelete(rnd(d.length)); if (o) log[k].push(o); } else log[k].push(d.localInsert(rnd(d.length + 1), String.fromCharCode(97 + rnd(26)))); } });
    if (round % 5 === 4) docs.forEach((d, k) => docs.forEach((e, j) => { if (j !== k) log[k].forEach(o => e.apply(o)); }));
  }
  docs.forEach((d, k) => docs.forEach((e, j) => { if (j !== k) shuffle(log[k], k * 3 + j).forEach(o => e.apply(o)); }));
  assert.equal(docs[0].text(), docs[1].text()); assert.equal(docs[1].text(), docs[2].text());
});
test('textarea diff produces ops', () => { const d = new Doc('a'); d.applyTextChange('hello'); d.applyTextChange('help!'); assert.equal(d.text(), 'help!'); d.applyTextChange(''); assert.equal(d.text(), ''); });
test('snapshot sync', () => { const a = new Doc('a'); typeAll(a, 'sync me'); a.localDelete(0); const b = new Doc('b'); b.merge(a.snapshot()); assert.equal(b.text(), a.text()); });
test('websocket relay between two clients', async () => {
  const srv = makeServer().listen(0); const port = srv.address().port;
  const open = () => new Promise(r => { const w = new WebSocket(`ws://localhost:${port}/?room=t1`); const d = new Doc(Math.random().toString(36).slice(2, 6)); const got = []; w.on('message', m => { const j = JSON.parse(m); if (j.type === 'sync' || j.type === 'ops') { d.merge(j.ops); got.push(j.type); } }); w.on('open', () => r({ w, d, got })); });
  const A = await open(), B = await open();
  A.w.send(JSON.stringify({ type: 'ops', ops: typeAll(A.d, 'hi there') }));
  await new Promise(r => setTimeout(r, 200));
  assert.equal(B.d.text(), 'hi there');
  const C = await open(); await new Promise(r => setTimeout(r, 200)); assert.equal(C.d.text(), 'hi there');
  A.w.close(); B.w.close(); C.w.close(); srv.close();
});
