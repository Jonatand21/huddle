const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const util = require('util');
const db = require('./db');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static(path.join(__dirname, 'public')));

const BOT = 'Jukebox';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || crypto.randomBytes(4).toString('hex');
if (!process.env.ADMIN_PASSWORD) console.log(`No ADMIN_PASSWORD set. Temporary admin password: ${ADMIN_PASSWORD}`);
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();

/* ---------- accounts ---------- */
const scrypt = util.promisify(crypto.scrypt);
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
if (!process.env.SESSION_SECRET) console.log('No SESSION_SECRET set: everyone is signed out whenever the server restarts.');
const RESERVED = new Set([BOT.toLowerCase(), 'system', 'admin']);
const DEFAULTS = { displayName: '', volume: 60, echo: true, noise: true };
const hueOf = (n) => [...n].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 360;
const settingsOf = (acc) => ({ ...DEFAULTS, hue: hueOf(acc.name), ...acc.settings });
const mac = (p) => crypto.createHmac('sha256', SECRET).update(p).digest('base64url');
const sign = (u) => {
  const p = Buffer.from(JSON.stringify({ u, e: Date.now() + 30 * 864e5 })).toString('base64url');
  return p + '.' + mac(p);
};
const verify = (t) => {
  try {
    const [p, m] = String(t).split('.');
    if (!crypto.timingSafeEqual(Buffer.from(m), Buffer.from(mac(p)))) return null;
    const d = JSON.parse(Buffer.from(p, 'base64url').toString());
    return d.e > Date.now() ? d.u : null;
  } catch { return null; }
};
async function hashPw(pw) {
  const s = crypto.randomBytes(16);
  return s.toString('hex') + ':' + (await scrypt(pw, s, 64)).toString('hex');
}
async function checkPw(pw, stored) {
  const [s, h] = stored.split(':');
  return crypto.timingSafeEqual(await scrypt(pw, Buffer.from(s, 'hex'), 64), Buffer.from(h, 'hex'));
}

app.set('trust proxy', 1);
app.use(express.json({ limit: '10kb' }));
const hits = new Map();
const tooMany = (ip) => {
  const now = Date.now(), a = (hits.get(ip) || []).filter((t) => now - t < 600000);
  a.push(now); hits.set(ip, a);
  return a.length > 20;
};
const route = (fn) => (req, res) => fn(req, res).catch((e) => {
  console.error(e);
  res.status(500).json({ error: 'Server error. Try again.' });
});
const fail = (res, code, error) => res.status(code).json({ error });
const auth = async (req) => {
  const un = verify((req.headers.authorization || '').replace('Bearer ', ''));
  return un ? db.get(un) : null;
};
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

app.post('/api/register', route(async (req, res) => {
  if (tooMany(req.ip)) return fail(res, 429, 'Too many attempts. Wait a few minutes.');
  const { username = '', password = '' } = req.body || {};
  if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) return fail(res, 400, 'Username must be 3 to 20 letters, numbers or underscores.');
  if (RESERVED.has(username.toLowerCase())) return fail(res, 400, 'That username is reserved.');
  if (typeof password !== 'string' || password.length < 8 || password.length > 100) return fail(res, 400, 'Password must be at least 8 characters.');
  if (!(await db.create(username, await hashPw(password), {}))) return fail(res, 409, 'That username is taken.');
  res.json({ token: sign(username), settings: settingsOf({ name: username, settings: {} }) });
}));

app.post('/api/login', route(async (req, res) => {
  if (tooMany(req.ip)) return fail(res, 429, 'Too many attempts. Wait a few minutes.');
  const { username = '', password = '' } = req.body || {};
  const acc = await db.get(String(username));
  if (!acc || !(await checkPw(String(password), acc.hash))) return fail(res, 401, 'Wrong username or password.');
  res.json({ token: sign(acc.name), settings: settingsOf(acc) });
}));

