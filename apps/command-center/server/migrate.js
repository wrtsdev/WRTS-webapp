import fs from 'node:fs/promises';
import { pool } from './db.js';
import { seedReference } from './seed.js';

const dir = new URL('../migrations/', import.meta.url);

export async function migrate() {
  const conn = await pool.getConnection();
  try {
    const [[lock]] = await conn.query("SELECT GET_LOCK('wrts_cc_migrate', 30) AS ok");
    if (!lock.ok) throw new Error('Another process is migrating the database');
    await conn.query('CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(120) PRIMARY KEY, applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)');
    const [done] = await conn.query('SELECT name FROM schema_migrations');
    const applied = new Set(done.map((r) => r.name));
    for (const file of (await fs.readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
      if (applied.has(file)) continue;
      const sql = await fs.readFile(new URL(file, dir), 'utf8');
      for (const stmt of sql.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean)) await conn.query(stmt);
      await conn.query('INSERT INTO schema_migrations (name) VALUES (?)', [file]);
      console.log(`Applied migration ${file}`);
    }
    await seedReference(conn);
  } finally {
    await conn.query("SELECT RELEASE_LOCK('wrts_cc_migrate')").catch(() => {});
    conn.release();
  }
}
