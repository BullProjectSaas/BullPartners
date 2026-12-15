import { useState, useEffect, Component } from 'react'
import AnalysisPage from './pages/Analysis.jsx'
import { useStore, sendReset } from './store.jsx'
import { useRoute, go, Avatar, ThemeToggle } from './ui.jsx'
import { ClientHome, NotificationsPage } from './pages/Home.jsx'
import ClientsPage, { ClientDetail } from './pages/Clients.jsx'
import TasksPage, { TaskModal } from './pages/Tasks.jsx'
import ApprovalsPage, { DeliverableModal } from './pages/Deliverables.jsx'
import ReportsPage, { ReportModal } from './pages/Reports.jsx'
import CalendarPage from './pages/Calendar.jsx'
import FilesPage from './pages/Files.jsx'
import SalesPage from './pages/Sales.jsx'
import OverviewPage from './pages/Overview.jsx'
import FinancePage from './pages/Finance.jsx'
import WorkflowsPage from './pages/Workflows.jsx'
import TeamPage from './pages/Team.jsx'

function Login() {
  const { login, bootstrap } = useStore()
  const [mode, setMode] = useState('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr('')
    const r = mode === 'login' ? await login(email, pw) : await bootstrap(name.trim() || email, email, pw)
    setBusy(false)
    if (r) setErr(r)
  }
  const reset = async () => {
    if (!email) return setErr('Escribí tu email y volvé a tocar "Olvidé mi contraseña".')
    try { await sendReset(email.trim()); setErr(''); alert('Te enviamos un email para crear una nueva contraseña.') } catch (e) { setErr(e.message) }
  }
  return (
    <div className="login">
      <form className="login-card" onSubmit={submit}>
        <div className="brand big"><span className="brand-mark">⚡</span><div><b>MetaFlash</b><small>by Bull Partners</small></div></div>
        <h2>{mode === 'login' ? 'Ingresá a tu espacio' : 'Crear administrador inicial'}</h2>
        {mode === 'setup' && <p className="muted sm mb">Solo se usa una vez, para crear la primera cuenta de Bull Partners.</p>}
        {mode === 'setup' && <label className="field"><span>Tu nombre</span><input value={name} onChange={(e) => setName(e.target.value)} /></label>}
        <label className="field"><span>Email</span><input type="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="field"><span>Contraseña</span><input type="password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
        {err && <p className="err">{err}</p>}
        <button className="btn primary big" disabled={busy}>{busy ? 'Un momento…' : mode === 'login' ? 'Ingresar' : 'Crear administrador'}</button>
        <div className="demo row between">
          <button type="button" className="link sm" onClick={reset}>Olvidé mi contraseña</button>
        </div>
      </form>
    </div>
  )
}

/* Íconos de línea simples (heredan el color del texto). */
const P = {
  home: 'M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z', users: 'M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM22 19v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8',
  check: 'M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9', image: 'M4 4h16v16H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01',
  money: 'M3 6h18v12H3zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 9v.01M18 15v.01', gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2', file: 'M4 4h6l2 2h8v13H4z', cal: 'M4 5h16v15H4zM4 10h16M8 3v4M16 3v4', sales: 'M3 17l6-6 4 4 8-8M15 7h6v6',
}
const ICON_COLOR = { home: '#2563EB', users: '#7C3AED', check: '#16A34A', image: '#EA580C', money: '#CA8A04', gear: '#64748B', chart: '#0891B2', file: '#D97706', cal: '#DB2777', sales: '#16A34A' }
const Icon = ({ n }) => <svg className="nav-svg" style={{ color: ICON_COLOR[n] }} width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={P[n]} /></svg>
const STAFF_NAV = [['', 'home', 'Inicio'], ['clients', 'users', 'Clientes'], ['tasks', 'check', 'Tareas'], ['approvals', 'image', 'Aprobaciones'], ['analysis', 'chart', 'Análisis'], ['finance', 'money', 'Finanzas']]
const CLIENT_NAV = [['', 'home', 'Inicio'], ['sales', 'sales', 'Ventas'], ['approvals', 'check', 'Aprobar'], ['reports', 'chart', 'Reportes'], ['files', 'file', 'Archivos'], ['calendar', 'cal', 'Calendario']]
const ADS_DOT = { running: '#16A34A', paused: '#D97706', prelaunch: '#2563EB' }

