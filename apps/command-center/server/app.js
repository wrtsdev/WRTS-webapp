import express, { Router } from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { rows, one, pool, audit, HttpError } from './db.js';
import * as auth from './auth.js';
import * as store from './store.js';
import * as flow from './workflows.js';
import * as hubspot from './hubspot.js';
import { overview, integrations, agentPerformance } from './overview.js';
import { agentApi } from './agent-api.js';
import { resources } from './resources.js';
import { lists, scoring } from './lists.js';

const { requireUser, requireRole, sameSite } = auth;

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet({
    contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], styleSrc: ["'self'"], fontSrc: ["'self'"], imgSrc: ["'self'", 'data:'], frameAncestors: ["'none'"], upgradeInsecureRequests: config.production ? [] : null } },
    referrerPolicy: { policy: 'no-referrer' }
  }));
  app.use((req, res, next) => { res.set('X-Robots-Tag', 'noindex, nofollow'); next(); });

  const api = Router();
  api.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  api.use(express.json({ limit: '300kb' }));
  api.use((req, res, next) => { req.body ??= {}; if (typeof req.body !== 'object' || Array.isArray(req.body)) throw new HttpError(400, 'Send a JSON object'); next(); });
  api.get('/health', async (req, res) => { await one('SELECT 1'); res.json({ ok: true }); });
  api.use('/agent', agentApi);
  api.use(sameSite);

  const limit = rateLimit({ windowMs: 15 * 60e3, limit: config.production ? 30 : 1000, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Wait 15 minutes and try again.' } });
  api.get('/setup', async (req, res) => res.json({ needed: await auth.needsSetup() }));
  api.post('/setup', limit, auth.setup);
  api.post('/login', limit, auth.login);
  api.post('/set-password', limit, auth.setPassword);
  api.post('/logout', async (req, res) => { await auth.endSession(req, res); res.json({ ok: true }); });

  api.use(requireUser);
  const edit = requireRole('owner', 'operator');
  const owner = requireRole('owner');
  api.get('/me', (req, res) => res.json(req.user));
  api.get('/meta', (req, res) => res.json({ lists, scoring, resources: Object.fromEntries(Object.entries(resources).map(([k, r]) => [k, { label: r.label, title: r.title, fields: r.fields }])), portal: config.hubspot.portalId, handoff: hubspot.canHandOff() }));
  api.get('/overview', async (req, res) => res.json(await overview()));
  api.get('/integrations', async (req, res) => res.json(await integrations()));
  api.get('/agent-performance', async (req, res) => res.json(await agentPerformance()));
  api.get('/coverage-map', async (req, res) => res.json(await rows('SELECT jurisdiction, category, MAX(researched_on) AS last, COUNT(*) AS visits FROM coverage WHERE archived_at IS NULL GROUP BY jurisdiction, category')));

  api.get('/approvals', async (req, res) => res.json(await flow.approvals(['pending', 'approved', 'declined', 'withdrawn'].includes(req.query.status) ? req.query.status : null)));
  api.post('/approvals', edit, async (req, res) => res.status(201).json(await flow.requestApproval(req.body, req.actor)));
  api.post('/approvals/:id/decide', owner, async (req, res) => res.json(await flow.decide(req.params.id, req.body, req.actor)));
  api.post('/findings/:id/promote', edit, async (req, res) => res.status(201).json(await flow.promoteFinding(req.params.id, req.actor)));

  api.post('/hubspot/sync', edit, async (req, res) => { const r = await hubspot.sync(); await audit(req.actor, 'updated from HubSpot', 'integrations', 'hubspot', r); res.json(r); });
  api.get('/hubspot/deals/:id', async (req, res) => res.json(await one('SELECT * FROM hubspot_deals WHERE deal_id = ?', [req.params.id])));
  api.get('/opportunities/:id/companies', edit, async (req, res) => res.json(await hubspot.companyMatches((await store.get('opportunities', req.params.id)).organization)));
  api.post('/opportunities/:id/handoff', owner, async (req, res) => res.json(await hubspot.handOff(Number(req.params.id), req.body, req.actor)));
  api.post('/opportunities/:id/handoff/resolve', owner, async (req, res) => res.json(await hubspot.resolveHandOff(Number(req.params.id), req.body, req.actor)));

  api.get('/history/:type/:id', async (req, res) => {
    if (!Object.hasOwn(resources, req.params.type)) throw new HttpError(404, 'No such record type');
    const [log, decisions] = await Promise.all([
      rows('SELECT id, at, actor_type, actor_name, action, detail FROM audit_log WHERE subject_type = ? AND subject_id = ? ORDER BY id DESC LIMIT 200', [req.params.type, req.params.id]),
      rows('SELECT * FROM approvals WHERE subject_type = ? AND subject_id = ? ORDER BY id DESC', [req.params.type, Number(req.params.id) || 0])
    ]);
    res.json({ log: log.map(parse), decisions });
  });
  api.get('/agents/:id/activity', async (req, res) => res.json((await rows("SELECT id, at, actor_type, actor_name, action, subject_type, subject_id, detail FROM audit_log WHERE actor_type = 'agent' AND actor_id = ? ORDER BY id DESC LIMIT 100", [req.params.id])).map(parse)));
  api.get('/audit', owner, async (req, res) => {
    const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER;
    res.json((await rows('SELECT * FROM audit_log WHERE id < ? ORDER BY id DESC LIMIT 100', [before])).map(parse));
  });

  api.get('/users', owner, async (req, res) => res.json(await auth.listUsers()));
  api.post('/users', owner, async (req, res) => res.status(201).json(await auth.createUser(req.body, req.actor)));
  api.patch('/users/:id', owner, async (req, res) => { await auth.updateUser(req.params.id, req.body, req.actor); res.json({ ok: true }); });
  api.post('/users/:id/link', owner, async (req, res) => {
    if (!(await one('SELECT id FROM users WHERE id = ? AND is_active = 1', [Number(req.params.id) || 0]))) throw new HttpError(404, 'This user does not exist or is turned off');
    const link = await auth.issueLink(req.params.id);
    await audit(req.actor, 'issued password link', 'users', req.params.id);
    res.json({ link });
  });

  api.get('/agents/:id/keys', owner, async (req, res) => res.json(await rows('SELECT id, prefix, created_by, created_at, last_used_at, revoked_at FROM agent_keys WHERE agent_id = ? ORDER BY id DESC', [req.params.id])));
  api.post('/agents/:id/keys', owner, async (req, res) => {
    const a = await store.get('agents', req.params.id);
    if (a.archived_at) throw new HttpError(409, 'This agent is archived');
    const key = `wrts_${auth.token(32)}`;
    await pool.query('INSERT INTO agent_keys (agent_id, key_hash, prefix, created_by) VALUES (?,?,?,?)', [a.id, auth.sha(key), key.slice(0, 11), req.actor.name]);
    await audit(req.actor, 'issued agent key', 'agents', a.id, { title: a.name, prefix: key.slice(0, 11) });
    res.status(201).json({ key });
  });
  api.delete('/agent-keys/:id', owner, async (req, res) => {
    await pool.query('UPDATE agent_keys SET revoked_at = UTC_TIMESTAMP() WHERE id = ? AND revoked_at IS NULL', [req.params.id]);
    await audit(req.actor, 'revoked agent key', 'agent_keys', req.params.id);
    res.json({ ok: true });
  });

  const guard = (req, res, next) => (store.def(req.params.name).owner ? owner : edit)(req, res, next);
  api.get('/r/:name', async (req, res) => res.json(await store.list(req.params.name, req.query)));
  api.get('/r/:name/:id', async (req, res) => res.json(await store.get(req.params.name, req.params.id)));
  api.post('/r/:name', guard, async (req, res) => res.status(201).json(await store.create(req.params.name, req.body, req.actor)));
  api.patch('/r/:name/:id', guard, async (req, res) => res.json(await store.update(req.params.name, req.params.id, req.body, req.actor)));
  api.post('/r/:name/:id/:act', guard, async (req, res) => {
    if (!['archive', 'restore'].includes(req.params.act)) throw new HttpError(404, 'Not found');
    res.json(await store.archive(req.params.name, req.params.id, req.params.act === 'restore', req.actor));
  });
  api.use(() => { throw new HttpError(404, 'Not found'); });
  app.use('/api', api);

  const dist = fileURLToPath(new URL('../dist/', import.meta.url));
  app.use('/assets', express.static(`${dist}assets`, { immutable: true, maxAge: '1y', fallthrough: false }));
  app.use(express.static(dist, { maxAge: 0 }));

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.status || err.statusCode || 500;
    if (status >= 500 && !(err instanceof HttpError)) console.error(req.method, req.path, err);
    const known = err instanceof HttpError;
    res.status(status).json({ error: known ? err.message : status === 413 ? 'That is too large to save' : status < 500 ? 'The request could not be read' : 'Something went wrong on the server. Your change was not saved.', ...(err.fields && { fields: err.fields }) });
  });
  return app;
}
const parse = (r) => ({ ...r, detail: r.detail ? JSON.parse(r.detail) : null });
