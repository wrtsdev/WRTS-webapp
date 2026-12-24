import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { one, pool, HttpError } from './db.js';
import { sha } from './auth.js';
import { list, get, create, update } from './store.js';
import { requestApproval } from './workflows.js';
import { resources } from './resources.js';
import { lists } from './lists.js';
import { config } from './config.js';

// Narrow API for AI agents. Agents can report, propose and draft (permission levels 0-2). Nothing here decides, publishes, sends or writes to HubSpot.
export const agentApi = Router();

agentApi.get('/openapi.json', (req, res) => res.json(openapi()));
agentApi.use(rateLimit({ windowMs: 60e3, limit: 60, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Wait a minute.' } }));
agentApi.use(async (req, res, next) => {
  const m = /^Bearer (wrts_[\w-]{40,})$/.exec(req.get('authorization') || '');
  const a = m && await one(`SELECT k.id AS key_id, a.id, a.name, a.permission_level, a.status FROM agent_keys k JOIN agents a ON a.id = k.agent_id
    WHERE k.key_hash = ? AND k.revoked_at IS NULL AND a.archived_at IS NULL`, [sha(m[1])]);
  if (!a) throw new HttpError(401, 'Unknown or revoked agent key');
  if (a.status !== 'active') throw new HttpError(403, `${a.name} is ${a.status}. The owner must set it to Active.`);
  await pool.query('UPDATE agent_keys SET last_used_at = UTC_TIMESTAMP() WHERE id = ?', [a.key_id]);
  req.agent = a;
  req.actor = { type: 'agent', id: a.id, name: a.name, role: 'agent', ip: req.ip };
  next();
});
const level = (n) => (req, res, next) => {
  if (req.agent.permission_level < n) throw new HttpError(403, `This needs permission level ${n}. ${req.agent.name} has level ${req.agent.permission_level}.`);
  next();
};
const own = (req) => ({ ...req.body, agent_id: req.agent.id });

agentApi.get('/me', (req, res) => res.json({ id: req.agent.id, name: req.agent.name, permission_level: req.agent.permission_level }));
agentApi.get('/tasks', async (req, res) => res.json((await list('tasks', { agent_id: String(req.agent.id) })).filter((t) => !['accepted', 'cancelled'].includes(t.status))));
agentApi.patch('/tasks/:id', level(1), async (req, res) => {
  const t = await get('tasks', req.params.id);
  if (t.agent_id !== req.agent.id) throw new HttpError(404, 'This record does not exist');
  if (['accepted', 'cancelled'].includes(t.status)) throw new HttpError(409, 'This task is closed');
  const { status, deliverable, deliverable_url } = req.body;
  const body = Object.fromEntries(Object.entries({ status, deliverable, deliverable_url }).filter(([, v]) => v !== undefined));
  res.json(await update('tasks', t.id, { ...body, version: t.version }, req.actor));
});
agentApi.get('/opportunities', async (req, res) => res.json(await list('opportunities', { stage: req.query.stage, q: req.query.q })));
agentApi.post('/opportunities', level(1), async (req, res) => res.status(201).json(await create('opportunities', own(req), req.actor)));
agentApi.post('/findings', level(1), async (req, res) => res.status(201).json(await create('findings', { ...own(req), status: 'new' }, req.actor)));
agentApi.post('/coverage', level(1), async (req, res) => res.status(201).json(await create('coverage', own(req), req.actor)));
agentApi.post('/drafts', level(2), async (req, res) => res.status(201).json(await create('drafts', own(req), req.actor)));
agentApi.post('/decision-requests', level(1), async (req, res) => res.status(201).json(await requestApproval(req.body, req.actor)));

function openapi() {
  const schema = (name, omit = []) => {
    const f = Object.entries(resources[name].fields).filter(([k, v]) => !v.sys && k !== 'agent_id' && !omit.includes(k));
    return {
      type: 'object', required: f.filter(([, v]) => v.req).map(([k]) => k),
      properties: Object.fromEntries(f.map(([k, v]) => {
        let values = v.list && lists[v.list].map((o) => o.value);
        if (k === 'evidence_status') values = ['proposed', 'verification_required'];
        if (k === 'stage') values = ['new', 'researching', 'qualified'];
        return [k, {
          type: ['int', 'ref'].includes(v.t) ? 'integer' : v.t === 'money' ? 'number' : 'string',
          description: v.hint ? `${v.label}: ${v.hint}` : v.label,
          ...(values && { enum: values }), ...(v.t === 'date' && { format: 'date' }), ...(v.score && { minimum: 1, maximum: 5 })
        }];
      }))
    };
  };
  const body = (s) => ({ required: true, content: { 'application/json': { schema: s } } });
  const ok = (c, d) => ({ [c]: { description: d }, 422: { description: 'A field is missing or invalid; the message says which' } });
  const op = (operationId, summary, extra) => ({ operationId, summary, ...extra });
  return {
    openapi: '3.1.0',
    info: { title: 'WRTS Command Center agent API', version: '1.0.0', description: 'Report findings, log research coverage, propose opportunities, draft content and return task results. Never invent contacts, budgets, deadlines or sources.' },
    servers: [{ url: `${config.origin}/api/agent` }],
    components: { schemas: {}, securitySchemes: { key: { type: 'http', scheme: 'bearer' } } }, security: [{ key: [] }],
    paths: {
      '/tasks': { get: op('listMyTasks', 'List tasks assigned to this agent', { responses: ok(200, 'Tasks') }) },
      '/tasks/{id}': { patch: op('updateMyTask', 'Start, block or deliver a task', { parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], requestBody: body({ type: 'object', properties: { status: { type: 'string', enum: ['in_progress', 'blocked', 'delivered'] }, deliverable: { type: 'string' }, deliverable_url: { type: 'string' } } }), responses: ok(200, 'Updated task') }) },
      '/opportunities': {
        get: op('searchOpportunities', 'Search the pipeline before proposing, to avoid duplicates', { parameters: [{ name: 'q', in: 'query', schema: { type: 'string' } }], responses: ok(200, 'Opportunities') }),
        post: op('proposeOpportunity', 'Add a preliminary opportunity with evidence and scores', { requestBody: body(schema('opportunities')), responses: ok(201, 'Created') })
      },
      '/findings': { post: op('reportFinding', 'Record a research finding with its source', { requestBody: body(schema('findings', ['status'])), responses: ok(201, 'Created') }) },
      '/coverage': { post: op('logCoverage', 'Log which jurisdiction and category were researched, even when nothing was found', { requestBody: body(schema('coverage')), responses: ok(201, 'Created') }) },
      '/drafts': { post: op('submitDraft', 'Submit content or outreach as a draft', { requestBody: body(schema('drafts')), responses: ok(201, 'Created') }) },
      '/decision-requests': { post: op('requestDecision', 'Ask the owner to decide something', { requestBody: body({ type: 'object', required: ['kind'], properties: { kind: { type: 'string', enum: lists.approvalKind.map((k) => k.value) }, subject_id: { type: 'integer', description: 'Opportunity ID for pursue, draft ID for content' }, title: { type: 'string' }, detail: { type: 'string' }, recommendation: { type: 'string' }, consequence: { type: 'string', description: 'What happens if nothing is decided' }, due_on: { type: 'string', format: 'date' } } }), responses: ok(201, 'Created') }) }
    }
  };
}
