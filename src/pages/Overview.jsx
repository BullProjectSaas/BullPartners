import { useEffect, useState } from 'react'
import { doc, updateDoc } from 'firebase/firestore'
import { fs } from '../firebase.js'
import { getPendingSecret, deletePendingSecret, useStore, sheetApi, fmtMoney, getIntegration, adminApi } from '../store.jsx'
import { computeSummary } from '../salesMath.js'
import { Empty, go } from '../ui.jsx'
import { TaskRow } from './Tasks.jsx'
const greet = () => { const h = new Date().getHours(); return h < 13 ? 'Buen día' : h < 20 ? 'Buenas tardes' : 'Buenas noches' }

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const RANGES = [['yesterday', 'Ayer'], ['7', 'Últimos 7 días'], ['30', 'Últimos 30 días'], ['month', 'Este mes']]
function rangeOf(k) {
  const t = new Date()
  if (k === 'yesterday') { const y = new Date(t); y.setDate(t.getDate() - 1); return { since: ymd(y), until: ymd(y) } }
  if (k === 'month') return { since: ymd(new Date(t.getFullYear(), t.getMonth(), 1)), until: ymd(t) }
  const a = new Date(t); a.setDate(t.getDate() - Number(k) + 1)
  return { since: ymd(a), until: ymd(t) }
}
const roasTxt = (v) => (v == null ? '—' : v.toFixed(1).replace('.', ',') + 'x')
const daysTxt = (v) => (v == null ? '—' : v < 1 ? 'mismo día' : Math.round(v) + (Math.round(v) === 1 ? ' día' : ' días'))

/* Carga y calcula los datos de un cliente para el rango. */
async function loadClient(client, range, stale) {
  const q = { since: range.since, until: range.until }
  const off = new Set(client.excludedCampaigns || [])
  const isOn = (c) => !off.has(c || '')
  const o = stale ? { stale: true } : undefined
  const [rows, spend] = await Promise.all([
    sheetApi(client, { action: 'rows', ...q }, o),
    sheetApi(client, { action: 'spend', ...q }, o).catch((e) => ({ hasSpend: false, error: e.message })),
  ])
  if (stale && (!rows || !spend)) return null
  const sum = computeSummary(
    (rows.rows || []).filter((r) => isOn(r.campaign)),
    spend.hasSpend ? { ...spend, rows: (spend.rows || []).filter((r) => isOn(r.campaign_name)), daily: (spend.daily || []).filter((d) => isOn(d.campaign_name)) } : spend,
    range.since, range.until,
    (client.manualSales || []).filter((m) => isOn(m.campaign || '')),
  )
  // costo por lead por día (para la tendencia)
  const byDay = {}
  for (const d of sum.daily) { const x = (byDay[d.date] ||= { spend: 0, leads: 0 }); x.spend += d.spend; x.leads += d.metaLeads != null ? d.metaLeads : d.leads }
  const days = []
  for (let x = new Date(range.since + 'T12:00:00'); ymd(x) <= range.until; x.setDate(x.getDate() + 1)) {
    const k = ymd(x), v = byDay[k] || { spend: 0, leads: 0 }
    days.push({ date: k, spend: v.spend, leads: v.leads, cpl: v.leads ? v.spend / v.leads : null })
  }
  return { sum, days }
}

/* Estado de campañas desde Meta (activas / pausadas), respetando las campañas excluidas. */
async function loadCampaigns(client, account) {
  if (!account) return null
  const r = await sheetApi(client, { action: 'meta', path: `act_${account}/campaigns?fields=name,effective_status&limit=200` })
  const off = new Set(client.excludedCampaigns || [])
  const list = (r.data || []).filter((c) => !off.has(c.name))
  return { active: list.filter((c) => c.effective_status === 'ACTIVE').length, total: list.length }
}

