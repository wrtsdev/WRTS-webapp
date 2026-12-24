// Runs against a real MySQL/MariaDB database named *_test, which it empties, and a mock HubSpot server.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

process.env.DB_NAME ??= 'cc_test'; process.env.DB_USER ??= 'cc'; process.env.DB_PASSWORD ??= 'cc';
assert.match(process.env.DB_NAME, /_test$/, 'Refusing to run against a database not named *_test');
const SETUP = process.env.SETUP_TOKEN = 'test-setup-token-0123456789';
const hs = { posts: [], mode: 'ok', portalId: 247477120, deals: [] };
const mock = http.createServer((req, res) => {
  let raw = ''; req.on('data', (c) => (raw += c)); req.on('end', () => {
    const send = (s, b) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
    if (req.headers.authorization !== 'Bearer hs-test') return send(401, {});
    if (req.url.startsWith('/account-info')) return send(200, { portalId: hs.portalId });
    if (req.url.startsWith('/crm/v3/pipelines')) return send(200, { results: [{ id: 'p1', label: 'Sales', stages: [{ id: 's1', label: 'Intake', displayOrder: 0, metadata: { isClosed: 'false', probability: '0.2' } }, { id: 's9', label: 'Won', displayOrder: 9, metadata: { isClosed: 'true', probability: '1.0' } }] }] });
    if (req.url.startsWith('/crm/v3/objects/companies/search')) return send(200, { results: [{ id: '77', properties: { name: 'City of Test' } }] });
    if (req.method === 'POST') {
      hs.posts.push(JSON.parse(raw));
      if (hs.mode === '500') return send(500, {});
      if (hs.mode === '400') return send(400, {});
      const d = { id: String(9000 + hs.posts.length), properties: { ...hs.posts.at(-1).properties, amount: null } };
      hs.deals.push(d); return send(201, d);
    }
    if (req.url.startsWith('/crm/v3/objects/deals?')) { // two pages
      const second = req.url.includes('after=');
      return send(200, second ? { results: hs.deals.slice(1) } : { results: hs.deals.slice(0, 1), paging: hs.deals.length > 1 ? { next: { after: '1' } } : undefined });
    }
    send(404, {});
  });
});
let srv, base, pool, owner, operator, viewer;
const client = () => {
  let cookie = '';
  return async (method, path, body, headers = {}) => {
    const r = await fetch(base + path, { method, headers: { 'x-wrts-request': '1', 'content-type': 'application/json', cookie, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
    return { status: r.status, body: await r.json().catch(() => null), headers: r.headers };
  };
};
const good = { c_fit: 4, c_value: 4, c_access: 3, c_timing: 3, c_expansion: 3 };
const opp = (o = {}) => ({ title: 'Wellness series', organization: 'City of Test', type: 'procurement', ...o });
async function toPursue(o = {}) {
  const x = (await owner('POST', '/api/r/opportunities', opp({ stage: 'qualified', ...good, ...o }))).body;
  const a = (await operator('POST', '/api/approvals', { kind: 'pursue', subject_id: x.id })).body;
  const d = await owner('POST', `/api/approvals/${a.id}/decide`, { decision: 'approved', subject_version: x.version });
  assert.equal(d.status, 200, JSON.stringify(d.body));
  return x.id;
}

before(async () => {
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  Object.assign(process.env, { HUBSPOT_BASE_URL: `http://127.0.0.1:${mock.address().port}`, HUBSPOT_ACCESS_TOKEN: 'hs-test', HUBSPOT_PIPELINE_ID: 'p1', HUBSPOT_INTAKE_STAGE_ID: 's1' });
  ({ pool } = await import('../server/db.js'));
  await pool.query('SET FOREIGN_KEY_CHECKS=0');
  const c = await pool.getConnection();
  await c.query('SET FOREIGN_KEY_CHECKS=0');
  for (const t of (await c.query('SHOW TABLES'))[0]) await c.query(`DROP TABLE \`${Object.values(t)[0]}\``);
  await c.query('SET FOREIGN_KEY_CHECKS=1'); c.release();
  const { migrate } = await import('../server/migrate.js');
  await migrate(); await migrate();
  const { createApp } = await import('../server/app.js');
  srv = createApp().listen(0, '127.0.0.1'); await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  owner = client(); operator = client(); viewer = client();
});
after(async () => { srv.close(); mock.close(); await pool.end(); });

test('setup works once, with the right code, and concurrently creates one owner', async () => {
  assert.equal((await owner('GET', '/api/setup')).body.needed, true);
  const b = { email: 'Owner@wrts.test', name: 'Owner', password: 'correct horse battery' };
  assert.equal((await owner('POST', '/api/setup', { ...b, setup_token: 'nope' })).status, 403);
  assert.equal((await owner('POST', '/api/setup', { ...b, password: 'short', setup_token: SETUP })).status, 422);
  const rs = await Promise.all([owner('POST', '/api/setup', { ...b, setup_token: SETUP }), client()('POST', '/api/setup', { ...b, email: 'x@y.zz', setup_token: SETUP })]);
  assert.deepEqual(rs.map((r) => r.status).sort(), [201, 409]);
  if (rs[0].status !== 201) await pool.query("UPDATE users SET email='owner@wrts.test', name='Owner'");
  assert.equal((await owner('POST', '/api/login', { email: 'owner@wrts.test', password: b.password })).status, 200);
});

test('invites, roles and access removal', async () => {
  for (const [who, role] of [[operator, 'operator'], [viewer, 'viewer']]) {
    const u = await owner('POST', '/api/users', { email: `${role}@wrts.test`, name: role, role });
    const t = u.body.link.split('/').at(-1);
    assert.equal((await who('POST', '/api/set-password', { token: t, password: `a good ${role} phrase` })).status, 200);
    assert.equal((await client()('POST', '/api/set-password', { token: t, password: 'another phrase here' })).status, 410);
  }
  assert.equal((await viewer('POST', '/api/r/opportunities', opp())).status, 403);
  assert.equal((await operator('GET', '/api/users')).status, 403);
  assert.equal((await operator('GET', '/api/audit')).status, 403);
  assert.equal((await operator('PATCH', '/api/r/agents/1', { status: 'active', version: 1 })).status, 403);
  assert.equal((await owner('PATCH', '/api/users/1', { role: 'viewer' })).status, 409);
});

test('requests without a session, header or matching origin are refused', async () => {
  assert.equal((await client()('GET', '/api/overview')).status, 401);
  assert.equal((await owner('POST', '/api/r/opportunities', opp(), { 'x-wrts-request': '' })).status, 403);
  assert.equal((await owner('POST', '/api/r/opportunities', opp(), { origin: 'https://evil.example' })).status, 403);
  const h = (await owner('GET', '/api/me')).headers;
  assert.match(h.get('content-security-policy'), /default-src 'self'/);
  assert.equal(h.get('cache-control'), 'no-store');
});

test('repeated failed sign-ins lock the account', async () => {
  const c = client();
  for (let i = 0; i < 8; i++) assert.equal((await c('POST', '/api/login', { email: 'viewer@wrts.test', password: 'wrong' })).status, 401);
  assert.equal((await c('POST', '/api/login', { email: 'viewer@wrts.test', password: 'a good viewer phrase' })).status, 401);
});

test('validation, unknown fields, and concurrent edits', async () => {
  const bad = await owner('POST', '/api/r/opportunities', opp({ deadline: '2026-02-30', source_url: 'javascript:alert(1)', nope: 1, c_fit: 9 }));
  assert.equal(bad.status, 422);
  assert.deepEqual(Object.keys(bad.body.fields).sort(), ['c_fit', 'deadline', 'nope', 'source_url']);
  assert.equal((await owner('POST', '/api/r/opportunities', opp({ value_low: 10 }))).body.fields.value_basis !== undefined, true);
  assert.equal((await owner('GET', '/api/r/users')).status, 404);
  assert.equal((await owner('GET', '/api/r/constructor')).status, 404);
  const x = (await owner('POST', '/api/r/opportunities', opp())).body;
  assert.equal((await owner('PATCH', `/api/r/opportunities/${x.id}`, { geography: 'A', version: 1 })).status, 200);
  assert.equal((await operator('PATCH', `/api/r/opportunities/${x.id}`, { geography: 'B', version: 1 })).status, 409);
});

test('every record type can be created', async () => {
  const { resources } = await import('../server/resources.js'); const { lists } = await import('../server/lists.js');
  const o = (await owner('POST', '/api/r/opportunities', opp())).body.id;
  const refs = { opportunities: o, agents: 1, knowledge: 1 };
  for (const [name, r] of Object.entries(resources)) {
    const body = {};
    for (const [k, f] of Object.entries(r.fields)) {
      if (f.sys || (name === 'opportunities' && k === 'stage')) continue;
      if (f.t === 'ref') { if (refs[f.to]) body[k] = refs[f.to]; } else if (f.t === 'enum') body[k] = f.def ?? lists[f.list][0].value;
      else body[k] = { text: `t ${name}`, long: 'long', date: '2027-01-15', int: f.min || 1, money: 5, url: 'https://example.com/a' }[f.t];
    }
    const res = await owner('POST', `/api/r/${name}`, body);
    assert.equal(res.status, 201, `${name}: ${JSON.stringify(res.body)}`);
    refs[name] ??= res.body.id;
    assert.equal((await owner('GET', `/api/r/${name}?q=t`)).status, 200);
  }
});

test('qualification follows the SCOUT threshold and owner approval cannot be skipped', async () => {
  const x = (await owner('POST', '/api/r/opportunities', opp({ c_fit: 5, c_value: 5, c_access: 5, c_timing: 5, c_expansion: 1 }))).body;
  assert.equal(x.commercial_total, 21); assert.equal(x.qualifies, false);
  assert.equal((await owner('PATCH', `/api/r/opportunities/${x.id}`, { stage: 'qualified', version: 1 })).status, 422);
  assert.equal((await owner('PATCH', `/api/r/opportunities/${x.id}`, { stage: 'pursue', version: 1 })).status, 422);
  const q = (await owner('PATCH', `/api/r/opportunities/${x.id}`, { stage: 'qualified', c_expansion: 2, version: 1 })).body;
  assert.equal(q.stage, 'qualified');
  const a = (await operator('POST', '/api/approvals', { kind: 'pursue', subject_id: x.id })).body;
  assert.equal((await operator('POST', '/api/approvals', { kind: 'pursue', subject_id: x.id })).status, 409);
  assert.equal((await operator('POST', `/api/approvals/${a.id}/decide`, { decision: 'approved', subject_version: 2 })).status, 403);
  await owner('PATCH', `/api/r/opportunities/${x.id}`, { geography: 'moved', version: 2 });
  assert.equal((await owner('POST', `/api/approvals/${a.id}/decide`, { decision: 'approved', subject_version: 2 })).status, 409);
  assert.equal((await owner('POST', `/api/approvals/${a.id}/decide`, { decision: 'declined', subject_version: 3 })).status, 422);
  assert.equal((await owner('POST', `/api/approvals/${a.id}/decide`, { decision: 'approved', subject_version: 3 })).status, 200);
  assert.equal((await owner('GET', `/api/r/opportunities/${x.id}`)).body.stage, 'pursue');
  const h = (await owner('GET', `/api/history/opportunities/${x.id}`)).body;
  assert.equal(h.decisions[0].status, 'approved'); assert.ok(h.log.some((l) => l.action === 'approved'));
});

test('changing content voids its approval', async () => {
  const d = (await operator('POST', '/api/r/drafts', { title: 'Post', kind: 'social', body: 'Hello' })).body;
  const a = (await operator('POST', '/api/approvals', { kind: 'content', subject_id: d.id })).body;
  await operator('PATCH', `/api/r/drafts/${d.id}`, { body: 'Different', version: d.version });
  assert.equal((await owner('POST', `/api/approvals/${a.id}/decide`, { decision: 'approved' })).status, 409);
  await operator('POST', '/api/approvals', { kind: 'content', subject_id: d.id });
  const p = (await owner('GET', '/api/approvals?status=pending')).body.find((x) => x.subject_type === 'drafts');
  assert.equal(p.draft_body, 'Different');
  assert.equal((await owner('POST', `/api/approvals/${p.id}/decide`, { decision: 'approved' })).status, 200);
  const cur = (await owner('GET', `/api/r/drafts/${d.id}`)).body; assert.equal(cur.status, 'approved');
  assert.equal((await operator('PATCH', `/api/r/drafts/${d.id}`, { body: 'Edited later', version: cur.version })).body.status, 'draft');
});

test('HubSpot: hand-off creates exactly one deal, then HubSpot owns it', async () => {
  const early = (await owner('POST', '/api/r/opportunities', opp())).body;
  assert.equal((await owner('POST', `/api/opportunities/${early.id}/handoff`, {})).status, 409);
  const id = await toPursue({ deadline: '2027-03-01' });
  assert.equal((await owner('GET', `/api/opportunities/${id}/companies`)).body[0].id, '77');
  const n = hs.posts.length;
  const rs = await Promise.all([owner('POST', `/api/opportunities/${id}/handoff`, { company_id: '77' }), owner('POST', `/api/opportunities/${id}/handoff`, { company_id: '77' })]);
  assert.deepEqual(rs.map((r) => r.status).sort(), [200, 409]);
  assert.equal(hs.posts.length, n + 1);
  assert.equal(hs.posts.at(-1).associations[0].to.id, '77'); assert.equal(hs.posts.at(-1).properties.amount, undefined);
  const o = (await owner('GET', `/api/r/opportunities/${id}`)).body; assert.equal(o.stage, 'handed_off');
  assert.equal((await owner('PATCH', `/api/r/opportunities/${id}`, { title: 'New name', version: o.version })).status, 422);
  assert.equal((await owner('PATCH', `/api/r/opportunities/${id}`, { eligibility: 'Note', version: o.version })).status, 200);
});

test('HubSpot: a rejected hand-off can be retried, an unconfirmed one is held', async () => {
  const id = await toPursue();
  hs.mode = '400'; assert.equal((await owner('POST', `/api/opportunities/${id}/handoff`, {})).status, 502);
  assert.equal((await owner('GET', `/api/r/opportunities/${id}`)).body.hubspot_state, null);
  hs.mode = '500'; assert.equal((await owner('POST', `/api/opportunities/${id}/handoff`, {})).status, 502);
  hs.mode = 'ok'; assert.equal((await owner('POST', `/api/opportunities/${id}/handoff`, {})).status, 409);
  assert.equal((await owner('POST', `/api/opportunities/${id}/handoff/resolve`, {})).status, 200);
  assert.equal((await owner('POST', `/api/opportunities/${id}/handoff`, {})).status, 200);
});

test('HubSpot: update reads every page, drops deleted deals and totals open ones only', async () => {
  const p = (dealstage, amount) => ({ dealname: 'D', pipeline: 'p1', dealstage, amount });
  hs.deals = [{ id: '1', properties: p('s1', '100.50') }, { id: '2', properties: p('s1', '200') }, { id: '3', properties: p('s9', '999') }];
  await new Promise((r) => setTimeout(r, 100));
  assert.equal((await owner('POST', '/api/hubspot/sync')).body.deals, 3);
  hs.deals.splice(1, 1);
  assert.equal((await owner('POST', '/api/hubspot/sync')).body.deals, 2);
  const o = (await owner('GET', '/api/overview')).body;
  assert.deepEqual(o.hubspot.deals.map((d) => [d.stage_label, d.n, Number(d.amount)]), [['Intake', 1, 100.5]]);
});

test('agents can report and draft, never decide, verify or reach beyond their own work', async () => {
  const key = (await owner('POST', '/api/agents/2/keys')).body.key;
  const agent = (m, p, b) => client()(m, `/api/agent${p}`, b, { authorization: `Bearer ${key}` });
  assert.equal((await agent('GET', '/me')).status, 403);
  await owner('PATCH', '/api/r/agents/2', { status: 'active', version: 1 });
  assert.equal((await agent('GET', '/me')).body.name, 'SCOUT');
  const f = await agent('POST', '/findings', { title: 'RFP', category: 'procurement', summary: 'S', source_url: 'https://example.com/rfp', agent_id: 1 });
  assert.equal(f.status, 201); assert.equal(f.body.agent_id, 2); assert.equal(f.body.evidence_status, 'verification_required');
  assert.equal((await agent('POST', '/findings', { title: 'x', category: 'grant', summary: 's', evidence_status: 'verified', source_url: 'https://a.co' })).status, 422);
  assert.equal((await agent('POST', '/opportunities', opp({ stage: 'pursue' }))).status, 422);
  assert.equal((await agent('GET', '/../overview')).status, 401);
  assert.equal((await agent('POST', '/coverage', { jurisdiction: 'GU', category: 'grant', researched_on: '2026-12-20', sources_checked: 'grants.gov' })).status, 201);
  const mine = (await owner('POST', '/api/r/tasks', { title: 'T', agent_id: 2 })).body; const other = (await owner('POST', '/api/r/tasks', { title: 'T', agent_id: 3 })).body;
  assert.equal((await agent('PATCH', `/tasks/${other.id}`, { status: 'in_progress' })).status, 404);
  assert.equal((await agent('PATCH', `/tasks/${mine.id}`, { status: 'accepted' })).status, 422);
  assert.equal((await agent('PATCH', `/tasks/${mine.id}`, { status: 'delivered' })).status, 422);
  assert.equal((await agent('PATCH', `/tasks/${mine.id}`, { status: 'delivered', deliverable: 'Done' })).status, 200);
  const promoted = await operator('POST', `/api/findings/${f.body.id}/promote`); assert.equal(promoted.status, 201);
  assert.equal((await operator('POST', `/api/findings/${f.body.id}/promote`)).status, 409);
  await owner('PATCH', '/api/r/agents/2', { permission_level: '0', version: 2 });
  assert.equal((await agent('POST', '/coverage', {})).status, 403);
  const k = (await owner('GET', '/api/agents/2/keys')).body[0]; await owner('DELETE', `/api/agent-keys/${k.id}`);
  assert.equal((await agent('GET', '/me')).status, 401);
  const spec = (await client()('GET', '/api/agent/openapi.json')).body; assert.ok(spec.paths['/findings'].post.operationId);
});

test('coverage lists 56 jurisdictions; versions are permanent; archive and restore work', async () => {
  const { lists } = await import('../server/lists.js'); assert.equal(lists.jurisdiction.length, 56);
  const v = (await owner('POST', '/api/r/knowledge_versions', { knowledge_id: 2, label: 'v1', url: 'https://docs.google.com/x' })).body;
  assert.equal((await owner('PATCH', `/api/r/knowledge_versions/${v.id}`, { label: 'v2', version: 1 })).status, 409);
  const x = (await owner('POST', '/api/r/operations', { title: 'W', layer: 'studio' })).body;
  assert.ok((await owner('POST', `/api/r/operations/${x.id}/archive`)).body.archived_at);
  assert.equal((await owner('GET', '/api/r/operations?q=W')).body.some((r) => r.id === x.id), false);
  assert.equal((await owner('POST', `/api/r/operations/${x.id}/restore`)).body.archived_at, null);
  assert.ok((await owner('GET', '/api/audit')).body.length > 20);
});

test('due today is not overdue, and yesterday is', async () => {
  const { businessDate } = await import('../server/config.js');
  const today = businessDate(); const y = new Date(Date.parse(today) - 864e5).toISOString().slice(0, 10);
  const overdue = async () => Number((await owner('GET', '/api/agent-performance')).body.find((a) => a.name === 'REACH').overdue);
  await owner('POST', '/api/r/tasks', { title: 'Now', agent_id: 4, due_on: today }); assert.equal(await overdue(), 0);
  await owner('POST', '/api/r/tasks', { title: 'Late', agent_id: 4, due_on: y }); assert.equal(await overdue(), 1);
  assert.equal((await owner('GET', '/api/overview')).status, 200);
});

test('the entry file starts when loaded with require(), as Hostinger does', async () => {
  const { spawn } = await import('node:child_process');
  const p = spawn(process.execPath, ['-e', "require('./server.js')"], { cwd: new URL('..', import.meta.url), env: { ...process.env, PORT: '3977' } });
  let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
  try {
    for (let i = 0; i < 50 && !out.includes('listening') && p.exitCode === null; i++) await new Promise((r) => setTimeout(r, 100));
    assert.match(out, /listening/, out);
    assert.equal((await (await fetch('http://127.0.0.1:3977/api/health')).json()).ok, true);
  } finally { p.kill(); }
});
