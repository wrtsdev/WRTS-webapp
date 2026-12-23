import { useState } from 'react';
import { useApp, useLoad, Load, Log, Head, Table, Tag, Drawer, Empty, api, day, dueText, daysTo, range, usd, plural, when, useLabel } from './lib.jsx';

const linkFor = (d) => ({ opportunities: `pipeline/${d.id}`, tasks: 'workforce/tasks', operations: 'operations', campaigns: 'marketing', approvals: 'decisions' }[d.type]);

// The next 60 days drawn as a course: position is the date, stacked where dates collide.
function Course({ items }) {
  const upcoming = items.filter((d) => daysTo(d.due) >= 0);
  const overdue = items.filter((d) => daysTo(d.due) < 0);
  const lanes = [];
  const placed = upcoming.map((d) => { const x = daysTo(d.due); let l = lanes.findIndex((end) => end <= x); if (l < 0) l = lanes.length; lanes[l] = x + 3; return { ...d, x, l: Math.min(l, 4) }; });
  const rows = Math.min(lanes.length, 5) || 1;
  const mark = (n) => { const t = new Date(); t.setDate(t.getDate() + n); return t.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
  return <section className="course" aria-labelledby="course-h">
    <div className="between"><h2 id="course-h">The next 60 days</h2>{overdue.length > 0 && <p className="overdue">{plural(overdue.length, 'item')} overdue</p>}</div>
    <svg viewBox={`0 0 1000 ${44 + rows * 20}`} aria-hidden="true" className="track">
      <line x1="10" x2="990" y1={14 + rows * 20} y2={14 + rows * 20} className="road" />
      {[0, 15, 30, 45, 60].map((n) => <g key={n}><line x1={10 + n * 16.33} x2={10 + n * 16.33} y1={8 + rows * 20} y2={20 + rows * 20} className="tick" /><text x={10 + n * 16.33} y={38 + rows * 20} textAnchor={n === 0 ? 'start' : n === 60 ? 'end' : 'middle'}>{n === 0 ? 'Today' : mark(n)}</text></g>)}
      {placed.map((d) => <circle key={`${d.type}${d.id}${d.what}`} cx={10 + d.x * 16.33} cy={rows * 20 - 2 - d.l * 20} r="7" className={d.what === 'Deadline' || d.what === 'Decision' ? 'pin main' : 'pin'}><title>{`${d.title}, ${day(d.due)}`}</title></circle>)}
    </svg>
    {items.length ? <ol className="due">{items.slice(0, 8).map((d) => <li key={`${d.type}${d.id}${d.what}`} className={daysTo(d.due) < 0 ? 'late' : Number(d.soon) ? 'soon' : ''}><span className="dueWhen">{day(d.due)}<small>{dueText(d.due)}</small></span><a href={`#/${linkFor(d)}`}>{d.title}</a><span className="quiet">{d.what}</span></li>)}</ol>
      : <p className="quiet">No dates in the next 60 days. Deadlines from the pipeline, agent tasks, campaigns and operations appear here.</p>}
    {items.length > 8 && <p className="quiet">And {items.length - 8} more in the next 60 days.</p>}
  </section>;
}

export function DecisionList({ items, reload }) {
  const { me, toast } = useApp();
  const [open, setOpen] = useState(null); const [note, setNote] = useState(''); const [err, setErr] = useState('');
  async function decide(decision) {
    setErr('');
    try { await api('POST', `/approvals/${open.id}/decide`, { decision, note, subject_version: open.current_subject_version }); toast(decision === 'approved' ? 'Approved' : 'Declined'); setOpen(null); reload(); } catch (e) { setErr(e.message); }
  }
  return <>
    <ul className="decisions">{items.map((a) => <li key={a.id}><div><button className="rowlink" onClick={() => { setOpen(a); setNote(''); setErr(''); }}>{a.title}</button><p className="quiet">Requested by {a.requested_by}{a.due_on && <>. Decide by {day(a.due_on)}</>}{a.decided_by && <>. {a.status === 'approved' ? 'Approved' : 'Declined'} by {a.decided_by} {when(a.decided_at)}</>}</p></div><Tag list="approvalKind" v={a.kind} />{a.status !== 'pending' && <Tag list="approvalStatus" v={a.status} />}{a.status === 'pending' && me.role === 'owner' && <button className="btn small" onClick={() => { setOpen(a); setNote(''); setErr(''); }}>Review</button>}</li>)}</ul>
    {open && <Drawer title={open.title} onClose={() => setOpen(null)}>
      <dl className="facts">{[['Requested by', open.requested_by], ['Decide by', day(open.due_on)], ['Detail', open.detail], ['Recommendation', open.recommendation], ['If nothing is decided', open.consequence], ['Decision note', open.decision_note]].filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="pre">{v}</dd></div>)}</dl>
      {open.subject_type === 'opportunities' && <p><a href={`#/pipeline/${open.subject_id}`}>Open the opportunity</a></p>}
      {open.draft_body && <><h3>Content to approve</h3><div className="pre paper">{open.draft_body}</div></>}
      {open.status === 'pending' && me.role === 'owner' && <div className="form"><div className="field full"><label htmlFor="dn">Reason</label><small>Required to decline. Kept in the decision history.</small><textarea id="dn" rows="3" value={note} onChange={(e) => setNote(e.target.value)} /></div>{err && <p className="notice bad" role="alert">{err}</p>}
        <div className="formEnd"><button className="btn" onClick={() => decide('approved')}>Approve</button><button className="btn alt" onClick={() => decide('declined')}>Decline</button></div></div>}
      {open.status === 'pending' && me.role !== 'owner' && <p className="quiet">Only the owner can decide this.</p>}
    </Drawer>}
  </>;
}