/* Si una pantalla falla, solo esa muestra el error; el resto de la app sigue andando. */
class PageBoundary extends Component {
  state = { err: null }
  static getDerivedStateFromError(err) { return { err } }
  componentDidCatch(err) { console.error(err) }
  render() {
    if (!this.state.err) return this.props.children
    return <div className="card"><h3>Esta pantalla tuvo un problema</h3><p className="muted sm">{String(this.state.err.message || this.state.err)}</p><div className="row gap-s mt-s"><button className="btn" onClick={() => this.setState({ err: null })}>Reintentar</button><button className="btn ghost" onClick={() => location.reload()}>Recargar la app</button></div></div>
  }
}

function SettingsPage() {
  const [tab, setTab] = useState(() => { try { return localStorage.getItem('mf:settab') || 'team' } catch { return 'team' } })
  const pick = (t) => { setTab(t); try { localStorage.setItem('mf:settab', t) } catch { /* noop */ } }
  return (
    <div>
      <div className="row mb" style={{ justifyContent: 'flex-end' }}><div className="seg"><button className={tab === 'team' ? 'on' : ''} onClick={() => pick('team')}>Equipo y conexiones</button><button className={tab === 'flows' ? 'on' : ''} onClick={() => pick('flows')}>Flujos</button></div></div>
      {tab === 'team' ? <TeamPage /> : <WorkflowsPage />}
    </div>
  )
}
const MODAL_BG = { task: 'tasks', deliverable: 'approvals', report: 'reports' }
let lastBg = null // última página (no modal) visitada

/* Si la carga se traba (caché del navegador dañada, pestañas viejas abiertas), ofrece repararla. */
function Loading() {
  const [slow, setSlow] = useState(false)
  useEffect(() => { const t = setTimeout(() => setSlow(true), 8000); return () => clearTimeout(t) }, [])
  const repair = async () => {
    try {
      const dbs = (await indexedDB.databases?.()) || []
      await Promise.all(dbs.filter((d) => d.name?.startsWith('firestore/')).map((d) => new Promise((r) => { const q = indexedDB.deleteDatabase(d.name); q.onsuccess = q.onerror = q.onblocked = r })))
      Object.keys(localStorage).filter((k) => k.startsWith('mf:c:')).forEach((k) => localStorage.removeItem(k))
    } catch { /* noop */ }
    location.reload()
  }
  return <div className="login"><div style={{ textAlign: 'center' }}>
    <p className="muted">Cargando…</p>
    {slow && <div className="mt"><p className="muted sm">Está tardando más de lo normal. Cerrá otras pestañas de MetaFlash y probá:</p>
      <div className="row gap-s mt-s" style={{ justifyContent: 'center' }}><button className="btn" onClick={() => location.reload()}>Reintentar</button><button className="btn primary" onClick={repair}>Reparar y recargar</button></div></div>}
  </div></div>
}

