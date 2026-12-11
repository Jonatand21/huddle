// Account storage: Postgres when DATABASE_URL is set, otherwise a local JSON file (dev only).
const fs = require('fs');
const path = require('path');

const url = process.env.DATABASE_URL;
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
    await pool.query(`CREATE TABLE IF NOT EXISTS accounts (
      key TEXT PRIMARY KEY, name TEXT NOT NULL, hash TEXT NOT NULL, settings JSONB NOT NULL DEFAULT '{}')`);
    console.log('Accounts: using Postgres.');
  } else {
    try { mem = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
    console.log('Accounts: no DATABASE_URL set, saving to data/accounts.json (lost when Render free restarts or redeploys).');
  }
};

const save = () => {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE + '.tmp', JSON.stringify(mem));
  fs.renameSync(FILE + '.tmp', FILE);
};

exports.create = async (name, hash, settings) => {
  if (pool) {
    const r = await pool.query(
      'INSERT INTO accounts (key, name, hash, settings) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING',
      [key(name), name, hash, settings]);
    return r.rowCount === 1;
  }
  if (mem[key(name)]) return false;
  mem[key(name)] = { name, hash, settings };
  save();
  return true;
};

exports.get = async (name) => {
  if (pool) {
    const r = await pool.query('SELECT name, hash, settings FROM accounts WHERE key = $1', [key(name)]);
    return r.rows[0] || null;
  }
  return mem[key(name)] || null;
};

exports.setSettings = async (name, settings) => {
  if (pool) { await pool.query('UPDATE accounts SET settings = $2 WHERE key = $1', [key(name), settings]); return; }
  if (mem[key(name)]) { mem[key(name)].settings = settings; save(); }
};
