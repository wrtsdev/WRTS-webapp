import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

export async function api(method, path, body) {
  let r;
  try {
    r = await fetch(`/api${path}`, { method, headers: { 'x-wrts-request': '1', ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) });
  } catch { throw new Error('Could not reach the server. Check your connection and try again.'); }
  const data = await r.json().catch(() => null);
  if (!r.ok) {
    if (r.status === 401 && !['/login', '/me'].includes(path)) window.dispatchEvent(new Event('signed-out'));
    const e = new Error(data?.error || 'Something went wrong. Try again.');
    e.fields = data?.fields; e.status = r.status;
    throw e;
  }
  return data;
}

export const App = createContext(null);
export const useApp = () => useContext(App);

export function useLoad(path) {
  const [s, set] = useState({ data: null, error: null });
  const n = useRef(0);
  const reload = useCallback(async () => {
    if (!path) return;
    const me = ++n.current;
    try { const data = await api('GET', path); if (me === n.current) set({ data, error: null }); } catch (e) { if (me === n.current) set((p) => ({ ...p, error: e.message })); }
  }, [path]);
  useEffect(() => { set({ data: null, error: null }); reload(); return () => { n.current++; }; }, [reload]);
  return { ...s, reload };
}

export const go = (to) => { window.location.hash = `#/${to}`; };
const local = (d) => new Date(d.length === 10 ? `${d}T00:00:00` : `${d.replace(' ', 'T')}Z`);
export const day = (d) => (d ? local(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: local(d).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }) : '');
export const when = (d) => (d ? local(d).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
export const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const daysTo = (d) => Math.round((Date.parse(d) - Date.parse(todayStr())) / 864e5);
export const dueText = (d) => { const n = daysTo(d); return n < 0 ? `${-n} day${n === -1 ? '' : 's'} overdue` : n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : `In ${n} days`; };
export const usd = (n) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(Number(n));
export const range = (a, b) => (a == null && b == null ? '' : a == null || b == null || Number(a) === Number(b) ? usd(a ?? b) : `${usd(a)} to ${usd(b)}`);
export const plural = (n, one, many = `${one}s`) => `${n} ${Number(n) === 1 ? one : many}`;

export function useLabel() {
  const { meta } = useApp();
  return (list, v) => meta.lists[list].find((o) => o.value === String(v))?.label ?? v ?? '';
}
const tones = { verified: 'good', owner_confirmed: 'good', met: 'good', accepted: 'good', approved: 'good', active: 'good', done: 'good', ok: 'good', overdue: 'bad', rejected: 'bad', not_met: 'bad', blocked: 'bad', at_risk: 'bad', declined: 'bad', error: 'bad', returned: 'bad', delivered: 'act', pending: 'act', in_review: 'act', qualified: 'act', pursue: 'act' };
export function Tag({ list, v }) {
  const l = useLabel();
  return v == null ? null : <span className={`tag ${tones[v] || ''}`}>{l(list, v)}</span>;
}

export function Drawer({ title, onClose, children, wide }) {
  const ref = useRef();
  useEffect(() => { const d = ref.current; d.showModal(); return () => d.close(); }, []);
  return <dialog ref={ref} className={wide ? 'drawer wide' : 'drawer'} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}>
    <header><h2>{title}</h2><button className="plain" onClick={onClose}>Close</button></header>
    <div className="drawerBody">{children}</div>
  </dialog>;
}

export function Load({ s, children }) {
  if (s.error) return <p className="notice bad" role="alert">{s.error} <button className="link" onClick={s.reload}>Try again</button></p>;
  if (!s.data) return <p className="quiet" aria-busy="true">Loading</p>;
  return children(s.data);
}
export const Empty = ({ children, action }) => <div className="empty"><p>{children}</p>{action}</div>;

export function Head({ title, children, note }) {
  return <div className="head"><div><h1>{title}</h1>{note && <p>{note}</p>}</div><div className="actions">{children}</div></div>;
}
export const Tabs = ({ items, at, base }) => <nav className="tabs" aria-label="Sections">{items.map(([k, label]) => <a key={k} href={`#/${base}${k ? `/${k}` : ''}`} aria-current={k === at ? 'page' : undefined}>{label}</a>)}</nav>;