function Trend({ days }) {
  const [hover, setHover] = useState(null)
  const pts = days.filter((d) => d.cpl != null)
  if (pts.length < 2) return <span className="muted sm">sin datos</span>
  const w = 76, h = 26, vals = pts.map((d) => d.cpl), mn = Math.min(...vals), mx = Math.max(...vals), r = mx - mn || 1
  const xy = pts.map((d, i) => [3 + (i * (w - 6)) / (pts.length - 1), h - 4 - ((d.cpl - mn) / r) * (h - 8)])
  const n = Math.max(1, Math.floor(pts.length / 3))
  const avg = (a) => a.reduce((s, d) => s + d.cpl, 0) / a.length
  const first = avg(pts.slice(0, n)), last = avg(pts.slice(-n)), ch = (last - first) / first
  const good = ch <= 0
  const hp = hover != null ? pts[hover] : null
  return (
    <div className="trend" onMouseLeave={() => setHover(null)}>
      <svg width={w} height={h}>
        <polyline fill="none" stroke="var(--muted)" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" points={xy.map((p) => p.join(',')).join(' ')} />
        <circle cx={xy[xy.length - 1][0]} cy={xy[xy.length - 1][1]} r="3.5" fill={good ? '#16A34A' : '#DC2626'} stroke="var(--panel)" strokeWidth="2" />
        {hp && <circle cx={xy[hover][0]} cy={xy[hover][1]} r="3" fill="var(--text)" />}
        {xy.map((p, i) => <rect key={i} x={p[0] - (w / pts.length) / 2} y="0" width={w / pts.length} height={h} fill="transparent" onMouseEnter={() => setHover(i)} onClick={(e) => { e.stopPropagation(); setHover(hover === i ? null : i) }} />)}
      </svg>
      <small className={good ? 'pos' : 'neg'}>{good ? '▼' : '▲'} {Math.abs(Math.round(ch * 100))}%</small>
      {hp && <div className="tip trend-tip"><b>{new Date(hp.date + 'T12:00:00').toLocaleDateString('es-AR', { weekday: 'short', day: 'numeric', month: 'short' })}</b><div>Costo por lead <span>{fmtMoney(hp.cpl)}</span></div><div className="muted">{hp.leads} leads · {fmtMoney(hp.spend)}</div></div>}
    </div>
  )
}

/* ---------- Inicio del dueño: solo lo importante ---------- */
const paidOf = (c) => (c.payments || []).reduce((s, p) => s + (Number(p.amount) || 0), 0)
const todayStr = () => ymd(new Date())
const daysAgo = (d) => Math.round((new Date(todayStr() + 'T12:00:00') - new Date(d + 'T12:00:00')) / 86400000)
function cplChange(days) {
  const pts = (days || []).filter((d) => d.cpl != null)
  if (pts.length < 4) return null
  const n = Math.max(1, Math.floor(pts.length / 3)), avg = (a) => a.reduce((s, d) => s + d.cpl, 0) / a.length
  const first = avg(pts.slice(0, n)), last = avg(pts.slice(-n))
  return first ? (last - first) / first : null
}