export function Decisions() {
  const s = useLoad('/approvals'); const { canEdit, toast } = useApp(); const [add, setAdd] = useState(false);
  return <><Head title="Decisions" note="Everything waiting on the owner, and what was decided.">{canEdit && <button className="btn" onClick={() => setAdd(true)}>Request a decision</button>}</Head>
    <Load s={s}>{(d) => { const p = d.filter((a) => a.status === 'pending'); const r = d.filter((a) => a.status !== 'pending'); return <>
      <h2>Waiting</h2>{p.length ? <DecisionList items={p} reload={s.reload} /> : <Empty>Nothing is waiting on a decision.</Empty>}
      <h2 className="gap">Decided</h2>{r.length ? <DecisionList items={r} reload={s.reload} /> : <p className="quiet">No decisions recorded yet.</p>}</>; }}</Load>
    {add && <Drawer title="Request a decision" onClose={() => setAdd(false)}><RequestForm onDone={() => { setAdd(false); toast('Sent for decision'); s.reload(); }} /></Drawer>}</>;
}
export function RequestForm({ kind, subject, onDone }) {
  const { meta } = useApp(); const [v, setV] = useState({ kind: kind || 'commitment' }); const [err, setErr] = useState('');
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  return <form className="form" onSubmit={async (e) => { e.preventDefault(); try { await api('POST', '/approvals', { ...v, subject_id: subject }); onDone(); } catch (x) { setErr(x.message); } }}><fieldset>
    {!kind && <><div className="field full"><label htmlFor="rt">What needs deciding</label><input id="rt" required value={v.title || ''} onChange={set('title')} /></div><div className="field"><label htmlFor="rk">Kind</label><select id="rk" value={v.kind} onChange={set('kind')}>{meta.lists.approvalKind.filter((k) => !['pursue', 'content'].includes(k.value)).map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</select></div></>}
    <div className="field"><label htmlFor="rd">Decide by</label><input id="rd" type="date" value={v.due_on || ''} onChange={set('due_on')} /></div>
    {[['detail', 'What the owner needs to know'], ['recommendation', 'Recommendation'], ['consequence', 'What happens if nothing is decided']].map(([k, l]) => <div className="field full" key={k}><label htmlFor={`r${k}`}>{l}</label><textarea id={`r${k}`} rows="3" value={v[k] || ''} onChange={set(k)} /></div>)}
  </fieldset>{err && <p className="notice bad" role="alert">{err}</p>}<div className="formEnd"><button className="btn">Send for decision</button></div></form>;
}

const Bars = ({ rows, value, text }) => { const max = Math.max(1, ...rows.map((r) => Number(r[value]) || 0)); return <ul className="bars">{rows.map((r) => <li key={r.key}><span>{r.name}</span><svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><rect width={(100 * (Number(r[value]) || 0)) / max} height="10" /></svg><b>{text(r)}</b></li>)}</ul>; };

export function Overview() {
  const s = useLoad('/overview'); const ap = useLoad('/approvals?status=pending'); const l = useLabel(); const { meta } = useApp();
  return <Load s={s}>{(d) => {
    const open = d.hubspot.deals.reduce((a, x) => ({ n: a.n + Number(x.n), amt: a.amt + Number(x.amount || 0), none: a.none + Number(x.no_amount) }), { n: 0, amt: 0, none: 0 });
    const stages = meta.lists.stage.filter((x) => !['declined', 'handed_off'].includes(x.value)).map((x) => ({ key: x.value, name: x.label, n: d.stages.find((y) => y.stage === x.value)?.n || 0 }));
    const perf = (rows) => <Table rows={rows} cols={[{ h: 'Name', v: (r) => r.label }, { h: 'Opportunities', num: 1, v: (r) => r.opportunities }, { h: 'Estimated value', num: 1, v: (r) => range(r.low, r.high) || 'None yet' }, { h: 'Active campaigns', num: 1, v: (r) => r.campaigns }, { h: 'Open work', num: 1, v: (r) => <>{r.work}{r.at_risk > 0 && <span className="tag bad">{r.at_risk} at risk</span>}</> }]} />;
    return <>
      <Head title="Overview" note={new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })} />
      <section aria-labelledby="dec"><div className="between"><h2 id="dec">Waiting on a decision</h2><a href="#/decisions">All decisions</a></div>
        <Load s={ap}>{(a) => a.length ? <DecisionList items={a.slice(0, 5)} reload={() => { ap.reload(); s.reload(); }} /> : <p className="quiet">Nothing is waiting.</p>}</Load></section>
      <Course items={d.deadlines} />
      <div className="two">
        <section><h2>Deals in HubSpot</h2>{!d.hubspot.connected ? <Empty action={<a href="#/settings">Open integrations</a>}>HubSpot is not connected, so there is no revenue figure to show.</Empty> : !d.hubspot.synced_at ? <p className="quiet">Waiting for the first update from HubSpot.</p> : <>
          <p className="figure">{usd(open.amt)}<span>{plural(open.n, 'open deal')}{open.none > 0 && `, ${open.none} without an amount`}</span></p>
          <Bars rows={d.hubspot.deals.map((x) => ({ ...x, key: x.pipeline_label + x.stage_label, name: x.stage_label }))} value="amount" text={(r) => `${usd(r.amount || 0)} (${r.n})`} /><p className="quiet">Updated {when(d.hubspot.synced_at)}</p></>}</section>
        <section><h2>Before HubSpot</h2><p className="figure">{Number(d.estimate.valued) ? range(d.estimate.low, d.estimate.high) : 'No estimates yet'}<span>{plural(d.estimate.n, 'active opportunity', 'active opportunities')}, {Number(d.estimate.valued)} with an estimate</span></p>
          <Bars rows={stages} value="n" text={(r) => r.n} /><p className="quiet">Preliminary estimates. Not added to the HubSpot figure.</p></section>
      </div>
      <section><h2>Business pillars</h2>{perf(d.pillars)}</section>
      <section><h2>Business layers</h2>{perf(d.layers)}</section>
      <section><div className="between"><h2>AI workforce</h2><a href="#/workforce">Open workforce</a></div><AgentTable rows={d.agents} /></section>
      <div className="two"><section><h2>Integrations</h2><Health items={d.integrations} /></section><section><h2>Recent activity</h2><Log items={d.activity} link /></section></div>
    </>; }}</Load>;
}
export const AgentTable = ({ rows, onRow }) => <Table onRow={onRow} rows={rows} cols={[{ h: 'Agent', v: (r) => r.name }, { h: 'Status', v: (r) => <Tag list="agentStatus" v={r.status} /> }, { h: 'Open tasks', num: 1, v: (r) => <>{r.open_tasks}{Number(r.overdue) > 0 && <span className="tag bad">{r.overdue} overdue</span>}</> }, { h: 'To review', num: 1, v: (r) => r.to_review }, { h: 'Accepted', num: 1, v: (r) => r.accepted }, { h: 'Findings', num: 1, v: (r) => r.findings }, { h: 'Reached pipeline', num: 1, v: (r) => r.promoted }, { h: 'Last reported in', v: (r) => when(r.last_activity) || 'Never' }]} />;
export const Health = ({ items }) => <ul className="health">{items.map((i) => <li key={i.id} className={i.state}><b>{i.name}</b><span>{i.summary}</span><p className="quiet">{i.detail}{i.at && ` Last contact ${when(i.at)}.`}</p></li>)}</ul>;
