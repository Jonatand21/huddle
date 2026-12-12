// Account storage: Postgres when DATABASE_URL is set, otherwise a local JSON file (dev only).
const fs = require('fs');
const path = require('path');

const url = process.env.DATABASE_URL;
const onRender = process.env.RENDER === 'true';
const FILE = path.join(__dirname, 'data', 'accounts.json');
const key = (n) => String(n).toLowerCase();
const CHAT = path.join(__dirname, 'data', 'chat.json');
const MOD = path.join(__dirname, 'data', 'mod.json');
let pool = null;
let mem = {};
let chat = { msgs: {}, polls: {}, pins: {} }; // development only (no database): mid -> { channel, msg }, id -> poll/pin
let mod = { bans: [], log: [] }; // development only (no database): bans and the moderation log
const saveMod = () => {
  fs.mkdirSync(path.dirname(MOD), { recursive: true });
  fs.writeFileSync(MOD + '.tmp', JSON.stringify(mod));
  fs.renameSync(MOD + '.tmp', MOD);
};
const saveChat = () => {
  fs.mkdirSync(path.dirname(CHAT), { recursive: true });
  fs.writeFileSync(CHAT + '.tmp', JSON.stringify(chat));
  fs.renameSync(CHAT + '.tmp', CHAT);
};
const dev = () => !pool && !onRender;

exports.init = async () => {
  if (url) {
    const { Pool } = require('pg');
    pool = new Pool({
      connectionString: url,
      ssl: /localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: false },
    });
    // Free hosts (e.g. Neon) close idle connections; without this handler that would crash the server.
    pool.on('error', (e) => console.error('Postgres idle client error:', e.message));
    await pool.query(`CREATE TABLE IF NOT EXISTS accounts (
      key TEXT PRIMARY KEY, name TEXT NOT NULL, hash TEXT NOT NULL, settings JSONB NOT NULL DEFAULT '{}')`);
    // Roles (owner/admin/user/bot) were added later, so upgrade existing tables in place.
    await pool.query(`ALTER TABLE accounts ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'user'`);
    // Chat history, replies and pins survive restarts with the messages.
    await pool.query(`CREATE TABLE IF NOT EXISTS messages (mid BIGINT PRIMARY KEY, channel TEXT NOT NULL, data JSONB NOT NULL)`);
    await pool.query(`CREATE TABLE IF NOT EXISTS polls (id INT PRIMARY KEY, data JSONB NOT NULL)`);
    await pool.query(`CREATE TABLE IF NOT EXISTS pinned_messages (mid BIGINT PRIMARY KEY, channel TEXT NOT NULL, pinned_by TEXT NOT NULL, pinned_at BIGINT NOT NULL)`);
    await pool.query(`CREATE TABLE IF NOT EXISTS images (id TEXT PRIMARY KEY, type TEXT NOT NULL, data BYTEA NOT NULL)`);
    // Pictures get an upload time, so old ones that no message uses can be removed.
    await pool.query(`ALTER TABLE images ADD COLUMN IF NOT EXISTS at BIGINT NOT NULL DEFAULT 0`);
    // Bans and the moderation log also survive a restart.
    await pool.query(`CREATE TABLE IF NOT EXISTS bans (ip TEXT PRIMARY KEY, id BIGSERIAL, name TEXT NOT NULL, at BIGINT NOT NULL DEFAULT 0)`);
    await pool.query(`CREATE TABLE IF NOT EXISTS modlog (id BIGSERIAL PRIMARY KEY, at BIGINT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, note TEXT)`);
    console.log('Accounts and chat history: using Postgres.');
  } else if (onRender) {
    // Render service filesystems are ephemeral unless a persistent disk is mounted.
    // Do not silently accept registrations that will disappear after a restart.
    console.error('ACCOUNTS DISABLED: DATABASE_URL is missing. Add a PostgreSQL database and set DATABASE_URL in Render Environment settings.');
  } else {
    try { mem = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
    try { chat = JSON.parse(fs.readFileSync(CHAT, 'utf8')); } catch {}
    if (!chat || typeof chat !== 'object') chat = { msgs: {}, polls: {}, pins: {} };
    chat.msgs = chat.msgs && typeof chat.msgs === 'object' ? chat.msgs : {};
    chat.polls = chat.polls && typeof chat.polls === 'object' ? chat.polls : {};
    chat.pins = chat.pins && typeof chat.pins === 'object' ? chat.pins : {};
    try { mod = JSON.parse(fs.readFileSync(MOD, 'utf8')); } catch {}
    mod.bans = Array.isArray(mod.bans) ? mod.bans : [];
    mod.log = Array.isArray(mod.log) ? mod.log : [];
    console.log('Accounts: using local data/accounts.json (development only).');
  }
};

