// Fills an EMPTY local database with invented records for screenshots and training. Never run on real data.
import { config } from '../server/config.js';
import { pool, one } from '../server/db.js';
import { migrate } from '../server/migrate.js';
import { create, update } from '../server/store.js';
import { requestApproval } from '../server/workflows.js';
import { hashPassword } from '../server/auth.js';

if (config.production || !/_demo$/.test(config.db.database || '')) throw new Error('Demo data only loads into a non-production database whose name ends in _demo');
await migrate();
if (await one('SELECT id FROM users LIMIT 1')) throw new Error('This database already has users');
const me = { type: 'user', id: 1, name: 'Demo Owner', role: 'owner' };
const scout = { type: 'agent', id: 2, name: 'SCOUT', role: 'agent' };
await pool.query("INSERT INTO users (email, name, role, password_hash) VALUES ('demo@example.com','Demo Owner','owner',?)", [await hashPassword('demo password only')]);
const d = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const s = (a, b) => Object.fromEntries([...['c_fit', 'c_value', 'c_access', 'c_timing', 'c_expansion'].map((k, i) => [k, a[i]]), ...(b ? ['q_need', 'q_reach', 'q_participation', 'q_partnership', 'q_learning'].map((k, i) => [k, b[i]]) : [])]);
for (const id of [2, 3, 4]) await update('agents', id, { status: 'active', version: 1 }, me);
const o = [];
for (const x of [
  { title: 'Employee movement series', organization: 'Sample City Parks', type: 'procurement', layer: 'studio', pillar: 'wellness', stage: 'qualified', jurisdiction: 'MD', deadline: d(11), value_low: 18000, value_high: 30000, value_basis: 'Demo estimate', next_action: 'Confirm insurance limits with the buyer', next_action_due: d(2), agent_id: 3, why_fits: 'Demo record. The buyer wants recurring community movement, not a single race.', offer: 'Four-session series with community partners.', source_url: 'https://example.com/rfp', ...s([5, 4, 3, 4, 4], [4, 4, 5, 3, 3]) },
  { title: 'Financial fitness challenge', organization: 'Example Credit Union', type: 'sponsorship', layer: 'owned', pillar: 'wealth', stage: 'researching', jurisdiction: 'DC', deadline: d(26), value_low: 10000, value_high: 25000, value_basis: 'Demo estimate', agent_id: 2, ...s([4, 4, 2, 3, 4]) },
  { title: 'Youth reading and running grant', organization: 'Placeholder Foundation', type: 'grant', layer: 'cause', pillar: 'wisdom', stage: 'new', jurisdiction: 'VA', deadline: d(41), agent_id: 2 },
  { title: 'Workforce wellness pilot', organization: 'Sample Health System', type: 'corporate_wellness', layer: 'commq', pillar: 'work', stage: 'new', jurisdiction: 'PA' }
]) o.push(await create('opportunities', x, me));
await create('requirements', { opportunity_id: o[0].id, label: 'General liability certificate', kind: 'insurance', status: 'in_progress' }, me);
await create('sources', { opportunity_id: o[0].id, title: 'Solicitation (demo)', url: 'https://example.com/rfp', evidence_status: 'verified', checked_on: d(-1) }, me);
await requestApproval({ kind: 'pursue', subject_id: o[0].id, due_on: d(4), detail: 'Demo request.', recommendation: 'Pursue', consequence: 'The submission window closes.' }, { type: 'agent', id: 3, name: 'CLOSER' });
await requestApproval({ kind: 'spend', title: 'Approve medal sample order', due_on: d(9) }, me);
await create('findings', { title: 'City opens community wellness RFP', category: 'procurement', summary: 'Demo finding.', organization: 'Sample City', jurisdiction: 'MD', source_url: 'https://example.com/a', found_on: d(-2), deadline: d(30), agent_id: 2 }, scout);
await create('findings', { title: 'Regional sponsor renews community fund', category: 'sponsorship', summary: 'Demo finding.', jurisdiction: 'DC', found_on: d(-6), agent_id: 2 }, scout);
for (const [j, n] of [['MD', 1], ['DC', 3], ['VA', 9], ['PA', 20], ['NY', 44], ['NJ', 50], ['DE', 70], ['GA', 120], ['PR', 28]]) await create('coverage', { jurisdiction: j, category: 'procurement', researched_on: d(-n), sources_checked: 'Demo portal', findings_count: 1, agent_id: 2 }, scout);
const c = await create('campaigns', { name: 'Demo winter challenge', kind: 'event', status: 'active', layer: 'owned', pillar: 'wellness', starts_on: d(-6), ends_on: d(9), leads: 120, registrations: 31, paid: 24, metrics_source: 'Demo numbers', metrics_as_of: d(-1) }, me);
const dr = await create('drafts', { title: 'Challenge reminder', kind: 'email', campaign_id: c.id, body: 'Demo draft.', scheduled_on: d(3), agent_id: 4 }, me);
await requestApproval({ kind: 'content', subject_id: dr.id }, { type: 'agent', id: 4, name: 'REACH' });
await create('tasks', { title: 'Find county wellness RFPs', agent_id: 2, status: 'in_progress', due_on: d(5), priority: 'high' }, me);
await create('tasks', { title: 'Discovery brief for Sample City Parks', agent_id: 3, status: 'delivered', deliverable: 'Demo brief.', due_on: d(-1), opportunity_id: o[0].id }, me);
await create('operations', { title: 'Confirm partner site for spring series', layer: 'owned', pillar: 'wellness', status: 'at_risk', due_on: d(16), owner: 'Demo Owner' }, me);
console.log('Demo data loaded. Sign in as demo@example.com with: demo password only');
await pool.end();