export function Table({ cols, rows, onRow, name }) {
  return <div className="tableWrap"><table><thead><tr>{cols.map((c) => <th key={c.h} className={c.num ? 'num' : ''}>{c.h}</th>)}</tr></thead>
    <tbody>{rows.map((r) => <tr key={r.id ?? r.value ?? r.label}>{cols.map((c, i) => <td key={c.h} data-h={c.h} className={c.num ? 'num' : ''}>{i === 0 && onRow ? <button className="rowlink" onClick={() => onRow(r)}>{c.v(r)}</button> : c.v(r)}</td>)}</tr>)}</tbody></table>
    {name && rows.length >= 1000 && <p className="quiet">Showing the first 1,000. Use search to narrow the list.</p>}</div>;
}

function Input({ name, f, value, set, refs, id, err }) {
  const { meta } = useApp();
  const p = { id, name, value: value ?? '', onChange: (e) => set(e.target.value), 'aria-invalid': err ? true : undefined, 'aria-describedby': err ? `${id}-e` : undefined, required: f.req };
  if (f.t === 'long') return <textarea rows={name === 'body' ? 12 : 4} {...p} />;
  if (f.t === 'enum') return <select {...p}><option value="">{f.req ? 'Choose' : 'Not set'}</option>{meta.lists[f.list].map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>;
  if (f.t === 'ref') return <select {...p}><option value="">{f.req ? 'Choose' : 'Not set'}</option>{(refs[f.to] || []).map((o) => <option key={o.id} value={o.id}>{o.name || o.title}</option>)}</select>;
  if (f.score) return <div className="score" role="group" aria-label={f.label}>{[1, 2, 3, 4, 5].map((n) => <button type="button" key={n} aria-pressed={Number(value) === n} onClick={() => set(Number(value) === n ? '' : n)}>{n}</button>)}</div>;
  return <input {...p} type={{ date: 'date', int: 'number', money: 'number', url: 'url' }[f.t] || 'text'} step={f.t === 'money' ? '0.01' : undefined} min={['int', 'money'].includes(f.t) ? 0 : undefined} />;
}

export function RecordForm({ res, record, initial = {}, only, hide = [], onDone, children }) {
  const { meta, toast, me } = useApp();
  const def = meta.resources[res];
  const fields = Object.entries(def.fields).filter(([k, f]) => !f.sys && (only ? only.includes(k) : !f.score) && !hide.includes(k));
  const start = Object.fromEntries(Object.entries(def.fields).filter(([, f]) => !f.sys).map(([k, f]) => [k, record ? record[k] ?? '' : initial[k] ?? f.def ?? '']));
  const [v, setV] = useState(start);
  const [refs, setRefs] = useState({});
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { for (const to of new Set(fields.filter(([, f]) => f.t === 'ref').map(([, f]) => f.to))) api('GET', `/r/${to}`).then((d) => setRefs((r) => ({ ...r, [to]: d }))).catch((e) => setErr(e)); }, []);
  const can = me.role === 'owner' || (me.role === 'operator' && res !== 'agents');
  async function save(e) {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const body = record ? { version: record.version } : { ...initial };
      for (const [k] of fields) if (!record || String(v[k] ?? '') !== String(start[k] ?? '')) body[k] = v[k];
      const out = await api(record ? 'PATCH' : 'POST', `/r/${res}${record ? `/${record.id}` : ''}`, body);
      toast('Saved'); onDone(out);
    } catch (x) { setErr(x); setBusy(false); }
  }
  async function archive() {
    try { await api('POST', `/r/${res}/${record.id}/archive`); toast('Archived'); onDone(null); } catch (x) { setErr(x); }
  }
  return <form onSubmit={save} className="form" noValidate>
    <fieldset disabled={!can || busy}>
      {fields.map(([k, f]) => { const id = `f-${res}-${k}`; const e = err?.fields?.[k]; return <div key={k} className={['long', 'text', 'url'].includes(f.t) ? 'field full' : 'field'}>
        <label htmlFor={id}>{f.label}{f.req && <span className="req"> (required)</span>}</label>{f.hint && <small>{f.hint}</small>}
        <Input {...{ name: k, f, value: v[k], refs, id, err: e }} set={(x) => setV((o) => ({ ...o, [k]: x }))} />
        {e && <em id={`${id}-e`}>{f.label} {e}</em>}</div>; })}
      {children}
    </fieldset>
    {err && <p className="notice bad" role="alert">{err.message}</p>}
    {can && <div className="formEnd"><button className="btn" disabled={busy}>{record ? 'Save changes' : `Add ${def.label}`}</button>
      {record && res !== 'opportunities' && !only && <button type="button" className="plain" onClick={archive}>Archive</button>}</div>}
  </form>;
}

