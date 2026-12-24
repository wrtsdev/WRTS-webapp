import { migrate } from '../server/migrate.js';
import { pool } from '../server/db.js';
await migrate();
await pool.end();
