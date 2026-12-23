import { useState, useEffect } from 'react';
import { useApp, useLoad, Load, Log, Head, Table, Tag, Drawer, Empty, RecordForm, api, day, dueText, daysTo, range, go, useLabel, usd } from './lib.jsx';
import { DecisionList, RequestForm } from './overview.jsx';

const Due = ({ o }) => o.deadline ? <span className={daysTo(o.deadline) <= o.reminder_days && !['handed_off', 'declined'].includes(o.stage) ? 'hot' : ''}>{day(o.deadline)}<small> {dueText(o.deadline)}</small></span> : <span className="quiet">No deadline</span>;
const Total = ({ o }) => o.commercial_total == null ? <span className="quiet">Not scored</span> : <>{o.commercial_total}/25{o.qualifies && <span className="tag good">Qualifies</span>}</>;

export function Pipeline() {
  const { meta, canEdit, toast } = useApp(); const l = useLabel();
  const [view, setView] = useState(() => { try { return localStorage.getItem('view') || 'board'; } catch { return 'board'; } });
  const [f, setF] = useState({}); const [q, setQ] = useState(''); const [term, setTerm] = useState(''); const [add, setAdd] = useState(false); const [over, setOver] = useState(null);
  useEffect(() => { const t = setTimeout(() => setTerm(q), 250); return () => clearTimeout(t); }, [q]);
  const s = useLoad(`/r/opportunities?${new URLSearchParams({ ...f, q: term })}`);
  const show = (v) => { setView(v); try { localStorage.setItem('view', v); } catch { /* private window */ } };
  async function drop(e, stage) {
    e.preventDefault(); setOver(null);
    const o = s.data.find((x) => String(x.id) === e.dataTransfer.getData('text/plain'));
    if (!o || o.stage === stage) return;
    try { await api('PATCH', `/r/opportunities/${o.id}`, { stage, version: o.version }); toast(`Moved to ${l('stage', stage)}`); } catch (x) { toast(x.message, true); }
    s.reload();
  }
  return <><Head title="Growth pipeline" note="Opportunities before they become HubSpot deals.">{canEdit && <button className="btn" onClick={() => setAdd(true)}>Add opportunity</button>}</Head>
    <div className="bar"><input type="search" placeholder="Search" aria-label="Search opportunities" value={q} onChange={(e) => setQ(e.target.value)} />
      {[['type', 'oppType', 'Type'], ['layer', 'layer', 'Layer'], ['pillar', 'pillar', 'Pillar']].map(([k, li, n]) => <select key={k} aria-label={n} value={f[k] || ''} onChange={(e) => setF({ ...f, [k]: e.target.value })}><option value="">{n}: all</option>{meta.lists[li].map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>)}
      <div className="switch" role="group" aria-label="View"><button aria-pressed={view === 'board'} onClick={() => show('board')}>Board</button><button aria-pressed={view === 'table'} onClick={() => show('table')}>Table</button></div></div>
    <Load s={s}>{(d) => !d.length ? <Empty>{term || Object.values(f).some(Boolean) ? 'Nothing matches those filters.' : 'No opportunities yet. Add one here, or send a finding over from the Intelligence Center.'}</Empty> : view === 'board' ?
      <div className="board">{meta.lists.stage.map((st) => { const items = d.filter((o) => o.stage === st.value); return <section key={st.value} aria-label={st.label} className={over === st.value ? 'lane over' : 'lane'} onDragOver={(e) => { e.preventDefault(); setOver(st.value); }} onDragLeave={() => setOver(null)} onDrop={(e) => drop(e, st.value)}><h2>{st.label}<span>{items.length}</span></h2>
        {items.map((o) => <a key={o.id} href={`#/pipeline/${o.id}`} className="opp" draggable={canEdit && !o.hubspot_state} onDragStart={(e) => e.dataTransfer.setData('text/plain', String(o.id))}><small>{o.organization}</small><b>{o.title}</b><span>{range(o.value_low, o.value_high) || 'No estimate'}</span><span><Due o={o} /></span><span><Total o={o} /></span></a>)}</section>; })}</div>
      : <Table rows={d} onRow={(o) => go(`pipeline/${o.id}`)} name="opportunities" cols={[{ h: 'Opportunity', v: (o) => o.title }, { h: 'Organization', v: (o) => o.organization }, { h: 'Stage', v: (o) => <Tag list="stage" v={o.stage} /> }, { h: 'Type', v: (o) => l('oppType', o.type) }, { h: 'Deadline', v: (o) => <Due o={o} /> }, { h: 'Estimate', num: 1, v: (o) => range(o.value_low, o.value_high) || 'None' }, { h: 'Commercial', num: 1, v: (o) => <Total o={o} /> }, { h: 'CommQ', num: 1, v: (o) => o.commq_total == null ? 'Not scored' : `${o.commq_total}/25` }, { h: 'Next action', v: (o) => o.next_action || 'None set' }]} />}</Load>
    {add && <Drawer wide title="Add opportunity" onClose={() => setAdd(false)}><RecordForm res="opportunities" hide={['stage']} onDone={(o) => go(`pipeline/${o.id}`)} /></Drawer>}</>;
}

function Score({ kind, o }) {
  const { meta } = useApp(); const c = meta.scoring[kind]; const total = o[`${kind}_total`];
  return <div className="scorecard"><h3>{kind === 'commercial' ? 'Commercial' : 'CommQ'} <b>{total == null ? 'Not scored' : `${total} of 25`}</b></h3><ul>{c.dims.map(([k, n, h]) => <li key={k}><span title={h}>{n}</span><i className="pips" role="img" aria-label={o[k] ? `${o[k]} of 5` : 'Not scored'}>{[1, 2, 3, 4, 5].map((x) => <i key={x} className={x <= o[k] ? 'on' : ''} />)}</i></li>)}</ul><p className="quiet">{c.status}{c.threshold && `. Qualifies at ${c.threshold} with nothing below ${c.floor}`}.</p></div>;
}
function Children({ res, id, title, add, empty, cols }) {
  const s = useLoad(`/r/${res}?opportunity_id=${id}`); const [open, setOpen] = useState(null); const { canEdit } = useApp();
  return <section><div className="between"><h2>{title}</h2>{canEdit && <button className="link" onClick={() => setOpen({})}>{add}</button>}</div><Load s={s}>{(d) => d.length ? <Table cols={cols} rows={d} onRow={setOpen} /> : <p className="quiet">{empty}</p>}</Load>
    {open && <Drawer title={open.id ? title : add} onClose={() => setOpen(null)}><RecordForm res={res} record={open.id ? open : null} initial={{ opportunity_id: id }} hide={['opportunity_id']} onDone={() => { setOpen(null); s.reload(); }} /></Drawer>}</section>;
}

function HandOff({ o, done }) {
  const s = useLoad(`/opportunities/${o.id}/companies`); const [c, setC] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  return <><p>This creates one deal in HubSpot named <b>{o.organization}: {o.title}</b>. After that, HubSpot holds the name, stage, value and dates, and they are read-only here. The estimate goes in the description, not the deal amount.</p>
    <Load s={s}>{(d) => <div className="field full"><label htmlFor="co">Company in HubSpot</label><select id="co" value={c} onChange={(e) => setC(e.target.value)}><option value="">Do not link a company</option>{d.map((x) => <option key={x.id} value={x.id}>{[x.name, x.domain, x.place].filter(Boolean).join(', ')}</option>)}</select>{!d.length && <small>No company in HubSpot matches this name. You can link one in HubSpot later.</small>}</div>}</Load>
    {err && <p className="notice bad" role="alert">{err}</p>}<div className="formEnd"><button className="btn" disabled={busy} onClick={async () => { setBusy(true); try { await api('POST', `/opportunities/${o.id}/handoff`, { company_id: c || null }); done(); } catch (e) { setErr(e.message); setBusy(false); } }}>Create HubSpot deal</button></div></>;
}
function Hold({ o, reload }) {
  const [id, setId] = useState(''); const [err, setErr] = useState(''); const { me } = useApp();
  const act = async (b) => { try { await api('POST', `/opportunities/${o.id}/handoff/resolve`, b); reload(); } catch (e) { setErr(e.message); } };
  return <div className="notice bad"><p><b>HubSpot did not confirm this deal.</b> Look for it in HubSpot first, so there are no duplicates.</p>{me.role === 'owner' && <div className="bar"><input aria-label="HubSpot deal ID" placeholder="Deal ID from HubSpot" value={id} onChange={(e) => setId(e.target.value)} /><button className="btn small" disabled={!id} onClick={() => act({ deal_id: id })}>Link this deal</button><button className="plain" onClick={() => act({})}>It is not in HubSpot, allow another try</button></div>}{err && <p role="alert">{err}</p>}</div>;
}

export function Opportunity({ id }) {
  const s = useLoad(`/r/opportunities/${id}`); const h = useLoad(`/history/opportunities/${id}`); const { canEdit, me, meta, toast } = useApp(); const l = useLabel(); const [open, setOpen] = useState(null);
  const agents = useLoad('/r/agents'); const deal = useLoad(s.data?.hubspot_deal_id ? `/hubspot/deals/${s.data.hubspot_deal_id}` : null);
  const reload = () => { s.reload(); h.reload(); };
  const move = async (o, stage) => { try { await api('PATCH', `/r/opportunities/${o.id}`, { stage, version: o.version }); toast(`Moved to ${l('stage', stage)}`); } catch (e) { toast(e.message, true); } reload(); };
  return <Load s={s}>{(o) => { const pending = h.data?.decisions.find((d) => d.status === 'pending'); const crm = o.hubspot_deal_id; const locked = o.hubspot_state ? ['title', 'organization', 'stage', 'value_low', 'value_high', 'deadline', 'next_action', 'next_action_due'] : ['stage'];
    const facts = [['Type', l('oppType', o.type)], ['Business layer', l('layer', o.layer)], ['Pillar', l('pillar', o.pillar)], ['Deadline', o.deadline && <Due o={o} />], ['Estimated value', range(o.value_low, o.value_high)], ['Basis for estimate', o.value_basis], ['Jurisdiction', l('jurisdiction', o.jurisdiction)], ['Location', o.geography], ['Assigned agent', agents.data?.find((a) => a.id === o.agent_id)?.name], ['Decision maker', o.decision_maker], ['Confidence', l('confidence', o.confidence)], ['Evidence', <Tag key="e" list="evidence" v={o.evidence_status} />], ['Source', o.source_url && <a href={o.source_url} target="_blank" rel="noreferrer">{new URL(o.source_url).hostname}</a>]];
    return <><p className="crumb"><a href="#/pipeline">Growth pipeline</a></p>
      <Head title={o.title} note={o.organization}><Tag list="stage" v={o.stage} />{canEdit && !o.archived_at && <button className="btn alt" onClick={() => setOpen('edit')}>Edit</button>}</Head>
      {o.archived_at && <p className="notice">This opportunity is archived. {canEdit && <button className="link" onClick={async () => { await api('POST', `/r/opportunities/${o.id}/restore`); reload(); }}>Restore it</button>}</p>}
      {['unconfirmed', 'sending'].includes(o.hubspot_state) && !crm && <Hold o={o} reload={reload} />}
      {crm && <div className="notice"><b>Managed in HubSpot.</b> {deal.data ? <>Stage {deal.data.stage_label}{deal.data.amount != null && `, ${usd(deal.data.amount)}`}{deal.data.close_date && `, closes ${day(deal.data.close_date)}`}. </> : 'Details appear after the next HubSpot update. '}<a href={`https://app-na2.hubspot.com/contacts/${meta.portal}/record/0-3/${crm}`} target="_blank" rel="noreferrer">Open the deal</a></div>}
      <div className="next"><div><h2>Next action</h2><p>{o.next_action || 'No next action set.'}{o.next_action_due && <> <b>{dueText(o.next_action_due)}</b></>}</p></div>
        {canEdit && !o.hubspot_state && !o.archived_at && <div className="actions">
          {o.stage === 'new' && <button className="btn" onClick={() => move(o, 'researching')}>Start research</button>}
          {o.stage === 'researching' && <button className="btn" onClick={() => (o.qualifies ? move(o, 'qualified') : setOpen('score'))}>{o.qualifies ? 'Mark as qualified' : 'Score it'}</button>}
          {o.stage === 'qualified' && !pending && <button className="btn" onClick={() => setOpen('ask')}>Request owner decision</button>}
          {o.stage === 'pursue' && me.role === 'owner' && <button className="btn" disabled={!meta.handoff} onClick={() => setOpen('hand')}>Send to HubSpot</button>}
          {['new', 'researching', 'qualified'].includes(o.stage) && !pending && <button className="plain" onClick={() => move(o, 'declined')}>Decline</button>}
          {o.stage === 'declined' && <button className="btn alt" onClick={() => move(o, 'researching')}>Reopen</button>}</div>}</div>
      {o.stage === 'pursue' && !o.hubspot_state && !meta.handoff && <p className="quiet">Sending to HubSpot turns on once the access token, pipeline ID and intake stage ID are in your hosting settings.</p>}
      {pending && <section><h2>Waiting on a decision</h2><DecisionList items={[{ ...pending, current_subject_version: o.version }]} reload={reload} /></section>}
      <div className="two uneven"><div>
        {[['Why WRTS fits', o.why_fits], ['Recommended offer', o.offer], ['Eligibility', o.eligibility]].map(([t, v]) => <section key={t}><h2>{t}</h2><p className={v ? 'pre' : 'quiet'}>{v || 'Not written yet.'}</p></section>)}
        <Children res="requirements" id={o.id} title="Requirements" add="Add requirement" empty="No eligibility or certification requirements listed." cols={[{ h: 'Requirement', v: (r) => r.label }, { h: 'Kind', v: (r) => l('reqKind', r.kind) }, { h: 'Status', v: (r) => <Tag list="reqStatus" v={r.status} /> }]} />
        <Children res="sources" id={o.id} title="Source documents" add="Add source" empty="No source documents yet. Add the solicitation, addenda or page this came from." cols={[{ h: 'Source', v: (r) => r.title }, { h: 'Link', v: (r) => r.url && <a href={r.url} target="_blank" rel="noreferrer">{new URL(r.url).hostname}</a> }, { h: 'Evidence', v: (r) => <Tag list="evidence" v={r.evidence_status} /> }, { h: 'Checked', v: (r) => day(r.checked_on) }]} />
      </div><aside>
        <section><div className="between"><h2>Scores</h2>{canEdit && !o.archived_at && <button className="link" onClick={() => setOpen('score')}>Edit scores</button>}</div><Score kind="commercial" o={o} /><Score kind="commq" o={o} /></section>
        <section><h2>Details</h2><dl className="facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || <span className="quiet">Not set</span>}</dd></div>)}</dl></section>
      </aside></div>
      <Load s={h}>{(d) => <><section><h2>Decision history</h2>{d.decisions.some((x) => x.status !== 'pending') ? <DecisionList items={d.decisions.filter((x) => x.status !== 'pending')} reload={reload} /> : <p className="quiet">No decisions yet.</p>}</section><section><h2>Activity</h2><Log items={d.log} /></section></>}</Load>
      {canEdit && !o.archived_at && !o.hubspot_state && <p><button className="plain" onClick={async () => { await api('POST', `/r/opportunities/${o.id}/archive`); toast('Archived'); go('pipeline'); }}>Archive this opportunity</button></p>}
      {open === 'edit' && <Drawer wide title="Edit opportunity" onClose={() => setOpen(null)}><RecordForm res="opportunities" record={o} hide={locked} onDone={() => { setOpen(null); reload(); }} /></Drawer>}
      {open === 'score' && <Drawer title="Score this opportunity" onClose={() => setOpen(null)}><RecordForm res="opportunities" record={o} only={[...meta.scoring.commercial.dims, ...meta.scoring.commq.dims].map(([k]) => k)} onDone={() => { setOpen(null); reload(); }} /></Drawer>}
      {open === 'ask' && <Drawer title="Request owner decision" onClose={() => setOpen(null)}><RequestForm kind="pursue" subject={o.id} onDone={() => { setOpen(null); toast('Sent for decision'); reload(); }} /></Drawer>}
      {open === 'hand' && <Drawer title="Send to HubSpot" onClose={() => setOpen(null)}><HandOff o={o} done={() => { setOpen(null); toast('HubSpot deal created'); reload(); }} /></Drawer>}
    </>; }}</Load>;
}