const save = () => {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE + '.tmp', JSON.stringify(mem));
  fs.renameSync(FILE + '.tmp', FILE);
};

exports.create = async (name, hash, settings) => {
  if (onRender && !pool) { const e = new Error('Account registration is unavailable because DATABASE_URL is not configured on Render. Add a PostgreSQL database and set DATABASE_URL in the service Environment settings.'); e.code = 'PERSISTENCE_REQUIRED'; throw e; }
  if (pool) {
    const r = await pool.query(
      'INSERT INTO accounts (key, name, hash, settings) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING',
      [key(name), name, hash, settings]);
    return r.rowCount === 1;
  }
  if (mem[key(name)]) return false;
  mem[key(name)] = { name, hash, settings, role: 'user' };
  save();
  return true;
};

exports.get = async (name) => {
  if (onRender && !pool) return null;
  if (pool) {
    const r = await pool.query('SELECT name, hash, settings, role FROM accounts WHERE key = $1', [key(name)]);
    return r.rows[0] || null;
  }
  return mem[key(name)] || null;
};

exports.setSettings = async (name, settings) => {
  if (onRender && !pool) { const e = new Error('Account settings cannot be saved because DATABASE_URL is not configured on Render.'); e.code = 'PERSISTENCE_REQUIRED'; throw e; }
  if (pool) { await pool.query('UPDATE accounts SET settings = $2 WHERE key = $1', [key(name), settings]); return; }
  if (mem[key(name)]) { mem[key(name)].settings = settings; save(); }
};

exports.setRole = async (name, role) => {
  if (onRender && !pool) { const e = new Error('Roles cannot be saved because DATABASE_URL is not configured on Render.'); e.code = 'PERSISTENCE_REQUIRED'; throw e; }
  if (pool) { await pool.query('UPDATE accounts SET role = $2 WHERE key = $1', [key(name), role]); return; }
  if (mem[key(name)]) { mem[key(name)].role = role; save(); }
};

