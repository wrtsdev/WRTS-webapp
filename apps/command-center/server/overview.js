import { rows, one } from './db.js';
import { lists } from './lists.js';
import { config, businessDate } from './config.js';
import * as hubspot from './hubspot.js';

const live = "archived_at IS NULL AND stage NOT IN ('declined')";

export async function integrations() {
  const h = await one("SELECT * FROM integrations WHERE id = 'hubspot'");
  const agents = await rows(`SELECT a.platform, COUNT(DISTINCT a.id) AS keyed, MAX(k.last_used_at) AS last_used FROM agents a JOIN agent_keys k ON k.agent_id = a.id AND k.revoked_at IS NULL WHERE a.archived_at IS NULL GROUP BY a.platform`);
  const by = Object.fromEntries(agents.map((a) => [a.platform, a]));
  const docs = await one("SELECT COUNT(DISTINCT v.knowledge_id) AS n FROM knowledge_versions v JOIN knowledge k ON k.id = v.knowledge_id WHERE v.archived_at IS NULL AND k.archived_at IS NULL AND v.url LIKE 'https://%.google.com/%'");
  const g = by.chatgpt;
  const m = await one("SELECT COUNT(*) AS n FROM agents WHERE platform = 'marblism' AND archived_at IS NULL");
  return [
    !hubspot.connected() ? { id: 'hubspot', name: 'HubSpot', state: 'off', summary: 'Not connected', detail: 'Add an access token in your hosting settings to show live deals.' }
      : h?.last_error ? { id: 'hubspot', name: 'HubSpot', state: 'error', summary: h.last_error, detail: 'The figures shown are from the last successful update.', at: h.last_success_at }
        : { id: 'hubspot', name: 'HubSpot', state: h ? 'ok' : 'wait', summary: h ? 'Connected' : 'Waiting for first update', detail: hubspot.canHandOff() ? 'Reading deals. Approved opportunities can be handed off.' : 'Reading deals. Hand-off needs the pipeline and intake stage IDs.', at: h?.last_success_at },
    { id: 'chatgpt', name: 'ChatGPT agents', state: g?.last_used ? 'ok' : g ? 'wait' : 'off', summary: g?.last_used ? 'Agents have reported in' : g ? 'Key issued, not used yet' : 'Not connected', detail: 'Each agent connects with its own key through a custom GPT action.', at: g?.last_used },
    { id: 'marblism', name: 'Marblism', state: 'manual', summary: 'Manual hand-off', detail: `Marblism has no public API that we could confirm, so tasks are copied out and results recorded here. ${m.n ? `${m.n} Marblism agent${m.n > 1 ? 's' : ''} listed.` : 'No Marblism agents listed yet.'}` },
    { id: 'drive', name: 'Google Drive', state: 'manual', summary: docs.n ? `${docs.n} document${docs.n > 1 ? 's' : ''} linked` : 'No documents linked', detail: 'Documents stay in Drive under its own permissions. The Knowledge Center stores links and versions.' }
  ];
}

export async function agentPerformance() {
  const today = businessDate();
  return rows(`SELECT a.id, a.name, a.title, a.platform, a.status,
    (SELECT COUNT(*) FROM tasks t WHERE t.agent_id = a.id AND t.archived_at IS NULL AND t.status IN ('assigned','in_progress','blocked','returned')) AS open_tasks,
    (SELECT COUNT(*) FROM tasks t WHERE t.agent_id = a.id AND t.archived_at IS NULL AND t.status IN ('assigned','in_progress','blocked','returned') AND t.due_on < '${today}') AS overdue,
    (SELECT COUNT(*) FROM tasks t WHERE t.agent_id = a.id AND t.archived_at IS NULL AND t.status = 'delivered') AS to_review,
    (SELECT COUNT(*) FROM tasks t WHERE t.agent_id = a.id AND t.archived_at IS NULL AND t.status = 'accepted') AS accepted,
    (SELECT COUNT(*) FROM findings f WHERE f.agent_id = a.id AND f.archived_at IS NULL) AS findings,
    (SELECT COUNT(*) FROM findings f WHERE f.agent_id = a.id AND f.archived_at IS NULL AND f.status = 'promoted') AS promoted,
    (SELECT MAX(at) FROM audit_log l WHERE l.actor_type = 'agent' AND l.actor_id = a.id) AS last_activity
    FROM agents a WHERE a.archived_at IS NULL ORDER BY a.id`);
}