export function Log({ items, link }) {
  const { meta } = useApp();
  const name = (t, k) => meta.resources[t]?.fields[k]?.label.toLowerCase() || k;
  const what = { opportunities: 'opportunity', approvals: 'decision', users: 'user', integrations: 'integration', agent_keys: 'agent key' };
  const path = { opportunities: (i) => `pipeline/${i}`, findings: () => 'intelligence', tasks: () => 'workforce/tasks', agents: () => 'workforce', campaigns: () => 'marketing', drafts: () => 'marketing/drafts', operations: () => 'operations', knowledge: () => 'knowledge', approvals: () => 'decisions' };
  if (!items.length) return <p className="quiet">Nothing recorded yet.</p>;
  return <ul className="log">{items.map((a) => { const t = a.subject_type; const title = a.detail?.title;
    return <li key={a.id}><time>{when(a.at)}</time><div><b>{a.actor_name}</b> {a.action} {t && (meta.resources[t]?.label || what[t] || t)} {title && (link && path[t] ? <a href={`#/${path[t](a.subject_id)}`}>{title}</a> : title)}
      {a.detail?.changes && <span className="quiet"> Changed {Object.keys(a.detail.changes).map((k) => name(t || 'opportunities', k)).join(', ')}.</span>}{a.detail?.reason && <span className="quiet"> {a.detail.reason}</span>}</div></li>; })}</ul>;
}

// Generic list + add/edit drawer used by every simple record type.
export function Records({ res, cols, query = '', add, initial, empty, extra, filters, hide }) {
  const { canEdit } = useApp();
  const [q, setQ] = useState(''); const [term, setTerm] = useState(''); const [f, setF] = useState({}); const [open, setOpen] = useState(null);
  useEffect(() => { const t = setTimeout(() => setTerm(q), 250); return () => clearTimeout(t); }, [q]);
  const { meta } = useApp();
  const qs = new URLSearchParams({ ...Object.fromEntries(new URLSearchParams(query)), ...f, q: term }).toString();
  const s = useLoad(`/r/${res}?${qs}`);
  const def = meta.resources[res];
  const cur = open?.id ? s.data?.find((r) => r.id === open.id) || open : open;
  return <>
    <div className="bar"><input type="search" placeholder="Search" aria-label={`Search ${def.label} records`} value={q} onChange={(e) => setQ(e.target.value)} />
      {(filters || []).map((k) => <select key={k} aria-label={def.fields[k].label} value={f[k] || ''} onChange={(e) => setF({ ...f, [k]: e.target.value })}><option value="">{def.fields[k].label}: all</option>{meta.lists[def.fields[k].list].map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>)}
      {canEdit && <button className="btn" onClick={() => setOpen({})}>{add}</button>}</div>
    <Load s={s}>{(d) => d.length ? <Table cols={cols} rows={d} onRow={setOpen} name={res} /> : <Empty>{term || Object.values(f).some(Boolean) ? 'Nothing matches that search.' : empty}</Empty>}</Load>
    {open && <Drawer title={cur.id ? cur[def.title].slice(0, 80) : add} onClose={() => setOpen(null)}>
      {cur.id && extra?.(cur, () => { s.reload(); setOpen(null); })}
      <RecordForm key={cur.id || 'new'} res={res} record={cur.id ? cur : null} initial={initial} hide={hide} onDone={() => { s.reload(); setOpen(null); }} /></Drawer>}
  </>;
}
