import { rows, one, tx, audit, HttpError } from './db.js';
import { resources } from './resources.js';
import { lists, score } from './lists.js';

const isDate = (v) => /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;

function clean(f, v) {
  if (v === '' || v === undefined) v = null;
  if (typeof v === 'string') v = v.trim() || null;
  if (v === null) {
    if (f.req) throw 'is required';
    return f.def ?? null;
  }
  switch (f.t) {
    case 'text': case 'long':
      if (typeof v !== 'string') throw 'must be text';
      if (v.length > f.max) throw `must be ${f.max} characters or fewer`;
      return v;
    case 'url': {
      let u;
      try { u = new URL(v); } catch { throw 'must be a full link starting with https://'; }
      if (!['http:', 'https:'].includes(u.protocol)) throw 'must be a full link starting with https://';
      if (v.length > f.max) throw 'is too long';
      return v;
    }
    case 'enum':
      if (!lists[f.list].some((o) => o.value === String(v))) throw `must be one of: ${lists[f.list].map((o) => o.value).join(', ')}`;
      return String(v);
    case 'date':
      if (typeof v !== 'string' || !isDate(v)) throw 'must be a date like 2026-12-31';
      return v;
    case 'int': {
      const n = Number(v);
      if (!Number.isInteger(n) || n < f.min || n > f.max) throw `must be a whole number from ${f.min} to ${f.max}`;
      return n;
    }
    case 'money': {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || n > 1e11) throw 'must be an amount of 0 or more';
      return Math.round(n * 100) / 100;
    }
    case 'ref': {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1) throw 'must be a record ID';
      return n;
    }
  }
}

export function def(name) {
  if (!Object.hasOwn(resources, name)) throw new HttpError(404, 'No such record type');
  return resources[name];
}

async function validate(name, body, { partial, conn }) {
  const { fields } = def(name);
  const out = {};
  const errors = {};
  for (const [k, v] of Object.entries(body)) {
    if (k === 'version') continue;
    if (!Object.hasOwn(fields, k)) errors[k] = 'is not a field on this record';
    else if (fields[k].sys) errors[k] = 'cannot be changed directly';
    void v;
  }
  for (const [k, f] of Object.entries(fields)) {
    if (f.sys || errors[k] || (partial && !Object.hasOwn(body, k))) continue;
    try {
      out[k] = clean(f, body[k]);
      if (f.t === 'ref' && out[k] && !(await one(`SELECT id FROM ${f.to} WHERE id = ? AND archived_at IS NULL`, [out[k]], conn))) throw 'does not exist';
    } catch (e) {
      if (typeof e !== 'string') throw e;
      errors[k] = e;
    }
  }
  fail(fields, errors);
  return out;
}
function fail(fields, errors) {
  const keys = Object.keys(errors);
  if (keys.length) throw new HttpError(422, keys.map((k) => `${fields[k]?.label ?? k} ${errors[k]}`).join('. '), errors);
}

export const present = (name, r) => (r && name === 'opportunities' ? { ...r, ...score(r) } : r);

export async function list(name, q = {}) {
  const d = def(name);
  const where = [q.archived === '1' ? 'archived_at IS NOT NULL' : 'archived_at IS NULL'];
  const params = [];
  for (const [k, f] of Object.entries(d.fields)) {
    if (typeof q[k] === 'string' && q[k] !== '' && ['enum', 'ref'].includes(f.t)) { where.push(`${k} = ?`); params.push(q[k]); }
  }
  if (typeof q.q === 'string' && q.q.trim()) {
    const cols = Object.entries(d.fields).filter(([, f]) => ['text', 'long'].includes(f.t) && !f.sys).map(([k]) => k);
    where.push(`(${cols.map((c) => `${c} LIKE ?`).join(' OR ')})`);
    const like = `%${q.q.trim().slice(0, 100).replace(/[\\%_]/g, '\\$&')}%`;
    params.push(...cols.map(() => like));
  }
  const data = await rows(`SELECT * FROM ${name} WHERE ${where.join(' AND ')} ORDER BY ${d.order || 'id DESC'} LIMIT 1000`, params);
  return data.map((r) => present(name, r));
}

export async function get(name, id, conn, lock) {
  def(name);
  const r = await one(`SELECT * FROM ${name} WHERE id = ?${lock ? ' FOR UPDATE' : ''}`, [Number(id) || 0], conn);
  if (!r) throw new HttpError(404, 'This record does not exist');
  return present(name, r);
}