export default function App() {
  const { user, view, logout, loading, noProfile, authUser, profileError } = useStore()
  const { parts } = useRoute()
  const [menu, setMenu] = useState(false)
  const [q, setQ] = useState('')
  const [showClients, setShowClients] = useState(false)
  if (loading) return <Loading />
  if (noProfile) return <div className="login"><div className="login-card"><h2>Tu cuenta no tiene acceso</h2><p className="muted">Pedile a Bull Partners que te habilite.</p><p className="muted sm mt-s">Cuenta: {authUser?.email}<br />ID: {authUser?.uid}{profileError && <><br />Error: {profileError}</>}</p><button className="btn mt" onClick={logout}>Salir</button></div></div>
  if (!user) return <Login />

  const staff = user.role !== 'client'
  let [page, id] = parts
  if (lastBg === null && !MODAL_BG[page]) lastBg = parts.join('/')
  let modal = null
  if (MODAL_BG[page]) {
    const close = () => (window.history.length > 1 ? window.history.back() : go('#/'))
    if (page === 'task') modal = <TaskModal key={id} taskId={id} onClose={close} />
    if (page === 'deliverable') modal = <DeliverableModal key={id} id={id} onClose={close} />
    if (page === 'report') modal = <ReportModal key={id} id={id} onClose={close} />
    // Detrás del modal se mantiene la página donde estabas.
    ;[page, id] = (lastBg || (staff ? MODAL_BG[page] : '')).split('/')
  } else {
    lastBg = parts.join('/')
  }
  page = page || ''
  const nav = staff ? STAFF_NAV.filter(([k]) => k !== 'finance' || user.role === 'admin') : CLIENT_NAV
  const unread = view.notifications.filter((n) => !n.read).length
  const pendingApprovals = view.deliverables.filter((d) => d.status === (staff ? 'cambios' : 'aprobacion')).length
  const unreadReports = !staff ? view.reports.filter((r) => !r.readAt).length : 0

  let body
  if (page === '' || (page === 'overview' && staff)) body = staff ? <OverviewPage /> : <ClientHome />
  else if (page === 'clients' && staff) body = id ? <ClientDetail key={id} id={id} /> : <ClientsPage />
  else if (page === 'tasks' && staff) body = <TasksPage />
  else if (page === 'calendar' && staff) body = <TasksPage key="cal" />
  else if (page === 'approvals') body = <ApprovalsPage />
  else if (page === 'calendar') body = <CalendarPage />
  else if (page === 'reports') body = <ReportsPage />
  else if (page === 'analysis' && staff) body = <AnalysisPage />
  else if (page === 'files') body = <FilesPage />
  else if (page === 'sales') body = <SalesPage />
  else if (page === 'finance' && user.role === 'admin') body = <FinancePage />
  else if ((page === 'settings' || page === 'workflows' || page === 'team') && user.role === 'admin') body = <SettingsPage />
  else if (page === 'notifications') body = <NotificationsPage />
  else body = staff ? <OverviewPage /> : <ClientHome />

  const badge = (k) => (k === 'approvals' ? pendingApprovals : k === 'reports' ? unreadReports : 0)

  return (
    <div className={'shell' + (staff ? '' : ' client')}>
      <aside className={'side' + (menu ? ' open' : '')} onClick={() => setMenu(false)}>
        <div className="brand"><span className="brand-mark">⚡</span><div><b>MetaFlash</b><small>{staff ? 'Bull Partners' : view.clients[0]?.name}</small></div></div>
        <nav>
          {nav.map(([k, icon, label]) => (
            <a key={k} href={`#/${k}`} className={page === k ? 'on' : ''}><span className="nav-i"><Icon n={icon} /></span>{label}{badge(k) > 0 && <span className="count">{badge(k)}</span>}</a>
          ))}
        </nav>
        {staff && view.clients.length > 0 && <div className="side-clients">
          <button className="side-toggle" onClick={(e) => { e.stopPropagation(); setShowClients(!showClients) }}><span>{showClients ? '▾' : '▸'}</span>Clientes<span className="muted">{view.clients.filter((c) => c.status !== 'finalizado').length}</span></button>
          {showClients && view.clients.length > 6 && <input className="side-search" placeholder="Buscar cliente…" value={q} onClick={(e) => e.stopPropagation()} onChange={(e) => setQ(e.target.value)} />}
          {showClients && view.clients.filter((c) => c.status !== 'finalizado' && (!q || (c.name || '').toLowerCase().includes(q.toLowerCase()))).sort((a, b) => (a.name || '').localeCompare(b.name || '')).map((c) => (
            <a key={c.id} href={`#/clients/${c.id}`} className={page === 'clients' && parts[1] === c.id ? 'on' : ''} title={c.name}>
              <span className="ads-dot" style={{ background: ADS_DOT[c.adsStatus || 'prelaunch'] }} /><span className="ellip">{c.name}</span>
            </a>))}
        </div>}
        {user.role === 'admin' && <nav className="side-settings"><a href="#/settings" className={page === 'settings' ? 'on' : ''}><span className="nav-i"><Icon n="gear" /></span>Ajustes</a></nav>}
        <div className="side-foot">
          <div className="row gap-s"><Avatar user={user} size={30} /><div className="grow"><b className="sm">{user.name}</b><small className="muted">{user.role === 'admin' ? 'Administrador' : user.role === 'team' ? 'Equipo' : 'Cliente'}</small></div></div>
          <div className="row gap-s mt-s">
            <button className="btn ghost sm" onClick={logout}>Salir</button>
          </div>
          <div>
            <ThemeToggle />
          </div>
        </div>
      </aside>
      <div className="main">
        <header className="top">
          <button className="icon-btn burger" onClick={() => setMenu(true)}>☰</button>
          <span className="grow" />
          <a href="#/notifications" className="bell" aria-label="Notificaciones">🔔{unread > 0 && <span className="count">{unread}</span>}</a>
        </header>
        <main className="content"><PageBoundary key={page + '/' + (id || '')}>{body}</PageBoundary></main>
      </div>
      {!staff && (
        <nav className="bottom-nav">
          {CLIENT_NAV.slice(0, 4).map(([k, icon, label]) => <a key={k} href={`#/${k}`} className={page === k ? 'on' : ''}><span><Icon n={icon} /></span>{label}{badge(k) > 0 && <i className="count">{badge(k)}</i>}</a>)}
        </nav>
      )}
      {modal}
    </div>
  )
}
