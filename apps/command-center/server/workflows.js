import { tx, one, rows, audit, HttpError } from './db.js';
import { get, create } from './store.js';
import { lists } from './lists.js';

const str = (v, max, name, req) => {
  if (v == null || v === '') { if (req) throw new HttpError(422, `${name} is required`); return null; }
  if (typeof v !== 'string' || v.length > max) throw new HttpError(422, `${name} must be text of ${max} characters or fewer`);
  return v.trim();
};

export async function requestApproval(b, actor) {
  if (!lists.approvalKind.some((k) => k.value === b.kind)) throw new HttpError(422, 'Choose what kind of decision this is');
  const due = str(b.due_on, 10, 'Decide by');
  if (due && !/^\d{4}-\d\d-\d\d$/.test(due)) throw new HttpError(422, 'Decide by must be a date like 2026-12-31');
  return tx(async (conn) => {
    let title = str(b.title, 300, 'Title');
    let type = null; let subject = null;
    if (b.kind === 'pursue') {
      type = 'opportunities';
      subject = await get(type, b.subject_id, conn, true);
      if (subject.archived_at) throw new HttpError(409, 'This opportunity is archived');
      if (subject.stage !== 'qualified') throw new HttpError(409, 'Only a Qualified opportunity can be sent for a decision');
      title ||= `Pursue ${subject.title}`;
    } else if (b.kind === 'content') {
      type = 'drafts';
      subject = await get(type, b.subject_id, conn, true);
      if (subject.archived_at) throw new HttpError(409, 'This draft is archived');
      if (subject.status !== 'draft') throw new HttpError(409, 'Only a draft can be sent for approval');
      title ||= `Use ${subject.title}`;
      await conn.query("UPDATE drafts SET status = 'in_review' WHERE id = ?", [subject.id]);
    }
    if (!title) throw new HttpError(422, 'Title is required');
    if (subject && (await one("SELECT id FROM approvals WHERE subject_type = ? AND subject_id = ? AND status = 'pending'", [type, subject.id], conn))) throw new HttpError(409, 'A decision is already pending on this');
    const [res] = await conn.query('INSERT INTO approvals SET ?', [{
      kind: b.kind, title, detail: str(b.detail, 10000, 'Detail'), recommendation: str(b.recommendation, 5000, 'Recommendation'),
      consequence: str(b.consequence, 5000, 'Consequence'), due_on: due, subject_type: type, subject_id: subject?.id ?? null,
      subject_version: subject?.version ?? null, requested_by: actor.name
    }]);
    await audit(actor, 'requested a decision on', type || 'approvals', subject?.id ?? res.insertId, { title }, conn);
    return one('SELECT * FROM approvals WHERE id = ?', [res.insertId], conn);
  });
}

export async function decide(id, b, actor) {
  if (!['approved', 'declined'].includes(b.decision)) throw new HttpError(422, 'Choose approve or decline');
  const note = str(b.note, 5000, 'Reason', b.decision === 'declined');
  return tx(async (conn) => {
    const a = await one('SELECT * FROM approvals WHERE id = ? FOR UPDATE', [Number(id) || 0], conn);
    if (!a) throw new HttpError(404, 'This decision request does not exist');
    if (a.status !== 'pending') throw new HttpError(409, 'This has already been decided or withdrawn');
    const ok = b.decision === 'approved';
    if (a.subject_type) {
      const s = await get(a.subject_type, a.subject_id, conn, true);
      if (a.kind === 'pursue') {
        if (s.stage !== 'qualified') throw new HttpError(409, 'The opportunity is no longer Qualified, so this request is out of date');
        if (s.version !== Number(b.subject_version)) throw new HttpError(409, 'The opportunity changed since you opened this. Review it again before deciding.');
        await conn.query('UPDATE opportunities SET stage = ?, version = version + 1 WHERE id = ?', [ok ? 'pursue' : 'declined', s.id]);
      }
      if (a.kind === 'content') {
        if (s.status !== 'in_review') throw new HttpError(409, 'The draft is no longer waiting for approval');
        await conn.query('UPDATE drafts SET status = ?, version = version + 1 WHERE id = ?', [ok ? 'approved' : 'rejected', s.id]);
      }
    }
    await conn.query('UPDATE approvals SET status = ?, decided_by = ?, decided_at = UTC_TIMESTAMP(), decision_note = ? WHERE id = ?', [b.decision, actor.name, note, a.id]);
    await audit(actor, b.decision, a.subject_type || 'approvals', a.subject_id ?? a.id, { title: a.title, reason: note }, conn);
    return one('SELECT * FROM approvals WHERE id = ?', [a.id], conn);
  });
}

export const approvals = (status) => rows(
  `SELECT a.*, COALESCE(o.version, d.version) AS current_subject_version, d.body AS draft_body FROM approvals a
   LEFT JOIN opportunities o ON a.subject_type = 'opportunities' AND o.id = a.subject_id
   LEFT JOIN drafts d ON a.subject_type = 'drafts' AND d.id = a.subject_id
   ${status ? 'WHERE a.status = ?' : ''} ORDER BY a.status = 'pending' DESC, a.due_on IS NULL, a.due_on, a.id DESC LIMIT 500`, status ? [status] : []);

const typeFor = { grant: 'grant', sponsorship: 'sponsorship', procurement: 'procurement' };
export async function promoteFinding(id, actor) {
  return tx(async (conn) => {
    const f = await get('findings', id, conn, true);
    if (f.opportunity_id) throw new HttpError(409, 'This finding is already in the pipeline');
    const opp = await create('opportunities', {
      title: f.title.slice(0, 200), organization: f.organization || 'To be confirmed', type: typeFor[f.category] || 'partnership',
      jurisdiction: f.jurisdiction, source_url: f.source_url, deadline: f.deadline, why_fits: f.summary, agent_id: f.agent_id
    }, actor, conn);
    if (f.source_url) await create('sources', { opportunity_id: opp.id, title: f.title, url: f.source_url, checked_on: f.found_on }, actor, conn);
    await conn.query("UPDATE findings SET status = 'promoted', opportunity_id = ?, version = version + 1 WHERE id = ?", [opp.id, f.id]);
    await audit(actor, 'added to pipeline', 'findings', f.id, { title: f.title, opportunity: opp.id }, conn);
    return opp;
  });
}