export default function OverviewPage() {
  const { view, user } = useStore()
  usePrewarmMetrics()
  const admin = user.role === 'admin'
  const clients = view.clients.filter((c) => c.status !== 'finalizado')
  const t0 = todayStr()
  const mk = t0.slice(0, 7)

  // Finanzas del mes (solo administradores)
  const charges = view.charges || []
  const recurring = (view.billing || []).filter((b) => Number(b.amount) > 0 && clients.some((c) => c.id === b.clientId && c.status === 'activo')).reduce((s, b) => s + Number(b.amount), 0)
  const collected = charges.flatMap((c) => c.payments || []).filter((p) => (p.date || '').startsWith(mk)).reduce((s, p) => s + Number(p.amount), 0)
  const lateCharges = charges.filter((c) => c.due < t0 && c.amount - paidOf(c) > 0)
  const lateAmount = lateCharges.reduce((s, c) => s + c.amount - paidOf(c), 0)

  // Anuncios: últimos 7 días, de lo ya precargado
  const snaps = clients.map((c) => ({ c, m: c.metrics?.['7'] })).filter((x) => x.m?.total)
  const A = snaps.reduce((a, { m }) => ({ spend: a.spend + (m.total.spend || 0), leads: a.leads + (m.total.leads || 0), sales: a.sales + (m.total.sales || 0), revenue: a.revenue + (m.total.revenue || 0) }), { spend: 0, leads: 0, sales: 0, revenue: 0 })
  const running = clients.filter((c) => c.adsStatus === 'running').length

  // Qué requiere atención hoy
  const clientIds = new Set(view.users.filter((u) => u.role === 'client').map((u) => u.id))
  const cname = (id) => view.clients.find((c) => c.id === id)?.name || '—'
  const items = []
  if (admin) for (const ch of lateCharges.sort((a, b) => a.due.localeCompare(b.due))) items.push({ w: 100 + daysAgo(ch.due), icon: '💸', color: '#DC2626', text: <><b>{cname(ch.clientId)}</b> debe {fmtMoney(ch.amount - paidOf(ch))} · vencido hace {daysAgo(ch.due)} días</>, go: '#/finance' })
  for (const d of view.deliverables.filter((x) => x.status === 'cambios')) items.push({ w: 80, icon: '✏️', color: '#D97706', text: <><b>{cname(d.clientId)}</b> pidió cambios en “{d.title}”</>, go: `#/deliverable/${d.id}` })
  const lateByClient = {}
  for (const t of view.tasks) if (t.status !== 'completada' && !t.locked && t.due && t.due < t0) (lateByClient[t.clientId] ||= []).push(t)
  for (const [cid, list] of Object.entries(lateByClient)) items.push({ w: 60 + list.length, icon: '⏰', color: '#DC2626', text: <><b>{cname(cid)}</b>: {list.length} tarea{list.length > 1 ? 's' : ''} vencida{list.length > 1 ? 's' : ''}</>, go: `#/clients/${cid}` })
  for (const { c, m } of snaps) {
    const ch = cplChange(m.days)
    if (ch != null && ch > 0.3) items.push({ w: 50 + ch * 10, icon: '📈', color: '#D97706', text: <><b>{c.name}</b>: el costo por lead subió {Math.round(ch * 100)}% en la semana</>, go: `#/sales?client=${c.id}` })
  }
  for (const c of clients.filter((x) => x.adsStatus === 'paused' && x.status === 'activo')) items.push({ w: 40, icon: '⏸', color: '#D97706', text: <><b>{c.name}</b> tiene la campaña pausada</>, go: `#/clients/${c.id}` })
  const since3 = new Date(Date.now() - 3 * 86400000).toISOString()
  const msgs = view.comments.filter((m) => clientIds.has(m.by) && m.at > since3 && !/^(✅|✏️)/.test(m.text || '')).sort((a, b) => b.at.localeCompare(a.at))
  const seen = new Set()
  for (const m of msgs) { if (seen.has(m.clientId)) continue; seen.add(m.clientId); items.push({ w: 30, icon: '💬', color: '#2563EB', text: <><b>{cname(m.clientId)}</b>: “{m.text.slice(0, 70)}{m.text.length > 70 ? '…' : ''}”</>, go: `#/${m.targetType}/${m.targetId}` }) }
  items.sort((a, b) => b.w - a.w)

  const mine = view.tasks.filter((t) => t.assigneeId === user.id && t.status !== 'completada' && !t.locked && t.due && t.due <= t0).sort((a, b) => a.due.localeCompare(b.due))
  const waiting = view.deliverables.filter((d) => d.status === 'aprobacion').length

  return (
    <div>
      <div className="page-h"><div><h1>{greet()}, {user.name.split(' ')[0]}</h1><p className="muted">Lo importante de hoy, en una mirada.</p></div></div>

      <div className="kpis mb">
        {admin && <div className="kpi click" onClick={() => go('#/finance')}><span>Ingreso mensual (abonos)</span><b>{fmtMoney(recurring)}</b><small className="muted">cobrado este mes: {fmtMoney(collected)}</small></div>}
        {admin && <div className="kpi click" onClick={() => go('#/finance')}><span>Vencido sin cobrar</span><b className={lateAmount ? 'neg' : ''}>{fmtMoney(lateAmount)}</b><small className="muted">{lateCharges.length ? `${lateCharges.length} cobro${lateCharges.length > 1 ? 's' : ''}` : 'todo al día 👌'}</small></div>}
        <div className="kpi click" onClick={() => go('#/clients')}><span>Clientes activos</span><b>{clients.filter((c) => c.status === 'activo').length}</b><small className="muted">{running} con anuncios circulando</small></div>
        <div className="kpi click" onClick={() => go('#/clients?tab=metrics')}><span>Inversión · 7 días</span><b>{fmtMoney(A.spend)}</b><small className="muted">{A.leads} leads · {A.leads ? fmtMoney(A.spend / A.leads) : '—'} c/u</small></div>
        <div className="kpi click" onClick={() => go('#/clients?tab=metrics')}><span>Ventas · 7 días</span><b>{A.sales}</b><small className="muted">{fmtMoney(A.revenue)} · ROAS {A.spend ? (A.revenue / A.spend).toFixed(1).replace('.', ',') + 'x' : '—'}</small></div>
      </div>

      <div className="grid2">
        <div className="card">
          <div className="row between mb"><h3 style={{ margin: 0 }}>Requiere tu atención</h3><small className="muted">{items.length || ''}</small></div>
          {items.length ? items.slice(0, 10).map((it, i) => (
            <a key={i} href={it.go} className="att-row"><span className="att-i" style={{ background: it.color + '14', color: it.color }}>{it.icon}</span><span className="grow">{it.text}</span><span className="muted">›</span></a>
          )) : <p className="muted">Nada urgente. Todo en orden 👌</p>}
          {items.length > 10 && <p className="muted sm mt-s">y {items.length - 10} más.</p>}
        </div>
        <div className="card">
          <div className="row between mb"><h3 style={{ margin: 0 }}>Tus tareas de hoy</h3><a className="link sm" href="#/tasks">Ver todas</a></div>
          {mine.length ? mine.slice(0, 8).map((t) => <TaskRow key={t.id} t={t} />) : <p className="muted">No tenés tareas para hoy.</p>}
          {waiting > 0 && <a href="#/approvals" className="att-row mt"><span className="att-i" style={{ background: '#7C3AED14', color: '#7C3AED' }}>🖼</span><span className="grow">{waiting} pieza{waiting > 1 ? 's' : ''} esperando aprobación del cliente</span><span className="muted">›</span></a>}
        </div>
      </div>
    </div>
  )
}