/* ---------- chat history (written as it happens; failures never break chat) ---------- */
exports.saveMsg = async (channel, msg) => {
  if (pool) return void (await pool.query('INSERT INTO messages (mid, channel, data) VALUES ($1,$2,$3) ON CONFLICT (mid) DO UPDATE SET data = EXCLUDED.data', [msg.mid, channel, msg]));
  if (dev()) { chat.msgs[msg.mid] = { channel, msg }; saveChat(); }
};
exports.delMsg = async (mid) => {
  if (pool) return void (await pool.query('DELETE FROM messages WHERE mid = $1', [mid]));
  if (dev()) { delete chat.msgs[mid]; saveChat(); }
};
exports.loadPins = async () => {
  if (pool) {
    const r = await pool.query('SELECT channel, mid, pinned_by, pinned_at FROM pinned_messages ORDER BY pinned_at');
    return r.rows.map((row) => ({ channel: row.channel, mid: Number(row.mid), pinnedBy: row.pinned_by, pinnedAt: Number(row.pinned_at) }));
  }
  return dev() ? Object.values(chat.pins) : [];
};
exports.savePin = async (pin) => {
  if (pool) {
    await pool.query(
      'INSERT INTO pinned_messages (mid, channel, pinned_by, pinned_at) VALUES ($1,$2,$3,$4) ON CONFLICT (mid) DO NOTHING',
      [pin.mid, pin.channel, pin.pinnedBy, pin.pinnedAt]
    );
    return;
  }
  if (dev()) { chat.pins[pin.mid] = pin; saveChat(); }
};
exports.delPin = async (mid) => {
  if (pool) return void (await pool.query('DELETE FROM pinned_messages WHERE mid = $1', [mid]));
  if (dev()) { delete chat.pins[mid]; saveChat(); }
};
exports.savePoll = async (p) => {
  if (pool) return void (await pool.query('INSERT INTO polls (id, data) VALUES ($1,$2) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data', [p.id, p]));
  if (dev()) { chat.polls[p.id] = p; saveChat(); }
};
exports.delPoll = async (id) => {
  if (pool) return void (await pool.query('DELETE FROM polls WHERE id = $1', [id]));
  if (dev()) { delete chat.polls[id]; saveChat(); }
};
exports.saveImage = async (id, type, buf) => { if (pool) await pool.query('INSERT INTO images (id, type, data, at) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [id, type, buf, Date.now()]); };
exports.getImage = async (id) => {
  if (!pool) return null;
  const r = await pool.query('SELECT type, data FROM images WHERE id = $1', [id]);
  return r.rows[0] ? { type: r.rows[0].type, buf: r.rows[0].data } : null;
};
exports.delImage = async (id) => { if (pool) await pool.query('DELETE FROM images WHERE id = $1', [id]); };

/* ---------- bans and moderation log (kept after a restart) ---------- */
exports.loadBans = async () => {
  if (pool) { const r = await pool.query('SELECT ip, id, name, at FROM bans ORDER BY at'); return r.rows; }
  return dev() ? mod.bans : [];
};
exports.addBan = async (ip, name) => {
  if (pool) {
    const r = await pool.query('INSERT INTO bans (ip, name, at) VALUES ($1,$2,$3) ON CONFLICT (ip) DO UPDATE SET name = EXCLUDED.name, at = EXCLUDED.at RETURNING id, name, at', [ip, name, Date.now()]);
    return r.rows[0];
  }
  const row = { id: (mod.bans.reduce((a, b) => Math.max(a, b.id || 0), 0)) + 1, ip, name, at: Date.now() };
  mod.bans = mod.bans.filter((b) => b.ip !== ip).concat(row);
  if (dev()) saveMod();
  return row;
};
exports.delBan = async (id) => {
  if (pool) { await pool.query('DELETE FROM bans WHERE id = $1', [id]); return; }
  mod.bans = mod.bans.filter((b) => b.id !== +id);
  if (dev()) saveMod();
};
exports.addLog = async (actor, action, target, note) => {
  const row = { at: Date.now(), actor, action, target, note: note || '' };
  if (pool) { await pool.query('INSERT INTO modlog (at, actor, action, target, note) VALUES ($1,$2,$3,$4,$5)', [row.at, actor, action, target, row.note]); return row; }
  mod.log = (mod.log || []).concat(row).slice(-200);
  if (dev()) saveMod();
  return row;
};
exports.loadLog = async (limit = 50) => {
  if (pool) {
    const r = await pool.query('SELECT at, actor, action, target, note FROM modlog ORDER BY id DESC LIMIT $1', [limit]);
    return r.rows.reverse();
  }
  return (mod.log || []).slice(-limit);
};
// Remove pictures older than maxAge that no visible message uses, so the free database stays small.
exports.pruneImages = async (keep, maxAgeMs) => {
  if (!pool) return 0;
  const r = await pool.query('DELETE FROM images WHERE at < $1 AND NOT (id = ANY($2::text[]))', [Date.now() - maxAgeMs, keep]);
  return r.rowCount || 0;
};
// The newest 100 unpinned messages per channel, plus pinned messages and polls.
exports.loadChat = async () => {
  if (pool) {
    const m = await pool.query(`WITH recent AS (
      SELECT mid FROM (
        SELECT messages.mid, row_number() OVER (PARTITION BY messages.channel ORDER BY messages.mid DESC) rn
        FROM messages LEFT JOIN pinned_messages ON pinned_messages.mid = messages.mid
        WHERE pinned_messages.mid IS NULL
      ) ranked WHERE rn <= 100
    ), visible AS (
      SELECT mid FROM recent UNION SELECT mid FROM pinned_messages
    )
    SELECT messages.channel, messages.data FROM messages
    JOIN visible ON visible.mid = messages.mid
    ORDER BY messages.mid`);
    const p = await pool.query('SELECT data FROM polls');
    return { msgs: m.rows.map((r) => ({ channel: r.channel, msg: r.data })), polls: p.rows.map((r) => r.data) };
  }
  if (dev()) return { msgs: Object.values(chat.msgs).sort((a, b) => a.msg.mid - b.msg.mid), polls: Object.values(chat.polls) };
  return { msgs: [], polls: [] };
};
