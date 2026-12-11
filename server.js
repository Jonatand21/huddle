const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static('public'));

// In-memory state (resets on restart)
const text = { general: [], random: [], dev: [] };
const voice = { Lounge: new Map(), 'Study hall': new Map() };
const users = new Map(); // socket.id -> { name, room }

const voiceState = () =>
  Object.fromEntries(Object.entries(voice).map(([r, m]) => [r, [...m].map(([id, name]) => ({ id, name }))]));
const online = () => [...users].map(([id, u]) => ({ id, name: u.name }));

io.on('connection', (socket) => {
  const leave = () => {
    const u = users.get(socket.id);
    if (!u || !u.room) return;
    voice[u.room].delete(socket.id);
    for (const id of voice[u.room].keys()) io.to(id).emit('peer-left', socket.id);
    u.room = null;
    io.emit('voice', voiceState());
  };

  socket.on('join', (name) => {
    name = String(name || '').trim().slice(0, 24) || 'Guest';
    users.set(socket.id, { name, room: null });
    socket.emit('init', { id: socket.id, text: Object.keys(text), voice: voiceState() });
    io.emit('online', online());
  });

  socket.on('history', (ch, cb) => cb && cb(text[ch] || []));

  socket.on('message', ({ channel, body }) => {
    const u = users.get(socket.id);
    body = String(body || '').trim().slice(0, 2000);
    if (!u || !text[channel] || !body) return;
    const msg = { id: socket.id, name: u.name, body, ts: Date.now() };
    text[channel].push(msg);
    if (text[channel].length > 100) text[channel].shift();
    io.emit('message', { channel, msg });
  });

  socket.on('voice:join', (room, cb) => {
    const u = users.get(socket.id);
    if (!u || !voice[room]) return;
    leave();
    const peers = [...voice[room].keys()];
    voice[room].set(socket.id, u.name);
    u.room = room;
    cb && cb(peers);
    io.emit('voice', voiceState());
  });

  socket.on('voice:leave', leave);
  socket.on('signal', ({ to, data }) => io.to(to).emit('signal', { from: socket.id, data }));
  socket.on('disconnect', () => {
    leave();
    users.delete(socket.id);
    io.emit('online', online());
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Huddle running at http://localhost:${PORT}`));
