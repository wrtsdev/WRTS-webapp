import { useState } from 'react';
import { useApp, useLoad, Load, Log, Head, Table, Tag, Drawer, Empty, RecordForm, Records, Tabs, api, day, when, go, plural, daysTo, todayStr, useLabel } from './lib.jsx';
import { AgentTable, Health, RequestForm } from './overview.jsx';

const Host = ({ u }) => u ? <a href={u} target="_blank" rel="noreferrer">{new URL(u).hostname}</a> : <span className="quiet">None</span>;

/* Intelligence Center */
const cats = [['', 'All'], ['scout', 'SCOUT findings'], ['market', 'Market'], ['procurement', 'Procurement'], ['grant', 'Grants'], ['sponsorship', 'Sponsorship'], ['competitor', 'Competitors'], ['coverage', 'Coverage'], ['log', 'Research log']];
export function Intelligence({ tab = '' }) {
  const { canEdit, toast } = useApp(); const l = useLabel();
  return <><Head title="Intelligence Center" note="What the research turned up, and where nobody has looked yet." /><Tabs base="intelligence" at={tab} items={cats} />
    {tab === 'coverage' ? <Coverage /> : tab === 'log' ? <Records key="log" res="coverage" add="Log research" initial={{ researched_on: todayStr() }} filters={['jurisdiction', 'category']} empty="No research logged yet. Log a search even when it finds nothing, so gaps are visible."
      cols={[{ h: 'Date', v: (r) => day(r.researched_on) }, { h: 'Jurisdiction', v: (r) => l('jurisdiction', r.jurisdiction) }, { h: 'Category', v: (r) => l('category', r.category) }, { h: 'Sources checked', v: (r) => r.sources_checked }, { h: 'Findings', num: 1, v: (r) => r.findings_count }, { h: 'By', v: (r) => r.created_by.split(':')[1] }]} />
      : <Records key={tab} res="findings" query={tab && `category=${tab}`} initial={{ category: tab || undefined, found_on: todayStr() }} add="Add finding" filters={['status', 'jurisdiction']} empty={tab ? 'No findings in this category yet.' : 'No findings yet. Agents add them through their connection, or you can add one here.'}
        cols={[{ h: 'Finding', v: (r) => r.title }, { h: 'Category', v: (r) => l('category', r.category) }, { h: 'Where', v: (r) => l('jurisdiction', r.jurisdiction) || 'Not set' }, { h: 'Deadline', v: (r) => day(r.deadline) || 'None' }, { h: 'Source', v: (r) => <Host u={r.source_url} /> }, { h: 'Evidence', v: (r) => <Tag list="evidence" v={r.evidence_status} /> }, { h: 'Status', v: (r) => <Tag list="findingStatus" v={r.status} /> }]}
        extra={(r) => <div className="notice">{r.opportunity_id ? <a href={`#/pipeline/${r.opportunity_id}`}>Open the opportunity made from this</a> : canEdit ? <button className="btn" onClick={async () => { try { const o = await api('POST', `/findings/${r.id}/promote`); toast('Added to pipeline'); go(`pipeline/${o.id}`); } catch (e) { toast(e.message, true); } }}>Add to pipeline</button> : 'Not in the pipeline.'}</div>} />}</>;
}
function Coverage() {
  const s = useLoad('/coverage-map'); const { meta } = useApp(); const [cat, setCat] = useState('');
  return <Load s={s}>{(d) => { const last = (j) => d.filter((x) => x.jurisdiction === j && (!cat || x.category === cat)).map((x) => x.last).sort().at(-1); const age = (j) => { const x = last(j); return x == null ? 'none' : daysTo(x) >= -30 ? 'fresh' : daysTo(x) >= -90 ? 'aging' : 'stale'; };
    const all = meta.lists.jurisdiction; const n = all.filter((j) => age(j.value) === 'fresh').length;
    return <><div className="between"><p className="figure">{n} of 56<span>jurisdictions researched in the last 30 days</span></p><select aria-label="Category" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All categories</option>{meta.lists.category.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></div>
      <ul className="key"><li className="fresh">Last 30 days</li><li className="aging">31 to 90 days</li><li className="stale">Over 90 days</li><li className="none">Never</li></ul>
      <ul className="map">{all.map((j) => <li key={j.value} className={age(j.value)}><b>{j.value}</b><span>{j.label}</span><small>{last(j.value) ? day(last(j.value)) : 'Never'}</small></li>)}</ul></>; }}</Load>;
}

/* AI Workforce */
export function Workforce({ tab = '' }) {
  return <><Head title="AI workforce" note="Agents report, propose and draft. People decide." /><Tabs base="workforce" at={tab} items={[['', 'Agents'], ['tasks', 'Tasks and deliverables'], ['connect', 'Connections']]} />{tab === 'tasks' ? <Tasks /> : tab === 'connect' ? <Connect /> : <Agents />}</>;
}
function Agents() {
  const s = useLoad('/agent-performance'); const [open, setOpen] = useState(null); const { me } = useApp();
  return <><div className="bar end">{me.role === 'owner' && <button className="btn" onClick={() => setOpen({})}>Add agent</button>}</div><Load s={s}>{(d) => <AgentTable rows={d} onRow={setOpen} />}</Load>
    {open && <Drawer wide title={open.name || 'Add agent'} onClose={() => setOpen(null)}>{open.id ? <Agent id={open.id} done={() => { setOpen(null); s.reload(); }} /> : <RecordForm res="agents" onDone={() => { setOpen(null); s.reload(); }} />}</Drawer>}</>;
}
function Agent({ id, done }) {
  const s = useLoad(`/r/agents/${id}`); const act = useLoad(`/agents/${id}/activity`); const { me } = useApp();
  return <Load s={s}>{(a) => <><RecordForm res="agents" record={a} onDone={done} />{me.role === 'owner' && <Keys a={a} />}<h3>What this agent has done</h3><Load s={act}>{(d) => <Log items={d} />}</Load></>}</Load>;
}
function Keys({ a }) {
  const s = useLoad(`/agents/${a.id}/keys`); const [key, setKey] = useState(''); const { toast } = useApp();
  return <section><h3>Connection keys</h3><p className="quiet">A key lets this agent report in as itself. {a.status !== 'active' && 'Keys work only while the agent is Active.'}</p>
    {key && <div className="notice"><p><b>Copy this key now. It is not shown again.</b></p><code>{key}</code> <button className="btn small" onClick={() => navigator.clipboard.writeText(key).then(() => toast('Copied'))}>Copy key</button></div>}
    <Load s={s}>{(d) => <ul className="log">{d.map((k) => <li key={k.id}><code>{k.prefix}…</code><div>{k.revoked_at ? `Revoked ${when(k.revoked_at)}` : k.last_used_at ? `Last used ${when(k.last_used_at)}` : 'Not used yet'} {!k.revoked_at && <button className="link" onClick={async () => { try { await api('DELETE', `/agent-keys/${k.id}`); toast('Key revoked'); } catch (e) { toast(e.message, true); } s.reload(); }}>Revoke</button>}</div></li>)}</ul>}</Load>
    <button className="btn alt" onClick={async () => { try { setKey((await api('POST', `/agents/${a.id}/keys`)).key); s.reload(); } catch (e) { toast(e.message, true); } }}>Create key</button></section>;
}
function Tasks() {
  const agents = useLoad('/r/agents'); const l = useLabel(); const { toast, canEdit } = useApp(); const who = (id) => agents.data?.find((a) => a.id === id);
  const brief = (r) => [`Task: ${r.title}`, r.brief, r.due_on && `Due: ${r.due_on}`, 'Return a draft only. Do not send, publish or commit to anything. Give a source link for every fact, and say so if you could not verify something.'].filter(Boolean).join('\n\n');
  return <Records res="tasks" add="Assign task" filters={['status', 'priority']} empty="No tasks yet. Assign one to an agent to start tracking its work."
    cols={[{ h: 'Task', v: (r) => r.title }, { h: 'Agent', v: (r) => who(r.agent_id)?.name || '' }, { h: 'Status', v: (r) => <Tag list="taskStatus" v={r.status} /> }, { h: 'Priority', v: (r) => l('priority', r.priority) }, { h: 'Due', v: (r) => r.due_on ? <span className={daysTo(r.due_on) < 0 && !['accepted', 'cancelled'].includes(r.status) ? 'hot' : ''}>{day(r.due_on)}</span> : 'None' }, { h: 'Deliverable', v: (r) => r.deliverable_url ? <Host u={r.deliverable_url} /> : r.deliverable ? 'Written below' : 'None yet' }]}
    extra={(r, done) => canEdit && <div className="notice">{r.status === 'delivered' ? <div className="actions">{[['accepted', 'Accept'], ['returned', 'Return']].map(([st, t]) => <button key={st} className={st === 'accepted' ? 'btn' : 'btn alt'} onClick={async () => { try { await api('PATCH', `/r/tasks/${r.id}`, { status: st, version: r.version }); toast(t === 'Accept' ? 'Accepted' : 'Returned'); done(); } catch (e) { toast(e.message, true); } }}>{t}</button>)}</div>
      : <><p>{who(r.agent_id)?.platform === 'marblism' ? 'Marblism has no direct connection. Copy this brief into Marblism, then paste the result below and set the status to Delivered.' : 'Connected agents see this task themselves. You can also copy the brief.'}</p><button className="btn small" onClick={() => navigator.clipboard.writeText(brief(r)).then(() => toast('Brief copied'))}>Copy brief</button></>}</div>} />;
}
function Connect() {
  const url = `${window.location.origin}/api/agent/openapi.json`; const { toast } = useApp();
  return <div className="prose"><h2>ChatGPT agents</h2><ol><li>Set the agent to Active and create a key on its page.</li><li>In ChatGPT, edit the custom GPT and add an action. Import from this address: <code>{url}</code> <button className="link" onClick={() => navigator.clipboard.writeText(url).then(() => toast('Copied'))}>Copy</button></li><li>Set authentication to API key, type Bearer, and paste the key.</li><li>Ask the GPT to log one coverage entry. It appears under Intelligence Center, Research log.</li></ol><p>Agents can report findings, log coverage, propose opportunities, draft content, update their own tasks and ask for decisions. They cannot approve anything, mark facts verified, or write to HubSpot.</p>
    <h2>Marblism</h2><p>We found no public API or webhooks for Marblism, so there is no automatic link. Assign the task here, copy the brief into Marblism, and paste the result back as the deliverable. If you connect Marblism to HubSpot inside Marblism, keep it to actions that ask you first.</p></div>;
}

/* Marketing and REACH */
export function Marketing({ tab = '' }) {
  const l = useLabel(); const { toast, canEdit } = useApp(); const [ask, setAsk] = useState(null);
  return <><Head title="Marketing and REACH" note="Plans, audiences and drafts. Nothing is sent from here." /><Tabs base="marketing" at={tab} items={[['', 'Calendar'], ['campaigns', 'Campaigns'], ['segments', 'Audience segments'], ['drafts', 'Drafts and approvals'], ['results', 'Conversion']]} />
    {tab === 'campaigns' ? <Records key="c" res="campaigns" add="Add campaign" filters={['status', 'kind', 'layer']} empty="No campaigns yet." cols={[{ h: 'Campaign', v: (r) => r.name }, { h: 'Kind', v: (r) => l('campaignKind', r.kind) }, { h: 'Status', v: (r) => <Tag list="campaignStatus" v={r.status} /> }, { h: 'Dates', v: (r) => [day(r.starts_on), day(r.ends_on)].filter(Boolean).join(' to ') || 'Not set' }, { h: 'Goal', v: (r) => r.goal || 'Not set' }, { h: 'HubSpot', v: (r) => /^https?:/.test(r.hubspot_ref || '') ? <Host u={r.hubspot_ref} /> : r.hubspot_ref || 'Not linked' }]} />
      : tab === 'segments' ? <Records key="s" res="segments" add="Add segment" empty="No segments yet. People stay in HubSpot; describe the audience here and link its list." cols={[{ h: 'Segment', v: (r) => r.name }, { h: 'Who is in it', v: (r) => r.definition }, { h: 'Consent basis', v: (r) => r.consent_basis || <span className="hot">Not recorded</span> }, { h: 'Size', num: 1, v: (r) => r.size != null ? `${r.size.toLocaleString()}${r.size_as_of ? `, ${day(r.size_as_of)}` : ''}` : 'Unknown' }]} />
        : tab === 'drafts' ? <Records key={`d${ask?.done}`} res="drafts" add="Add draft" filters={['kind', 'campaign_id'].slice(0, 1)} empty="No drafts yet." cols={[{ h: 'Draft', v: (r) => r.title }, { h: 'Kind', v: (r) => l('draftKind', r.kind) }, { h: 'Planned', v: (r) => day(r.scheduled_on) || 'Not set' }, { h: 'Status', v: (r) => <Tag list="draftStatus" v={r.status} /> }, { h: 'By', v: (r) => r.created_by.split(':')[1] }]}
          extra={(r) => <div className="notice">{r.status === 'draft' ? canEdit && <button className="btn" onClick={() => setAsk(r)}>Request approval</button> : r.status === 'in_review' ? 'Waiting for the owner. Editing the content withdraws the request.' : r.status === 'approved' ? 'Approved as written. Editing the content returns it to Draft.' : 'Rejected. Edit it to start again.'}</div>} />
          : tab === 'results' ? <Results /> : <Calendar />}
    {ask?.id && <Drawer title="Request approval" onClose={() => setAsk(null)}><RequestForm kind="content" subject={ask.id} onDone={() => { toast('Sent for decision'); setAsk({ done: Date.now() }); }} /></Drawer>}</>;
}
function Calendar() {
  const c = useLoad('/r/campaigns'); const d = useLoad('/r/drafts'); const [m, setM] = useState(() => { const t = new Date(); return new Date(t.getFullYear(), t.getMonth(), 1); });
  const iso = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  const start = new Date(m); start.setDate(1 - m.getDay()); const count = Math.ceil((m.getDay() + new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate()) / 7) * 7;
  const days = Array.from({ length: count }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  const shift = (n) => setM(new Date(m.getFullYear(), m.getMonth() + n, 1));
  return <Load s={c}>{(cs) => <><div className="between"><h2>{m.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</h2><div className="actions"><button className="btn alt small" onClick={() => shift(-1)}>Previous month</button><button className="btn alt small" onClick={() => shift(1)}>Next month</button></div></div>
    <div className="cal"><div className="calHead">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((x) => <span key={x}>{x}</span>)}</div>{days.map((x) => { const k = iso(x); const on = cs.filter((r) => r.starts_on && r.starts_on <= k && (r.ends_on || r.starts_on) >= k); const dr = (d.data || []).filter((r) => r.scheduled_on === k); return <div key={k} className={`calDay${x.getMonth() !== m.getMonth() ? ' off' : ''}${k === todayStr() ? ' now' : ''}${on.length + dr.length ? '' : ' none'}`}><time dateTime={k}><span className="calLong">{x.toLocaleDateString('en-US', { weekday: 'short' })}, {x.toLocaleDateString('en-US', { month: 'short' })} </span>{x.getDate()}</time>{on.map((r) => <a key={r.id} href="#/marketing/campaigns" className="ev">{r.name}</a>)}{dr.map((r) => <a key={`d${r.id}`} href="#/marketing/drafts" className="ev draft">{r.title}</a>)}</div>; })}</div>
    {!cs.length && <p className="quiet">Campaigns with dates appear here. <a href="#/marketing/campaigns">Add a campaign</a></p>}</>}</Load>;
}
function Results() {
  const s = useLoad('/r/campaigns'); const pct = (a, b) => (a != null && b ? `${((100 * a) / b).toFixed(1)}%` : '');
  const cell = (n, of) => n == null ? <span className="quiet">Not reported</span> : <>{n.toLocaleString()} <small>{pct(n, of)}</small></>;
  return <Load s={s}>{(d) => { const r = d.filter((c) => [c.leads, c.registrations, c.paid].some((v) => v != null)); return r.length ? <><Table rows={r} cols={[{ h: 'Campaign', v: (c) => c.name }, { h: 'Leads', num: 1, v: (c) => cell(c.leads) }, { h: 'Registrations', num: 1, v: (c) => cell(c.registrations, c.leads) }, { h: 'Settled payments', num: 1, v: (c) => cell(c.paid, c.registrations) }, { h: 'Source', v: (c) => c.metrics_source }, { h: 'As of', v: (c) => day(c.metrics_as_of) }]} /><p className="quiet">Leads, registrations and settled payments are counted separately. One is never inferred from another.</p></> : <Empty action={<a href="#/marketing/campaigns">Open campaigns</a>}>No results recorded. Enter numbers on a campaign with where they came from and the date.</Empty>; }}</Load>;
}

/* Business Operations */
const layers = { owned: ['Owned Experiences', 'WRTS-run events and challenges.'], passport: ['WRTS Passport', 'In development. A prototype on simulated data, not a live service.'], studio: ['Event Build Studio', 'Event services built for clients. EventOS, which supports it, is still in development.'], cause: ['Cause Activation', 'Campaigns and partnerships that move people to act for a cause.'], commq: ['Community Intelligence (CommQ)', 'Consent-based listening that turns into better programs.'] };
export function Operations({ tab = 'owned' }) {
  const l = useLabel(); const [title, note] = layers[tab] || layers.owned;
  const opp = useLoad(`/r/opportunities?layer=${tab}`); const c = useLoad(`/r/campaigns?layer=${tab}`);
  return <><Head title="Business operations" note="One place for the work behind all five business layers." /><Tabs base="operations" at={tab} items={Object.entries(layers).map(([k, v]) => [k, v[0]])} />
    <div className="between"><div><h2>{title}</h2><p className={note.startsWith('In dev') || note.includes('still in') ? 'dev' : 'quiet'}>{note}</p></div><p className="quiet">{plural(opp.data?.length ?? 0, 'opportunity', 'opportunities')}, {plural(c.data?.length ?? 0, 'campaign')}</p></div>
    <Records key={tab} res="operations" query={`layer=${tab}`} initial={{ layer: tab }} add="Add work item" filters={['status', 'pillar']} empty="No work items for this layer yet." cols={[{ h: 'Work item', v: (r) => r.title }, { h: 'Status', v: (r) => <Tag list="opStatus" v={r.status} /> }, { h: 'Pillar', v: (r) => l('pillar', r.pillar) || 'Not set' }, { h: 'Accountable', v: (r) => r.owner || 'Not set' }, { h: 'Due', v: (r) => r.due_on ? <span className={daysTo(r.due_on) < 0 && r.status !== 'done' ? 'hot' : ''}>{day(r.due_on)}</span> : 'None' }]} /></>;
}

/* Knowledge Center */
export function Knowledge() {
  const k = useLoad('/r/knowledge'); const v = useLoad('/r/knowledge_versions'); const { canEdit } = useApp(); const [open, setOpen] = useState(null);
  const done = () => { setOpen(null); k.reload(); v.reload(); };
  return <><Head title="Knowledge Center" note="The current version of each reference, linked from Google Drive.">{canEdit && <button className="btn" onClick={() => setOpen({ res: 'knowledge' })}>Add document</button>}</Head>
    <Load s={k}>{(docs) => <Load s={v}>{(vs) => <ul className="docs">{docs.map((d) => { const mine = vs.filter((x) => x.knowledge_id === d.id); const cur = mine[0]; return <li key={d.id}><div><h2>{cur ? <a href={cur.url} target="_blank" rel="noreferrer">{d.title}</a> : d.title}</h2><p className="quiet">{d.purpose}</p>{cur ? <p>{cur.label}{cur.effective_on && `, effective ${day(cur.effective_on)}`} <Tag list="evidence" v={cur.evidence_status} /></p> : <p className="hot">No version linked yet</p>}
      {mine.length > 1 && <details><summary>{plural(mine.length - 1, 'earlier version')}</summary><ul>{mine.slice(1).map((x) => <li key={x.id}><a href={x.url} target="_blank" rel="noreferrer">{x.label}</a>, added {day(x.created_at)}{x.change_note && `. ${x.change_note}`}</li>)}</ul></details>}</div>
      {canEdit && <div className="actions"><button className="btn alt small" onClick={() => setOpen({ res: 'knowledge_versions', id: d.id, t: d.title })}>Add version</button><button className="plain" onClick={() => setOpen({ res: 'knowledge', record: d })}>Edit</button></div>}</li>; })}</ul>}</Load>}</Load>
    {open && <Drawer title={open.t ? `New version of ${open.t}` : open.record ? open.record.title : 'Add document'} onClose={() => setOpen(null)}><RecordForm res={open.res} record={open.record} initial={open.id ? { knowledge_id: open.id } : {}} hide={['knowledge_id']} onDone={done} /></Drawer>}</>;
}

/* Settings */
export function Settings({ tab = '' }) {
  const { me } = useApp(); const s = useLoad('/integrations');
  return <><Head title="Settings and integrations" /><Tabs base="settings" at={tab} items={[['', 'Integrations'], ...(me.role === 'owner' ? [['users', 'People and access'], ['audit', 'Audit log']] : [])]} />
    {tab === 'users' ? <Users /> : tab === 'audit' ? <Audit /> : <><Load s={s}>{(d) => <Health items={d} />}</Load><SyncButton done={s.reload} /><p className="quiet">Access tokens are stored in your hosting settings, never in this app or in GitHub.</p></>}</>;
}
function SyncButton({ done }) {
  const { canEdit, toast } = useApp(); const [busy, setBusy] = useState(false);
  return canEdit && <p className="sync"><button className="btn" disabled={busy} onClick={async () => { setBusy(true); try { toast(`Updated ${plural((await api('POST', '/hubspot/sync')).deals, 'deal')} from HubSpot`); } catch (e) { toast(e.message, true); } setBusy(false); done(); }}>{busy ? 'Updating' : 'Update from HubSpot'}</button></p>;
}
function Users() {
  const s = useLoad('/users'); const { meta, toast, me } = useApp(); const [v, setV] = useState({ role: 'operator', name: '', email: '' }); const [link, setLink] = useState('');
  const act = async (fn, ok) => { try { const r = await fn(); if (r.link) setLink(r.link); toast(ok); } catch (e) { toast(e.message, true); } s.reload(); };
  return <>{link && <div className="notice"><p><b>Send this link to them yourself.</b> It works once and expires in 48 hours.</p><code>{link}</code> <button className="btn small" onClick={() => navigator.clipboard.writeText(link).then(() => toast('Copied'))}>Copy link</button></div>}
    <Load s={s}>{(d) => <Table rows={d} cols={[{ h: 'Name', v: (u) => u.name }, { h: 'Email', v: (u) => u.email }, { h: 'Role', v: (u) => <select aria-label={`Role for ${u.name}`} value={u.role} onChange={(e) => act(() => api('PATCH', `/users/${u.id}`, { role: e.target.value }), 'Role changed')}>{meta.lists.role.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</select> }, { h: 'Last sign-in', v: (u) => !u.is_active ? 'Access off' : when(u.last_login_at) || (u.has_password ? 'Not yet' : 'Invited') }, { h: 'Access', v: (u) => <div className="actions">{Boolean(u.is_active) && <button className="link" onClick={() => act(() => api('POST', `/users/${u.id}/link`), 'Link created')}>New password link</button>}{u.id !== me.id && <button className="link" onClick={() => act(() => api('PATCH', `/users/${u.id}`, { is_active: !u.is_active }), u.is_active ? 'Access turned off' : 'Access turned on')}>{u.is_active ? 'Turn off access' : 'Turn on access'}</button>}</div> }]} />}</Load>
    <h2 className="gap">Add a person</h2><p className="quiet">Owners decide and manage access. Operators add and edit records. Viewers only read.</p><form className="form narrow" onSubmit={(e) => { e.preventDefault(); act(async () => { const r = await api('POST', '/users', v); setV({ role: 'operator', name: '', email: '' }); return r; }, 'Person added'); }}><fieldset>{[['name', 'Name', 'text'], ['email', 'Email', 'email']].map(([k, n, t]) => <div className="field" key={k}><label htmlFor={`u${k}`}>{n}</label><input id={`u${k}`} type={t} required value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></div>)}<div className="field"><label htmlFor="ur">Role</label><select id="ur" value={v.role} onChange={(e) => setV({ ...v, role: e.target.value })}>{meta.lists.role.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</select></div></fieldset><div className="formEnd"><button className="btn">Add person</button></div></form></>;
}
function Audit() {
  const [before, setBefore] = useState([]); const s = useLoad(`/audit${before.length ? `?before=${before.at(-1)}` : ''}`);
  return <><p className="quiet">Every change, by person or agent. Entries cannot be edited here.</p><Load s={s}>{(d) => <><Log items={d} link /><div className="actions">{before.length > 0 && <button className="btn alt small" onClick={() => setBefore(before.slice(0, -1))}>Newer</button>}{d.length === 100 && <button className="btn alt small" onClick={() => setBefore([...before, d.at(-1).id])}>Older</button>}</div></>}</Load></>;
}
