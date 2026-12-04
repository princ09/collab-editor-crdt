import http from 'node:http';
import { WebSocketServer } from 'ws';
import { Doc } from './docs/crdt.js';

const MAX_ROOMS = 200, MAX_CHARS = 20000;
const rooms = new Map(); // name -> { doc, clients:Set }
function room(name) {
  name = String(name || 'lobby').replace(/[^\w-]/g, '').slice(0, 30) || 'lobby';
  if (!rooms.has(name)) {
    if (rooms.size >= MAX_ROOMS) { rooms.delete(rooms.keys().next().value); }
    rooms.set(name, { name, doc: new Doc('server'), clients: new Set() });
  }
  return rooms.get(name);
}
export function makeServer() {
  const srv = http.createServer((req, res) => {
    res.setHeader('access-control-allow-origin', '*');
    if (req.url === '/health') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ ok: true, rooms: rooms.size })); }
    if (req.url.startsWith('/room/')) { const r = room(decodeURIComponent(req.url.slice(6))); res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ room: r.name, text: r.doc.text(), clients: r.clients.size })); }
    res.statusCode = 404; res.end('not found');
  });
  const wss = new WebSocketServer({ server: srv, maxPayload: 100000 });
  wss.on('connection', (ws, req) => {
    const r = room(new URL(req.url, 'http://x').searchParams.get('room'));
    r.clients.add(ws);
    ws.send(JSON.stringify({ type: 'sync', ops: r.doc.snapshot() }));
    const peers = () => { const m = JSON.stringify({ type: 'peers', n: r.clients.size }); for (const c of r.clients) if (c.readyState === 1) c.send(m); };
    peers();
    ws.on('message', raw => {
      let m; try { m = JSON.parse(raw); } catch { return; }
      if (m.type !== 'ops' || !Array.isArray(m.ops)) return;
      const accepted = [];
      for (const o of m.ops.slice(0, 500)) {
        if (!o || (o.t !== 'ins' && o.t !== 'del') || typeof o.id !== 'string') continue;
        if (o.t === 'ins' && (typeof o.ch !== 'string' || o.ch.length !== 1 || r.doc.length >= MAX_CHARS)) continue;
        r.doc.apply(o); accepted.push(o);
      }
      const out = JSON.stringify({ type: 'ops', ops: accepted });
      for (const c of r.clients) if (c !== ws && c.readyState === 1) c.send(out);
    });
    ws.on('close', () => { r.clients.delete(ws); peers(); });
  });
  return srv;
}
if (process.argv[1] === new URL(import.meta.url).pathname) makeServer().listen(process.env.PORT || 3000, () => console.log('listening'));