/* ---------- Métricas precargadas ----------
   Lo último calculado de cada cliente se guarda en su ficha (compartido por todo el equipo),
   así al entrar se ve todo al instante. Solo se vuelve a pedir a la planilla/Meta si tiene más de 1 hora. */
const FRESH_MS = 60 * 60 * 1000
const running = {}
function refreshMetrics(c, rk, force) {
  const snap = c.metrics?.[rk]
  if (!c.salesUrl || running[c.id + rk]) return running[c.id + rk]
  if (!force && snap?.at && Date.now() - new Date(snap.at).getTime() < FRESH_MS) return null
  const range = rangeOf(rk)
  const acc = c.adAccountId
    ? Promise.resolve(c.adAccountId)
    : getIntegration().then((integ) => adminApi(integ, { action: 'config', client: c.salesKey })).then((r) => r.config?.adAccountId).catch(() => null)
  const job = Promise.all([
    loadClient(c, range),
    acc.then((a) => loadCampaigns(c, a)).catch(() => null),
  ]).then(([r, camps]) => {
    const out = { total: r.sum.total, days: r.days, camps: camps || { unknown: true }, at: new Date().toISOString() }
    // Se guarda para todos (solo los administradores pueden escribir la ficha; si no, queda en este navegador).
    updateDoc(doc(fs, 'clients', c.id), { [`metrics.${rk}`]: JSON.parse(JSON.stringify(out)) }).catch(() => {})
    return out
  }).finally(() => { delete running[c.id + rk] })
  running[c.id + rk] = job
  return job
}
/* Al abrir la app se calienta en segundo plano la vista por defecto (últimos 7 días). */
const retried = new Set()
export function usePrewarmMetrics() {
  const { view, user } = useStore()
  useEffect(() => {
    if (user?.role !== 'admin') return
    // Clientes con planilla cargada pero todavía sin preparar: se intenta conectar solos (una vez por sesión).
    for (const c of view.clients) {
      const pc = c.pendingConn
      if (!pc?.sheet || c.salesUrl || retried.has(c.id)) continue
      retried.add(c.id)
      getIntegration().then(async (integ) => {
        const sec = await getPendingSecret(c.salesKey).catch(() => null)
        await adminApi(integ, { action: 'register', client: c.salesKey, sheet: pc.sheet, sheetName: pc.sheetName || 'Leads', pixel: pc.pixel || '', capi: sec?.capi || '', account: pc.account || '', currency: pc.currency || '' })
        await updateDoc(doc(fs, 'clients', c.id), { salesUrl: integ.url, pendingConn: null, adAccountId: pc.account || c.adAccountId || null })
        if (sec?.capi) deletePendingSecret(c.salesKey).catch(() => {})
      }).catch(() => {})
    }
    const t = setTimeout(() => view.clients.filter((c) => c.status !== 'finalizado').forEach((c) => refreshMetrics(c, '7')?.catch(() => {})), 1500)
    return () => clearTimeout(t)
  }, [view.clients.length, user?.role]) // eslint-disable-line
}
const agoTxt = (iso) => { const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000); return m < 1 ? 'recién' : m < 60 ? `hace ${m} min` : `hace ${Math.round(m / 60)} h` }