app.get('/api/me', route(async (req, res) => {
  const acc = await auth(req);
  acc ? res.json({ username: acc.name, settings: settingsOf(acc) }) : fail(res, 401, 'Signed out.');
}));

app.put('/api/settings', route(async (req, res) => {
  const acc = await auth(req);
  if (!acc) return fail(res, 401, 'Signed out.');
  const b = req.body || {}, dn = String(b.displayName || '').trim().slice(0, 24);
  if (dn && dn.toLowerCase() !== acc.name.toLowerCase() && (RESERVED.has(dn.toLowerCase()) || (await db.get(dn))))
    return fail(res, 409, 'That display name is taken.');
  const settings = {
    displayName: dn,
    hue: clamp(Math.round(+b.hue) || 0, 0, 359),
    volume: clamp(Math.round(+b.volume) || 0, 0, 100),
    echo: !!b.echo,
    noise: !!b.noise,
  };
  await db.setSettings(acc.name, settings);
  res.json({ settings: settingsOf({ ...acc, settings }) });
}));

// In-memory state (resets on restart)
const text = { general: [], random: [], dev: [] };
const voice = { Lounge: new Map(), 'Study hall': new Map() };
const users = new Map(); // id -> { name, room, admin, tries }
const bans = new Map();  // ip -> { id, name }
const music = {};        // room -> { queue, cur, paused, offset, since, channel }
let banId = 0, trackId = 0;

const ipOf = (s) => String(s.handshake.headers['x-forwarded-for'] || s.handshake.address || '').split(',')[0].trim();
const online = () => [...users].map(([id, u]) => ({ id, name: u.name, hue: u.hue, admin: !!u.admin }));
const banList = () => [...bans.values()];
const toAdmins = (ev, d) => users.forEach((u, id) => u.admin && io.to(id).emit(ev, d));

const voiceState = () =>
  Object.fromEntries(Object.entries(voice).map(([r, m]) => {
    const a = [...m].map(([id, name]) => ({ id, name, hue: users.get(id)?.hue }));
    if (music[r] && music[r].cur) a.push({ id: 'bot', name: BOT, bot: true });
    return [r, a];
  }));

/* ---------- chat helpers ---------- */
function post(channel, msg) {
  text[channel].push(msg);
  if (text[channel].length > 100) text[channel].shift();
  io.emit('message', { channel, msg });
}
const say = (channel, body) => text[channel] && post(channel, { id: 'bot', name: BOT, body, ts: Date.now(), bot: true });

/* ---------- music bot ---------- */
function mstate(r) {
  const m = music[r];
  if (!m || !m.cur) return { track: null };
  return { track: m.cur, paused: m.paused, pos: (m.paused ? m.offset : m.offset + Date.now() - m.since) / 1000 };
}
const bcast = (r) => io.to('v:' + r).emit('music', mstate(r));

function next(r) {
  const m = music[r];
  m.cur = m.queue.shift() || null;
  m.offset = 0; m.since = Date.now(); m.paused = false;
  say(m.channel, m.cur ? `Now playing: ${m.cur.title} (requested by ${m.cur.by})` : 'Queue finished.');
  bcast(r);
  io.emit('voice', voiceState());
}

async function resolve(input) {
  let u;
  try { u = new URL(input); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.replace(/^www\./, '');
  let vid = null;
  if (host === 'youtu.be') vid = u.pathname.slice(1);
  else if (host.endsWith('youtube.com')) vid = u.searchParams.get('v') || (u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{11})/) || [])[1];
  if (vid) {
    vid = vid.slice(0, 11);
    if (!/^[\w-]{11}$/.test(vid)) return null;
    try {
      const r = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + vid), { signal: AbortSignal.timeout(4000) });
      if (!r.ok) return null;
      return { kind: 'yt', vid, title: (await r.json()).title };
    } catch { return { kind: 'yt', vid, title: 'YouTube video' }; }
  }
  const name = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '') || host;
  return { kind: 'audio', url: u.href, title: name };
}

