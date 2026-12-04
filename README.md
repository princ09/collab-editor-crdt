# Collaborative editor (CRDT)

Real-time text editing where several people type at once and every copy ends up identical, with no central lock. Node websocket server plus a static page.

- **Live demo:** https://princ09.github.io/collab-editor-crdt/ (section 2 uses the Render backend)
- **API:** https://collab-editor-crdt.onrender.com/health

## How it works
- **RGA text CRDT** (`docs/crdt.js`): each character has a unique id (`counter@site`, a Lamport counter). An insert names the character it goes after. Concurrent inserts at the same spot are ordered by id, so all replicas pick the same order.
- **Deletes are tombstones**, so a delete and an insert that cross each other still merge.
- **Operations are idempotent and tolerate reordering:** an insert waits until its parent character exists; a delete that arrives early is remembered.
- **Offline edits** are queued and sent on reconnect; the demo shows two replicas converging after one was offline.
- **Server** (`server.js`): rooms hold a copy of the document, send a snapshot to new clients, and relay operations. The same CRDT code runs in the browser and on the server.

## Run
    npm install
    npm test
    npm start

## Honest limits
- Tombstones are never garbage collected, so a long-lived document grows. Position lookup is linear, fine for pages of text, not for books.
- Plain text only: no formatting, no per-user cursors shown to others.
- Server state is in memory and resets on restart or when Render free sleeps. Rooms are open to anyone who knows the name. There is no auth.
- Relay assumes each client sends its own operations in order; the CRDT itself handles reordering, but the server does not persist history.
