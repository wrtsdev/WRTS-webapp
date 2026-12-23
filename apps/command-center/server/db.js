import mysql from 'mysql2/promise';
import { config } from './config.js';

export const pool = mysql.createPool({
  ...config.db,
  connectionLimit: 8,
  dateStrings: true,
  timezone: 'Z',
  charset: 'utf8mb4'
});
pool.on('connection', (c) => c.query("SET time_zone = '+00:00', sql_mode = 'STRICT_TRANS_TABLES,NO_ENGINE_SUBSTITUTION'"));

export async function rows(sql, params = [], conn = pool) {
  return (await conn.query(sql, params))[0];
}
export async function one(sql, params = [], conn = pool) {
  return (await rows(sql, params, conn))[0] || null;
}
export async function tx(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const out = await fn(conn);
    await conn.commit();
    return out;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

export class HttpError extends Error {
  constructor(status, message, fields) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export async function audit(actor, action, subjectType, subjectId, detail = null, conn = pool) {
  await conn.query(
    'INSERT INTO audit_log (actor_type, actor_id, actor_name, action, subject_type, subject_id, detail, ip) VALUES (?,?,?,?,?,?,?,?)',
    [actor.type, String(actor.id ?? ''), actor.name || '', action, subjectType, subjectId == null ? null : String(subjectId),
      detail ? JSON.stringify(detail) : null, actor.ip || null]
  );
}