async function botCmd(u, channel, body) {
  const [cmd, ...rest] = body.slice(1).trim().split(/\s+/);
  const c = (cmd || '').toLowerCase(), arg = rest.join(' '), r = u.room, m = r && music[r];
  if (c === 'help') return say(channel, 'Commands: !play <YouTube link or audio URL>, !pause, !resume, !skip, !stop, !queue. Join a voice channel first.');
  if (!['play', 'p', 'pause', 'resume', 'skip', 'stop', 'queue', 'q'].includes(c)) return;
  if (!r) return say(channel, `${u.name}, join a voice channel first, then summon me.`);
  switch (c) {
    case 'play': case 'p': {
      if (!arg) return say(channel, 'Usage: !play <YouTube link or audio URL>');
      const t = await resolve(arg);
      if (!t) return say(channel, "I couldn't play that. Send a YouTube link or a direct audio URL (.mp3, .ogg or a radio stream).");
      if (u.room !== r) return;
      const mm = music[r] || (music[r] = { queue: [], cur: null, paused: false, offset: 0, since: 0, channel });
      Object.assign(t, { id: ++trackId, by: u.name });
      mm.channel = channel; mm.queue.push(t);
      if (mm.cur) say(channel, `Queued: ${t.title} (#${mm.queue.length})`); else next(r);
      return;
    }
    case 'pause':
      if (m && m.cur && !m.paused) { m.offset += Date.now() - m.since; m.paused = true; m.channel = channel; bcast(r); say(channel, 'Paused.'); }
      return;
    case 'resume':
      if (m && m.cur && m.paused) { m.since = Date.now(); m.paused = false; m.channel = channel; bcast(r); say(channel, 'Resumed.'); }
      return;
    case 'skip':
      if (m && m.cur) { m.channel = channel; next(r); } else say(channel, 'Nothing is playing.');
      return;
    case 'stop':
      if (m && m.cur) { m.queue = []; m.cur = null; m.channel = channel; bcast(r); io.emit('voice', voiceState()); say(channel, 'Stopped and cleared the queue.'); }
      return;
    default:
      say(channel, m && m.cur
        ? `Now playing: ${m.cur.title}` + (m.queue.length ? '\nUp next: ' + m.queue.map((t, i) => `${i + 1}. ${t.title}`).join(', ') : '')
        : 'The queue is empty.');
  }
}

/* ---------- connections ---------- */
io.use((socket, nxt) => (bans.has(ipOf(socket)) ? nxt(new Error('banned')) : nxt()));

