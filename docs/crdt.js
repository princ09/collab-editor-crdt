// RGA text CRDT. Each char has a unique id "counter@site" (Lamport counter). Deletes are tombstones.
const parse = id => { const [c, s] = id.split('@'); return [Number(c), s]; };
export const cmpId = (a, b) => { const [ca, sa] = parse(a), [cb, sb] = parse(b); return ca !== cb ? ca - cb : sa < sb ? -1 : sa > sb ? 1 : 0; };

export class Doc {
  constructor(site) { this.site = site; this.clock = 0; this.nodes = []; this.index = new Map(); this.pendingDel = new Set(); this.pendingIns = []; }
  get length() { let n = 0; for (const x of this.nodes) if (!x.del) n++; return n; }
  text() { return this.nodes.filter(n => !n.del).map(n => n.ch).join(''); }
  // visible index -> node position in this.nodes
  _pos(visible) { let v = -1; for (let i = 0; i < this.nodes.length; i++) { if (!this.nodes[i].del && ++v === visible) return i; } return -1; }
  idAt(visible) { const p = this._pos(visible); return p < 0 ? null : this.nodes[p].id; }
  visibleIndexOf(id) { if (id == null) return -1; let v = -1; for (const n of this.nodes) { if (!n.del) v++; if (n.id === id) return v; } return -1; }
  localInsert(visible, ch) {
    const origin = visible === 0 ? null : this.idAt(visible - 1);
    const op = { t: 'ins', id: `${++this.clock}@${this.site}`, origin, ch };
    this.apply(op); return op;
  }
  localDelete(visible) {
    const id = this.idAt(visible); if (id == null) return null;
    const op = { t: 'del', id }; this.apply(op); return op;
  }
  apply(op) {
    if (op.t === 'ins') {
      if (this.index.has(op.id)) return false; // idempotent
      if (op.origin != null && !this.index.has(op.origin)) { this.pendingIns.push(op); return false; } // wait for causal dependency
      const c = parseInt(op.id, 10); if (c > this.clock) this.clock = c;
      let i = op.origin == null ? 0 : this.nodes.findIndex(n => n.id === op.origin) + 1;
      while (i < this.nodes.length && cmpId(this.nodes[i].id, op.id) > 0) i++; // skip concurrent siblings with higher id
      const node = { id: op.id, origin: op.origin, ch: op.ch, del: this.pendingDel.delete(op.id) };
      this.nodes.splice(i, 0, node); this.index.set(op.id, node);
      this._drain(); return true;
    }
    if (op.t === 'del') {
      const n = this.index.get(op.id);
      if (!n) { this.pendingDel.add(op.id); return false; }
      const changed = !n.del; n.del = true; return changed;
    }
    return false;
  }
  _drain() { let again = true; while (again) { again = false; for (let k = 0; k < this.pendingIns.length; k++) { const o = this.pendingIns[k]; if (o.origin == null || this.index.has(o.origin)) { this.pendingIns.splice(k, 1); this.apply(o); again = true; break; } } } }
  // full state as operations, for syncing a new replica
  snapshot() { const ops = []; for (const n of this.nodes) ops.push({ t: 'ins', id: n.id, origin: n.origin, ch: n.ch }); for (const n of this.nodes) if (n.del) ops.push({ t: 'del', id: n.id }); return ops; }
  merge(ops) { for (const o of ops) this.apply(o); }
  // turn a textarea edit (old text -> new text) into ops using common prefix/suffix
  applyTextChange(next) {
    const prev = this.text(); if (prev === next) return [];
    let a = 0; while (a < prev.length && a < next.length && prev[a] === next[a]) a++;
    let b = 0; while (b < prev.length - a && b < next.length - a && prev[prev.length - 1 - b] === next[next.length - 1 - b]) b++;
    const ops = [];
    for (let k = prev.length - b - a; k > 0; k--) ops.push(this.localDelete(a));
    const ins = next.slice(a, next.length - b);
    for (let k = 0; k < ins.length; k++) ops.push(this.localInsert(a + k, ins[k]));
    return ops;
  }
}