// Rules that hold for people and agents alike.
const crmOwned = ['title', 'organization', 'stage', 'value_low', 'value_high', 'deadline', 'next_action', 'next_action_due'];
function rules(name, actor, before, change) {
  const { fields } = def(name);
  const after = { ...before, ...change };
  const errors = {};
  const changed = (k) => Object.hasOwn(change, k) && String(change[k] ?? '') !== String(before?.[k] ?? '');

  if (changed('evidence_status') || (!before && change.evidence_status)) {
    const v = after.evidence_status;
    if (actor.type === 'agent' && !['proposed', 'verification_required'].includes(v)) errors.evidence_status = 'can only be set to verified or owner-confirmed by a person';
    else if (v === 'owner_confirmed' && actor.role !== 'owner') errors.evidence_status = 'can only be owner-confirmed by the owner';
  }
  if (after.evidence_status === 'verified' && ('source_url' in fields || 'url' in fields) && !(after.source_url || after.url)) errors.evidence_status = 'needs a source link before it can be verified';

  if (name === 'opportunities') {
    if (before?.hubspot_deal_id || before?.hubspot_state) {
      for (const k of crmOwned) if (changed(k)) errors[k] = 'is managed in HubSpot now';
    } else if (changed('stage') || (!before && change.stage !== 'new')) {
      if (after.stage === 'pursue') errors.stage = 'moves to Approved to pursue only through an owner decision';
      if (after.stage === 'handed_off') errors.stage = 'moves to In HubSpot only by creating the HubSpot deal';
      if (after.stage === 'qualified' && !score(after).qualifies) errors.stage = 'needs a commercial score of 17 or more, with nothing below 2, to be Qualified';
      if (actor.type === 'agent' && after.stage === 'declined') errors.stage = 'can only be declined by a person';
    }
    if (after.value_low != null && after.value_high != null && Number(after.value_low) > Number(after.value_high)) errors.value_high = 'must be at least the low estimate';
    if ((after.value_low != null || after.value_high != null) && !after.value_basis) errors.value_basis = 'is required when you give an estimate';
  }
  if (name === 'campaigns') {
    if ([after.leads, after.registrations, after.paid].some((v) => v != null) && !(after.metrics_source && after.metrics_as_of)) errors.metrics_source = 'and the as-of date are required when you enter numbers';
    if (after.starts_on && after.ends_on && after.ends_on < after.starts_on) errors.ends_on = 'must be on or after the start date';
  }
  if (name === 'tasks') {
    if (actor.type === 'agent' && changed('status') && !['in_progress', 'blocked', 'delivered'].includes(after.status)) errors.status = 'can only be accepted, returned or cancelled by a person';
    if (after.status === 'delivered' && !(after.deliverable || after.deliverable_url)) errors.deliverable = 'or a deliverable link is required to mark this delivered';
  }
  if (name === 'findings' && changed('status') && after.status === 'promoted') errors.status = 'changes when you add the finding to the pipeline';
  fail(fields, errors);
}

export async function create(name, body, actor, conn, extra = {}) {
  if (!conn) return tx((c) => create(name, body, actor, c, extra));
  const data = await validate(name, body, { partial: false, conn });
  rules(name, actor, null, data);
  if (name === 'tasks' && data.status === 'delivered') extra = { ...extra, delivered_at: now() };
  const row = { ...data, ...extra, created_by: `${actor.type}:${actor.name}`.slice(0, 80) };
  let res;
  try {
    [res] = await conn.query(`INSERT INTO ${name} SET ?`, [row]);
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') throw new HttpError(409, `A ${def(name).label} with this name already exists`);
    throw e;
  }
  await audit(actor, 'created', name, res.insertId, { title: data[def(name).title] }, conn);
  return get(name, res.insertId, conn);
}
const now = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

export async function update(name, id, body, actor, conn) {
  if (!conn) return tx((c) => update(name, id, body, actor, c));
  if (def(name).immutable) throw new HttpError(409, 'Versions are permanent. Add a new version instead.');
  const before = await get(name, id, conn, true);
  if (before.archived_at) throw new HttpError(409, 'Restore this record before editing it');
  if (Number(body.version) !== before.version) throw new HttpError(409, 'Someone else changed this record. Reload to see the latest version, then make your change again.');
  const data = await validate(name, body, { partial: true, conn });
  rules(name, actor, before, data);
  const diff = {};
  for (const [k, v] of Object.entries(data)) if (String(v ?? '') !== String(before[k] ?? '')) diff[k] = { from: before[k], to: v };
  if (!Object.keys(diff).length) return before;
  const set = Object.fromEntries(Object.keys(diff).map((k) => [k, data[k]]));
  if (name === 'tasks' && diff.status) set.delivered_at = data.status === 'delivered' ? now() : before.delivered_at;
  // Approval covers exact content: changing it voids the approval and any open request.
  if (name === 'drafts' && before.status !== 'draft' && ['title', 'body', 'campaign_id', 'segment_id', 'kind'].some((k) => diff[k])) {
    set.status = 'draft';
    await conn.query("UPDATE approvals SET status = 'withdrawn', decision_note = 'The content changed after this was requested' WHERE subject_type = 'drafts' AND subject_id = ? AND status = 'pending'", [id]);
  }
  await conn.query(`UPDATE ${name} SET ?, version = version + 1 WHERE id = ?`, [set, id]);
  await audit(actor, 'updated', name, id, { title: before[def(name).title], changes: diff }, conn);
  return get(name, id, conn);
}

export async function archive(name, id, restore, actor) {
  return tx(async (conn) => {
    const r = await get(name, id, conn, true);
    if (Boolean(r.archived_at) !== restore) return r;
    await conn.query(`UPDATE ${name} SET archived_at = ${restore ? 'NULL' : 'UTC_TIMESTAMP()'}, version = version + 1 WHERE id = ?`, [id]);
    if (!restore) await conn.query("UPDATE approvals SET status = 'withdrawn', decision_note = 'The record was archived' WHERE subject_type = ? AND subject_id = ? AND status = 'pending'", [name, id]);
    await audit(actor, restore ? 'restored' : 'archived', name, id, { title: r[def(name).title] }, conn);
    return get(name, id, conn);
  });
}