io.on('connection', (socket) => {
  const isAdmin = () => users.get(socket.id)?.admin;
  const kickOut = (id, ev) => {
    const s = io.sockets.sockets.get(id);
    if (!s) return;
    s.emit(ev);
    setTimeout(() => s.disconnect(true), 100);
  };

  const leave = () => {
    const u = users.get(socket.id);
    if (!u || !u.room) return;
    const r = u.room;
    voice[r].delete(socket.id);
    socket.leave('v:' + r);
    for (const id of voice[r].keys()) io.to(id).emit('peer-left', socket.id);
    u.room = null;
    if (!voice[r].size) delete music[r];
    io.emit('voice', voiceState());
  };

  socket.on('join', async (arg) => {
    if (users.has(socket.id)) return;
    let name, hue, account = null;
    if (arg && typeof arg === 'object' && arg.token) {
      const un = verify(arg.token), acc = un && (await db.get(un));
      if (!acc) return socket.emit('joinerr', 'Your session expired. Sign in again.');
      const s = settingsOf(acc);
      account = acc.name; name = s.displayName || acc.name; hue = s.hue;
    } else {
      name = String((typeof arg === 'string' ? arg : arg && arg.name) || '').trim().slice(0, 24) || 'Guest';
      if (RESERVED.has(name.toLowerCase()) || (await db.get(name)))
        return socket.emit('joinerr', 'That name belongs to an account. Pick another or sign in.');
    }
    if (users.has(socket.id)) return;
    users.set(socket.id, { name, hue, account, room: null, admin: false, tries: 0 });
    socket.emit('init', { id: socket.id, name, hue, account: !!account, text: Object.keys(text), voice: voiceState() });
    io.emit('online', online());
  });

  // Re-read the saved account settings after the user changes them
  socket.on('refresh', async () => {
    const u = users.get(socket.id);
    if (!u || !u.account) return;
    const acc = await db.get(u.account);
    if (!acc) return;
    const s = settingsOf(acc);
    u.name = s.displayName || acc.name; u.hue = s.hue;
    if (u.room) voice[u.room].set(socket.id, u.name);
    socket.emit('profile', { name: u.name, hue: u.hue });
    io.emit('online', online());
    io.emit('voice', voiceState());
  });

  socket.on('history', (ch, cb) => cb && cb(text[ch] || []));

  socket.on('message', ({ channel, body }) => {
    const u = users.get(socket.id);
    body = String(body || '').trim().slice(0, 2000);
    if (!u || !text[channel] || !body) return;
    if (body.startsWith('/admin ')) { // never posted to chat
      if (u.admin) return;
      if (++u.tries > 5 || !crypto.timingSafeEqual(sha(body.slice(7).trim()), sha(ADMIN_PASSWORD)))
        return socket.emit('notice', 'Wrong admin password.');
      u.admin = true;
      socket.emit('admin');
      socket.emit('bans', banList());
      return io.emit('online', online());
    }
    post(channel, { id: socket.id, name: u.name, hue: u.hue, body, ts: Date.now() });
    if (body[0] === '!') botCmd(u, channel, body);
  });

  /* moderation */
  socket.on('kick', (id) => {
    const t = users.get(id);
    if (!isAdmin() || !t || t.admin) return;
    kickOut(id, 'kicked');
    socket.emit('notice', `${t.name} was kicked.`);
  });
  socket.on('ban', (id) => {
    const t = users.get(id), s = io.sockets.sockets.get(id);
    if (!isAdmin() || !t || !s || t.admin) return;
    const ip = ipOf(s);
    const same = [...users.keys()].filter((x) => { const sk = io.sockets.sockets.get(x); return sk && ipOf(sk) === ip; });
    if (same.some((x) => users.get(x).admin))
      return socket.emit('notice', `Can't ban ${t.name}: they share an IP address with an admin.`);
    bans.set(ip, { id: ++banId, name: t.name });
    same.forEach((x) => kickOut(x, 'banned'));
    toAdmins('bans', banList());
    socket.emit('notice', `${t.name} was banned.`);
  });
  socket.on('unban', (id) => {
    if (!isAdmin()) return;
    for (const [ip, b] of bans) if (b.id === id) bans.delete(ip);
    toAdmins('bans', banList());
  });

  /* voice */
  socket.on('voice:join', (room, cb) => {
    const u = users.get(socket.id);
    if (!u || !voice[room]) return;
    leave();
    const peers = [...voice[room].keys()];
    voice[room].set(socket.id, u.name);
    u.room = room;
    socket.join('v:' + room);
    cb && cb(peers);
    socket.emit('music', mstate(room));
    io.emit('voice', voiceState());
  });
  socket.on('voice:leave', leave);
  socket.on('signal', ({ to, data }) => io.to(to).emit('signal', { from: socket.id, data }));

  socket.on('music:ended', ({ id, err }) => {
    const u = users.get(socket.id), m = u && u.room && music[u.room];
    if (!m || !m.cur || m.cur.id !== id) return;
    if (err) say(m.channel, `Couldn't play "${m.cur.title}", skipping it.`);
    next(u.room);
  });

  socket.on('disconnect', () => {
    leave();
    users.delete(socket.id);
    io.emit('online', online());
  });
});

const PORT = process.env.PORT || 3000;
db.init()
  .then(() => server.listen(PORT, () => console.log(`Huddle running at http://localhost:${PORT}`)))
  .catch((e) => { console.error('Could not start the account database:', e.message); process.exit(1); });
