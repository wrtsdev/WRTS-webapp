import '@fontsource-variable/archivo/wdth.css';
import './styles.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App, api, useLoad, plural } from './lib.jsx';
import { Overview, Decisions } from './overview.jsx';
import { Pipeline, Opportunity } from './pipeline.jsx';
import { Intelligence, Workforce, Marketing, Operations, Knowledge, Settings } from './modules.jsx';

const nav = [['', 'Overview', Overview], ['decisions', 'Decisions', Decisions], ['pipeline', 'Growth pipeline', Pipeline], ['intelligence', 'Intelligence', Intelligence], ['workforce', 'AI workforce', Workforce], ['marketing', 'Marketing', Marketing], ['operations', 'Operations', Operations], ['knowledge', 'Knowledge', Knowledge], ['settings', 'Settings', Settings]];
const parse = () => window.location.hash.replace(/^#\/?/, '').split('/');

function Gate({ mode, token, onIn }) {
  const [v, setV] = useState({}); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const f = { login: [['email', 'Email', 'email', 'username'], ['password', 'Password', 'password', 'current-password']], setup: [['setup_token', 'Setup code', 'password', 'off'], ['name', 'Your name', 'text', 'name'], ['email', 'Email', 'email', 'username'], ['password', 'Choose a password (12 or more characters)', 'password', 'new-password']], link: [['password', 'Choose a password (12 or more characters)', 'password', 'new-password']] }[mode];
  const path = { login: '/login', setup: '/setup', link: '/set-password' }[mode];
  return <main className="gate"><form onSubmit={async (e) => { e.preventDefault(); setBusy(true); setErr(''); try { const u = await api('POST', path, { ...v, token }); if (mode === 'link') window.location.hash = '#/'; onIn(u); } catch (x) { setErr(x.message); setBusy(false); } }}>
    <p className="mark">WRTS</p><h1>{{ login: 'Command Center', setup: 'Create the owner account', link: 'Set your password' }[mode]}</h1>
    {mode === 'setup' && <p>The setup code is the SETUP_TOKEN value in your hosting settings.</p>}
    {f.map(([k, l, t, a]) => <div className="field" key={k}><label htmlFor={k}>{l}</label><input id={k} type={t} autoComplete={a} required value={v[k] || ''} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></div>)}
    {err && <p className="notice bad" role="alert">{err}</p>}<button className="btn" disabled={busy}>{{ login: 'Sign in', setup: 'Create account', link: 'Set password' }[mode]}</button></form></main>;
}

function Shell({ me, out }) {
  const meta = useLoad('/meta'); const [route, setRoute] = useState(parse); const [menu, setMenu] = useState(false); const [msg, setMsg] = useState(null);
  const pending = useLoad('/approvals?status=pending');
  useEffect(() => { const f = () => { setRoute(parse()); setMenu(false); window.scrollTo(0, 0); }; window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  useEffect(() => { pending.reload(); document.title = `${nav.find((n) => n[0] === route[0])?.[1] || 'Command Center'} | WRTS`; }, [route.join('/')]);
  const toast = useCallback((text, bad) => { const id = Date.now(); setMsg({ text, bad, id }); setTimeout(() => setMsg((m) => (m?.id === id ? null : m)), bad ? 8000 : 3000); }, []);
  // Shown in the top layer so messages are visible over an open drawer.
  const pop = useRef(); useEffect(() => { const p = pop.current; if (!p) return; if (p.matches(':popover-open')) p.hidePopover(); if (msg) p.showPopover(); }, [msg]);
  if (!meta.data) return <main className="gate"><p>{meta.error || 'Loading'}</p></main>;
  const [page, sub] = route; const Page = (nav.find((n) => n[0] === page) || nav[0])[2]; const n = pending.data?.length || 0;
  return <App.Provider value={{ me, meta: meta.data, toast, canEdit: me.role !== 'viewer' }}>
    <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main').focus(); }}>Skip to content</a>
    <header className="side"><div className="brand"><a href="#/">WRTS<span>Command Center</span></a><button className="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>Menu</button></div>
      <nav className={menu ? 'open' : ''} aria-label="Main">{nav.map(([k, l]) => <a key={k} href={`#/${k}`} aria-current={k === page ? 'page' : undefined}>{l}{k === 'decisions' && n > 0 && <b aria-label={plural(n, 'pending decision')}>{n}</b>}</a>)}<div className="who"><span>{me.name}</span><button onClick={out}>Sign out</button></div></nav></header>
    <main id="main" tabIndex="-1">{page === 'pipeline' && sub ? <Opportunity key={sub} id={Number(sub)} /> : <Page key={page} tab={sub} />}</main>
    <div className="toasts" role="status" popover="manual" ref={pop}>{msg && <p className={msg.bad ? 'bad' : ''}>{msg.text}</p>}</div></App.Provider>;
}

function Root() {
  const [me, setMe] = useState(undefined); const [setup, setSetup] = useState(false); const [err, setErr] = useState('');
  const link = parse()[0] === 'set-password' ? parse()[1] : null;
  useEffect(() => { (async () => { try { if ((await api('GET', '/setup')).needed) { setSetup(true); setMe(null); return; } setMe(await api('GET', '/me')); } catch (e) { if (e.status === 401) setMe(null); else setErr(e.message); } })(); const f = () => setMe(null); window.addEventListener('signed-out', f); return () => window.removeEventListener('signed-out', f); }, []);
  if (err) return <main className="gate"><p role="alert">{err}</p></main>;
  if (me === undefined) return null;
  if (link) return <Gate mode="link" token={link} onIn={setMe} />;
  if (!me) return <Gate mode={setup ? 'setup' : 'login'} onIn={(u) => { setSetup(false); setMe(u); }} />;
  return <Shell me={me} out={async () => { await api('POST', '/logout').catch(() => {}); window.location.hash = '#/'; setMe(null); }} />;
}
createRoot(document.getElementById('root')).render(<Root />);
