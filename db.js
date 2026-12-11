// Account storage: Postgres when DATABASE_URL is set, otherwise a local JSON file (dev only).
const fs = require('fs');
const path = require('path');

const url = process.env.DATABASE_URL;
const onRender = process.env.RENDER === 'true';
const FILE = path.join(__dirname, 'data', 'accounts.json');
const key = (n) => String(n).toLowerCase();
let pool = null;
let mem = {};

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
    console.log('Accounts: using Postgres.');
  } else if (onRender) {
    // Render service filesystems are ephemeral unless a persistent disk is mounted.
    // Do not silently accept registrations that will disappear after a restart.
    console.error('ACCOUNTS DISABLED: DATABASE_URL is missing. Add a PostgreSQL database and set DATABASE_URL in Render Environment settings.');
  } else {
    try { mem = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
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