export function MetricsOverview() {
  const { view } = useStore()
  const [rk, setRk] = useState('7')
  const [live, setLive] = useState({}) // resultados recién calculados en esta pestaña
  const [busy, setBusy] = useState({})
  const [errs, setErrs] = useState({})
  const clients = view.clients.filter((c) => c.status !== 'finalizado')
  const data = {}
  for (const c of clients) {
    if (!c.salesUrl) { data[c.id] = { none: true }; continue }
    const snap = live[c.id + rk] || c.metrics?.[rk]
    data[c.id] = snap ? { sum: { total: snap.total }, days: snap.days, camps: snap.camps, at: snap.at, updating: busy[c.id + rk] } : { error: errs[c.id + rk], updating: busy[c.id + rk] }
  }
  const order = (c) => (data[c.id]?.none ? -1 : data[c.id]?.sum?.total?.spend || 0)
  const sorted = [...clients].sort((a, b) => order(b) - order(a) || a.name.localeCompare(b.name))
  const run = (force) => {
    for (const c of clients) {
      const job = refreshMetrics(c, rk, force)
      if (!job) continue
      setBusy((p) => ({ ...p, [c.id + rk]: true }))
      job.then((out) => setLive((p) => ({ ...p, [c.id + rk]: out })), (e) => setErrs((p) => ({ ...p, [c.id + rk]: e.message })))
        .finally(() => setBusy((p) => ({ ...p, [c.id + rk]: false })))
    }
  }
  useEffect(() => { run(false) }, [rk, clients.map((c) => c.id + c.salesUrl).join()]) // eslint-disable-line
  const anyBusy = Object.entries(busy).some(([k, v]) => v && k.endsWith(rk))
  const oldest = clients.map((c) => data[c.id]?.at).filter(Boolean).sort()[0]

  const loaded = clients.map((c) => data[c.id]?.sum).filter(Boolean)
  const T = loaded.reduce((a, s) => ({ spend: a.spend + (s.total.spend || 0), leads: a.leads + s.total.leads, sales: a.sales + s.total.sales, revenue: a.revenue + s.total.revenue }), { spend: 0, leads: 0, sales: 0, revenue: 0 })

  return (
    <div>
      <div className="row mb gap-s" style={{ justifyContent: 'flex-end' }}>
        <small className="muted">{anyBusy ? 'Actualizando…' : oldest ? `Actualizado ${agoTxt(oldest)}` : ''}</small>
        <button className="btn ghost sm" disabled={anyBusy} onClick={() => run(true)}>↻ Actualizar</button>
        <div className="seg">{RANGES.map(([k, l]) => <button key={k} className={rk === k ? 'on' : ''} onClick={() => setRk(k)}>{l}</button>)}</div>
      </div>

      <div className="kpis mb">
        <div className="kpi"><span>Inversión total</span><b>{fmtMoney(T.spend)}</b></div>
        <div className="kpi"><span>Leads</span><b>{T.leads}</b></div>
        <div className="kpi"><span>Costo por lead</span><b>{T.leads ? fmtMoney(T.spend / T.leads) : '—'}</b></div>
        <div className="kpi"><span>Ventas</span><b>{T.sales}</b></div>
        <div className="kpi"><span>Facturación</span><b>{fmtMoney(T.revenue)}</b></div>
        <div className="kpi"><span>ROAS</span><b className={T.spend ? (T.revenue / T.spend >= 1 ? 'pos' : 'neg') : ''}>{T.spend ? roasTxt(T.revenue / T.spend) : '—'}</b></div>
      </div>
      {loaded.length < clients.filter((c) => c.salesUrl).length && <p className="muted sm mb">Cargando {clients.filter((c) => c.salesUrl).length - loaded.length} clientes…</p>}

      {clients.length ? (
        <div className="card flush ov-wrap">
          <table className="ov">
            <thead><tr><th>Cliente</th><th className="l">Campañas</th><th>Inversión</th><th>Leads</th><th>CPL</th><th>Calificados</th><th>Ventas</th><th>Facturación</th><th>ROAS</th><th>Días a venta</th><th>Tendencia CPL</th></tr></thead>
            <tbody>
              {sorted.map((c) => {
                const d = data[c.id] || {}
                const t = d.sum?.total
                const camps = d.camps
                const warn = camps?.active && t && (t.spend || 0) > 0 && t.leads === 0
                return (
                  <tr key={c.id} onClick={() => go(`#/sales?client=${c.id}`)}>
                    <td><div className="cli"><span className="logo-c xs2">{c.name[0]}</span><b>{c.name}</b>
                      {(c.adAccountId || c.pendingConn?.account) && <a className="ads-link" href={`https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${String(c.adAccountId || c.pendingConn.account).replace(/^act_/, '')}`} target="_blank" rel="noopener noreferrer" title="Abrir su Administrador de anuncios" onClick={(e) => e.stopPropagation()}>Ads ↗</a>}
                    </div></td>
                    <td className="l">
                      {d.none ? <span className="pill blue"><i />Pre-lanzamiento</span>
                        : !camps ? <span className="muted sm">…</span>
                          : camps.unknown ? <span className="muted sm">—</span>
                          : warn ? <span className="pill warn"><i />Circulando · sin leads</span>
                            : camps.active ? <span className="pill on" title={`${camps.active} campaña(s) activa(s)`}><i />Anuncios circulando</span>
                              : (camps.total ? <span className="pill warn"><i />Campaña pausada</span> : <span className="pill blue"><i />Pre-lanzamiento</span>)}
                    </td>
                    {d.error ? <td colSpan="9" className="neg sm">{d.error}</td>
                      : !t ? <td colSpan="9" className="muted sm">{d.none ? 'Conectá su planilla en Editar cliente' : 'Cargando…'}</td>
                        : <>
                          <td>{t.spend ? fmtMoney(t.spend) : '—'}</td>
                          <td>{t.leads || '—'}</td>
                          <td>{t.cpl != null ? fmtMoney(t.cpl) : '—'}</td>
                          <td title={c.qualifyLabel || 'Lead calificado'}>{t.qualified || '—'}</td>
                          <td>{t.sales || '—'}</td>
                          <td>{t.revenue ? fmtMoney(t.revenue) : '—'}</td>
                          <td className={t.roas == null ? '' : t.roas >= 1 ? 'pos' : 'neg'}>{roasTxt(t.roas)}</td>
                          <td>{daysTxt(t.avgDays)}</td>
                          <td><Trend days={d.days || []} /></td>
                        </>}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : <div className="card"><Empty title="Todavía no hay clientes" /></div>}
      <p className="muted sm mt-s">Tendencia: compara el costo por lead de los primeros días con el de los últimos. <span className="pos">▼ Baja = mejora</span> · <span className="neg">▲ Sube = empeora</span>.</p>
    </div>
  )
}
