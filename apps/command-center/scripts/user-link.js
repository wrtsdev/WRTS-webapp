// Recovery: npm run user:link -- you@example.com   Prints a one-time link to set a new password.
import { one, pool } from '../server/db.js';
import { issueLink } from '../server/auth.js';
const u = await one('SELECT id FROM users WHERE email = ? AND is_active = 1', [(process.argv[2] || '').toLowerCase()]);
console.log(u ? await issueLink(u.id) : 'No active user has that email address');
await pool.end();