export async function overview() {
  const today = businessDate();
  await hubspot.refreshIfStale();
  const grouped = async (col) => {
    const [o, c, w] = await Promise.all([
      rows(`SELECT ${col} AS k, COUNT(*) AS n, SUM(value_low) AS low, SUM(COALESCE(value_high, value_low)) AS high FROM opportunities WHERE ${live} AND stage <> 'handed_off' GROUP BY ${col}`),
      rows(`SELECT ${col} AS k, COUNT(*) AS n FROM campaigns WHERE archived_at IS NULL AND status = 'active' GROUP BY ${col}`),
      rows(`SELECT ${col} AS k, SUM(status <> 'done') AS n, SUM(status IN ('blocked','at_risk')) AS risk FROM operations WHERE archived_at IS NULL GROUP BY ${col}`)
    ]);
    const f = (a, k) => a.find((x) => x.k === k);
    const list = lists[col].map((l) => ({ ...l }));
    if (o.some((x) => x.k == null) || w.some((x) => x.k == null)) list.push({ value: null, label: 'Not assigned' });
    return list.map((l) => ({ ...l, opportunities: f(o, l.value)?.n || 0, low: f(o, l.value)?.low ?? null, high: f(o, l.value)?.high ?? null, campaigns: f(c, l.value)?.n || 0, work: Number(f(w, l.value)?.n || 0), at_risk: Number(f(w, l.value)?.risk || 0) }));
  };
  const [stages, estimate, deals, hsMeta, deadlines, decisions, agents, pillars, layers, health, activity] = await Promise.all([
    rows(`SELECT stage, COUNT(*) AS n FROM opportunities WHERE ${live} GROUP BY stage`),
    one(`SELECT SUM(value_low) AS low, SUM(COALESCE(value_high, value_low)) AS high, SUM(value_low IS NOT NULL OR value_high IS NOT NULL) AS valued, COUNT(*) AS n FROM opportunities WHERE ${live} AND stage <> 'handed_off'`),
    rows('SELECT pipeline_label, stage_label, MIN(stage_order) AS ord, COUNT(*) AS n, SUM(amount) AS amount, SUM(amount IS NULL) AS no_amount FROM hubspot_deals WHERE is_closed = 0 GROUP BY pipeline_label, stage_label ORDER BY pipeline_label, ord'),
    one("SELECT last_success_at FROM integrations WHERE id = 'hubspot'"),
    rows(`SELECT * FROM (
      SELECT 'opportunities' AS type, id, CONCAT(organization, ': ', title) AS title, deadline AS due, 'Deadline' AS what, deadline <= '${today}' + INTERVAL reminder_days DAY AS soon FROM opportunities WHERE ${live} AND deadline IS NOT NULL
      UNION ALL SELECT 'opportunities', id, COALESCE(next_action, title), next_action_due, 'Next action', next_action_due <= '${today}' + INTERVAL 3 DAY FROM opportunities WHERE ${live} AND next_action_due IS NOT NULL
      UNION ALL SELECT 'tasks', id, title, due_on, 'Agent task', due_on <= '${today}' + INTERVAL 3 DAY FROM tasks WHERE archived_at IS NULL AND due_on IS NOT NULL AND status NOT IN ('accepted','cancelled')
      UNION ALL SELECT 'operations', id, title, due_on, 'Operations', due_on <= '${today}' + INTERVAL 7 DAY FROM operations WHERE archived_at IS NULL AND due_on IS NOT NULL AND status <> 'done'
      UNION ALL SELECT 'campaigns', id, name, starts_on, 'Campaign starts', starts_on <= '${today}' + INTERVAL 7 DAY FROM campaigns WHERE archived_at IS NULL AND status = 'planning' AND starts_on IS NOT NULL
      UNION ALL SELECT 'approvals', id, title, due_on, 'Decision', 1 FROM approvals WHERE status = 'pending' AND due_on IS NOT NULL
      ) x WHERE due <= '${today}' + INTERVAL 60 DAY ORDER BY due LIMIT 60`),
    one("SELECT COUNT(*) AS n FROM approvals WHERE status = 'pending'"),
    agentPerformance(), grouped('pillar'), grouped('layer'), integrations(),
    rows("SELECT id, at, actor_type, actor_name, action, subject_type, subject_id, detail FROM audit_log WHERE action NOT IN ('signed in','failed sign-in','signed out') ORDER BY id DESC LIMIT 12")
  ]);
  return {
    today, stages, estimate,
    hubspot: { connected: hubspot.connected(), synced_at: hsMeta?.last_success_at || null, deals },
    deadlines, pending_decisions: decisions.n, agents, pillars, layers, integrations: health, activity: activity.map((a) => ({ ...a, detail: a.detail && JSON.parse(a.detail) })), portal: config.hubspot.portalId
  };
}
