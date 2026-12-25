import { useEffect, useState } from 'react'
import { ADS_STATUS } from '../adsStatus.jsx'
import { useStore, getIntegration, adminApi, getPendingSecret } from '../store.jsx'
import { Avatar, Badge, Empty, Progress as Bar, go, today } from '../ui.jsx'

/* Conexiones de cada cliente (planilla, píxel, cuenta publicitaria, token CAPI). Se consulta al script una vez por sesión. */
const CONN_LS = 'mf:conn'
let connMem = null
const connLoad = () => { if (!connMem) { try { connMem = JSON.parse(localStorage.getItem(CONN_LS) || '{}') } catch { connMem = {} } } return connMem }
const asked = new Set()
function useConnections(clients, admin) {
  const [, bump] = useState(0)
  useEffect(() => {
    if (!admin) return
    const todo = clients.filter((c) => c.salesUrl && c.salesKey && !asked.has(c.id))
    if (!todo.length) return
    todo.forEach((c) => asked.add(c.id))
    getIntegration().then((integ) => Promise.all(todo.map((c) => adminApi(integ, { action: 'config', client: c.salesKey }).then((r) => {
      const m = connLoad(); m[c.id] = { pixel: !!r.config?.pixelId, account: !!r.config?.adAccountId, token: !!r.config?.hasCapiToken }
      try { localStorage.setItem(CONN_LS, JSON.stringify(m)) } catch { /* sin almacenamiento */ }
      bump((n) => n + 1)
    }).catch(() => {})))).catch(() => {})
  }, [clients.map((c) => c.id + (c.salesUrl ? 1 : 0)).join(), admin]) // eslint-disable-line
  // Clientes sin planilla conectada todavía: el token queda guardado aparte hasta conectarla.
  useEffect(() => {
    if (!admin) return
    const todo = clients.filter((c) => !c.salesUrl && c.salesKey && !asked.has('p' + c.id))
    todo.forEach((c) => {
      asked.add('p' + c.id)
      getPendingSecret(c.salesKey).then((sec) => {
        const m = connLoad(); m['p' + c.id] = { token: !!sec?.capi }
        try { localStorage.setItem(CONN_LS, JSON.stringify(m)) } catch { /* sin almacenamiento */ }
        bump((n) => n + 1)
      }).catch(() => {})
    })
  }, [clients.map((c) => c.id + (c.salesUrl ? 1 : 0)).join(), admin]) // eslint-disable-line
  return (c) => {
    const k = (c.salesUrl ? connLoad()[c.id] : connLoad()['p' + c.id]) || {}, pc = c.pendingConn || {}
    const pixel = !!(k.pixel || (!c.salesUrl && pc.pixel)), account = !!(k.account || c.adAccountId || pc.account)
    return [
      ['Planilla de leads', c.salesUrl ? true : pc.sheet ? 'half' : false, c.salesUrl ? 'Conectada' : pc.sheet ? 'Cargada, pero todavía no se pudo conectar: revisá que tenga la hoja "Leads" y la columna "Ref"' : 'Sin conectar'],
      ['Píxel', pixel, pixel ? 'Cargado' : 'Falta el ID del píxel'],
      ['Cuenta publicitaria', account, account ? 'Vinculada' : 'Sin cuenta publicitaria'],
      ['Token de conversiones (CAPI)', !!k.token, k.token ? 'Cargado' : 'Falta el token'],
    ]
  }
}
function ConnBars({ items }) {
  const ok = items.every((x) => x[1] === true)
  return (
    <span className="conn" title={items.map(([l, v, t]) => `${v === true ? '✓' : v ? '◐' : '✗'} ${l}: ${t}`).join('\n')}>
      {items.map(([l, v]) => <i key={l} className={v === true ? 'on' : v ? 'half' : ''} />)}
      {ok ? <small style={{ color: '#16A34A' }}>Todo OK</small> : <small className="muted">{items.filter((x) => x[1] === true).length}/4</small>}
    </span>
  )
}

function Alerts({ icon, color, title, items, onSeen }) {
  const [pos, setPos] = useState(null)
  const toggle = (e) => {
    if (pos) return setPos(null)
    const r = e.currentTarget.getBoundingClientRect(), w = Math.min(380, window.innerWidth - 24)
    const left = Math.max(12, Math.min(r.right - w, window.innerWidth - w - 12))
    const below = window.innerHeight - r.bottom > 320
    setPos({ left, w, ...(below ? { top: r.bottom + 6 } : { bottom: window.innerHeight - r.top + 6 }) })
  }
  useEffect(() => { if (!pos) return; const close = () => setPos(null); window.addEventListener('scroll', close, true); window.addEventListener('resize', close); return () => { window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close) } }, [pos])
  return (
    <span className="alrt">
      <button className="alrt-btn" style={{ borderColor: color + '55', background: color + '14' }} onClick={toggle} title={title}>
        <span>{icon}</span><b style={{ color }}>{items.length}</b>
      </button>
      {pos && <>
        <div className="alrt-bg" onClick={() => setPos(null)} />
        <div className="alrt-pop" style={{ left: pos.left, width: pos.w, top: pos.top, bottom: pos.bottom }}>
          <div className="alrt-head"><b>{icon} {title}</b><button className="link sm" onClick={() => { onSeen(items.map((x) => x.id)); setPos(null) }}>✓ Marcar todo leído</button></div>
          <div className="alrt-list">
            {items.map((x) => (
              <div key={x.id} className="alrt-item">
                <a href={x.link} onClick={() => onSeen([x.id])} title={x.text}>{x.text}</a>
                <button className="alrt-ok" title="Marcar como leído" onClick={() => onSeen([x.id])}>✓</button>
              </div>
            ))}
          </div>
        </div>
      </>}
    </span>
  )
}

const daysSince = (iso) => (iso ? Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000)) : null)

/* Estado de cada flujo aplicado: bloque actual, avance, responsables, vencidas. */
export function flowStates(tasks, clients) {
  const flows = {}
  for (const t of tasks) if (t.flowId) (flows[t.flowId] ||= { flowId: t.flowId, name: t.flowName, workflowId: t.workflowId, clientId: t.clientId, tasks: [] }).tasks.push(t)
  return Object.values(flows).filter((f) => clients.some((c) => c.id === f.clientId)).map((f) => {
    const blocks = {}
    for (const t of f.tasks) (blocks[t.blockIndex] ||= { index: t.blockIndex, name: t.blockName, tasks: [] }).tasks.push(t)
    const list = Object.values(blocks).sort((a, b) => a.index - b.index)
    const isDone = (b) => b.tasks.every((t) => t.status === 'completada')
    const current = list.find((b) => !isDone(b) && !b.tasks.some((t) => t.locked)) || null
    const doneCount = list.filter(isDone).length
    const open = current ? current.tasks.filter((t) => t.status !== 'completada') : []
    const since = current ? current.tasks.map((t) => t.activatedAt || t.createdAt).sort()[0] : null
    return {
      ...f, blocks: list, current, finished: !current && doneCount === list.length,
      step: current ? list.indexOf(current) + 1 : list.length, total: list.length,
      doneTasks: current ? current.tasks.length - open.length : 0, blockTasks: current ? current.tasks.length : 0,
      assignees: [...new Set(open.map((t) => t.assigneeId).filter(Boolean))],
      overdue: open.filter((t) => t.due && t.due < today()).length,
      days: daysSince(since), next: current ? list[list.indexOf(current) + 1] : null,
    }
  })
}

export default function ClientsStatus() {
  const { view, actions, user } = useStore()
  const clients = view.clients.filter((c) => c.status !== 'finalizado')
  const tasks = view.allTasks || view.tasks
  const states = flowStates(tasks, clients)
  const clientIds = new Set(view.users.filter((u) => u.role === 'client').map((u) => u.id))
  const conn = useConnections(clients, user.role === 'admin')
  const [seen, setSeen] = useState(() => { try { return new Set(JSON.parse(localStorage.getItem('mf:seen:' + user.id) || '[]')) } catch { return new Set() } })
  const markSeen = (ids) => setSeen((prev) => {
    const n = new Set([...prev, ...ids])
    try { localStorage.setItem('mf:seen:' + user.id, JSON.stringify([...n].slice(-2000))) } catch { /* sin almacenamiento */ }
    return n
  })
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString()
  const rows = clients.map((c) => {
    const open = tasks.filter((t) => t.clientId === c.id && !t.locked && t.status !== 'completada')
    const overdue = open.filter((t) => t.due && t.due < today()).length
    const flow = states.find((s) => s.clientId === c.id && s.current)
    const msgs = [...view.comments.filter((m) => m.clientId === c.id && clientIds.has(m.by) && m.at > weekAgo).map((m) => ({ ...m, link: `#/${m.targetType}/${m.targetId}` })),
      ...(view.news || []).filter((n) => n.clientId === c.id && clientIds.has(n.by) && n.at > weekAgo).map((n) => ({ ...n, link: `#/clients/${c.id}` }))].sort((a, b) => b.at.localeCompare(a.at))
    const delivs = view.deliverables.filter((d) => d.clientId === c.id && (d.status === 'cambios' || d.status === 'aprobacion'))
      .map((d) => ({ id: `d:${d.id}:${d.status}:${(d.history || []).length}`, text: (d.status === 'cambios' ? 'Pidió cambios: ' : 'Falta que apruebe: ') + d.title, link: `#/deliverable/${d.id}`, kind: d.status }))
      .filter((x) => !seen.has(x.id))
    const msgs2 = msgs.filter((m) => !seen.has('m:' + m.id)).map((m) => ({ ...m, id: 'm:' + m.id }))
    return { c, open, overdue, flow, msgs: msgs2, delivs }
  })
  const ads = (c) => c.adsStatus || 'prelaunch'
  // Avance del flujo de 0 a 1 (los que no tienen flujo en curso van al final).
  const prog = (r) => (r.flow ? (r.flow.step - 1 + (r.flow.blockTasks ? r.flow.doneTasks / r.flow.blockTasks : 0)) / r.flow.total : 2)
  const ADS_ORDER = { paused: 0, prelaunch: 1, running: 2 }
  const CRIT = {
    overdue: ['Vencidas', (a, b) => b.overdue - a.overdue],
    msgs: ['Avisos', (a, b) => (b.msgs.length + b.delivs.length) - (a.msgs.length + a.delivs.length)],
    flow: ['Avance del flujo', (a, b) => prog(a) - prog(b)],
    open: ['Tareas abiertas', (a, b) => b.open.length - a.open.length],
    ads: ['Estado de anuncios', (a, b) => ADS_ORDER[ads(a.c)] - ADS_ORDER[ads(b.c)]],
    name: ['Nombre', (a, b) => a.c.name.localeCompare(b.c.name)],
  }
  const [sortBy, setSortBy] = useState(() => { try { return JSON.parse(localStorage.getItem('mf:cssort')) || ['overdue', 'msgs'] } catch { return ['overdue', 'msgs'] } })
  const toggle = (k) => { const n = sortBy.includes(k) ? sortBy.filter((x) => x !== k) : [...sortBy, k]; setSortBy(n); try { localStorage.setItem('mf:cssort', JSON.stringify(n)) } catch { /* noop */ } }
  rows.sort((a, b) => { for (const k of sortBy) { const d = CRIT[k][1](a, b); if (d) return d } return a.c.name.localeCompare(b.c.name) })
  return (
    <div>
    <div className="row gap-s mb" style={{ flexWrap: 'wrap' }}>
      <small className="muted">Ordenar por:</small>
      {Object.entries(CRIT).map(([k, [label]]) => { const i = sortBy.indexOf(k); return (
        <button key={k} className={'btn sm' + (i >= 0 ? ' primary' : '')} onClick={() => toggle(k)}>{i >= 0 && sortBy.length > 1 ? `${i + 1}. ` : ''}{label}</button>) })}
    </div>
    <div className="card flush ov-wrap">
      <table className="ov">
        <thead><tr><th>Cliente</th><th className="l">Conexiones</th><th className="l">Anuncios</th><th className="l">En qué está</th><th>Vencidas</th><th className="l">Avisos</th></tr></thead>
        <tbody>
          {rows.map(({ c, open, overdue, flow, msgs, delivs }) => (
            <tr key={c.id} onClick={() => go(`#/clients/${c.id}`)}>
              <td><b>{c.name}</b></td>
              <td className="l"><ConnBars items={conn(c)} /></td>
              <td className="l" onClick={(e) => e.stopPropagation()}>
                {user.role === 'admin'
                  ? <select className="sm" value={ads(c)} style={{ color: ADS_STATUS[ads(c)].color, fontWeight: 600 }} onChange={(e) => actions.setAdsStatus(c.id, e.target.value, null)}>{Object.entries(ADS_STATUS).map(([k, s]) => <option key={k} value={k}>{s.icon} {s.label}</option>)}</select>
                  : <span style={{ color: ADS_STATUS[ads(c)].color }}>{ADS_STATUS[ads(c)].icon} {ADS_STATUS[ads(c)].label}</span>}
              </td>
              <td className="l">{!open.length ? <span className="pill on"><i />✓ Sin tareas asignadas</span>
                : open.length === 1 ? <span>{open[0].title}</span>
                : flow ? <div style={{ minWidth: 220 }}>
                    <div className="row between gap-s"><b className="sm">{flow.current.name}</b><small className="muted">{flow.doneTasks}/{flow.blockTasks} tareas</small></div>
                    <div className="row gap-s mt-s"><Bar value={((flow.step - 1) / flow.total) * 100} /><small className="muted" style={{ whiteSpace: 'nowrap' }}>Etapa {flow.step}/{flow.total}</small></div>
                  </div>
                : <span>{open.length} tareas abiertas</span>}</td>
              <td className={overdue ? 'neg' : ''}>{overdue || '—'}</td>
              <td className="l" onClick={(e) => e.stopPropagation()}>
                {!msgs.length && !delivs.length ? <span className="muted">—</span> : <span className="row gap-s">
                  {delivs.length > 0 && <Alerts icon="✏️" color={delivs.some((d) => d.kind === 'cambios') ? '#DC2626' : '#D97706'} title="Anuncios: cambios / por aprobar" items={delivs} onSeen={markSeen} />}
                  {msgs.length > 0 && <Alerts icon="💬" color="#2563EB" title="Comunicados del cliente (7 días)" items={msgs} onSeen={markSeen} />}
                </span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </div>
  )
}

export function ProgressView() {
  const { view } = useStore()
  const clients = view.clients.filter((c) => c.status !== 'finalizado')
  const states = flowStates(view.allTasks || [], clients)
  const flowNames = [...new Set(states.map((s) => s.name))]
  const [mode, setMode] = useState('board')
  const [flow, setFlow] = useState(flowNames[0] || '')
  const user = (id) => view.users.find((u) => u.id === id)
  const cname = (id) => view.clients.find((c) => c.id === id)?.name || '—'
  const withoutFlow = clients.filter((c) => !states.some((s) => s.clientId === c.id))

  if (!states.length) return <div className="card"><Empty icon="🧩" title="Todavía no hay flujos aplicados" text="Aplicá un flujo a tus clientes (al crearlos o desde su ficha) y acá vas a ver en qué bloque está cada uno." /></div>

  // Tablero: columnas = bloques del flujo elegido
  const fs = states.filter((s) => s.name === flow)
  const template = view.workflows?.find((w) => w.name === flow)
  const columns = (template?.blocks?.map((b) => b.name) || [...new Set(fs.flatMap((s) => s.blocks.map((b) => b.name)))])

  const Card = ({ s }) => (
    <div className="pg-card" onClick={() => go(`#/clients/${s.clientId}`)}>
      <div className="row between gap-s"><b>{cname(s.clientId)}</b>{s.overdue > 0 && <Badge color="#DC2626">{s.overdue} vencida{s.overdue > 1 ? 's' : ''}</Badge>}</div>
      <div className="row gap-s mt-s"><Bar value={s.blockTasks ? (s.doneTasks / s.blockTasks) * 100 : 100} /><small className="muted">{s.doneTasks}/{s.blockTasks}</small></div>
      <div className="row between mt-s">
        <span className="row gap-s">{s.assignees.slice(0, 4).map((id) => <Avatar key={id} user={user(id)} size={22} />)}{!s.assignees.length && <small className="muted">sin responsable</small>}</span>
        <small className={s.days > 14 ? 'neg' : 'muted'}>{s.days == null ? '' : s.days === 0 ? 'desde hoy' : `hace ${s.days} día${s.days === 1 ? '' : 's'}`}</small>
      </div>
    </div>
  )

  return (
    <div>
      <div className="toolbar">
        <div className="seg"><button className={mode === 'board' ? 'on' : ''} onClick={() => setMode('board')}>▦ Tablero</button><button className={mode === 'list' ? 'on' : ''} onClick={() => setMode('list')}>☰ Lista</button></div>
        {mode === 'board' && flowNames.length > 1 && <select value={flow} onChange={(e) => setFlow(e.target.value)}>{flowNames.map((n) => <option key={n}>{n}</option>)}</select>}
      </div>

      {mode === 'board' ? (
        <div className="pg-board">
          {columns.map((col, i) => {
            const here = fs.filter((s) => s.current?.name === col)
            return (
              <div key={col} className="kcol">
                <div className="kcol-h"><span className="row gap-s"><span className="wf-num sm">{i + 1}</span><b className="sm">{col}</b></span><span className="muted sm">{here.length}</span></div>
                {here.map((s) => <Card key={s.flowId} s={s} />)}
              </div>
            )
          })}
          <div className="kcol done-col">
            <div className="kcol-h"><b className="sm">✓ Terminado</b><span className="muted sm">{fs.filter((s) => s.finished).length}</span></div>
            {fs.filter((s) => s.finished).map((s) => <div key={s.flowId} className="pg-card" onClick={() => go(`#/clients/${s.clientId}`)}><b>{cname(s.clientId)}</b></div>)}
          </div>
        </div>
      ) : (
        <div className="card flush ov-wrap">
          <table className="ov">
            <thead><tr><th>Cliente</th><th className="l">Flujo</th><th className="l">Bloque actual</th><th className="l">Avance del bloque</th><th className="l">Responsables</th><th>Vencidas</th><th>En el bloque</th><th className="l">Sigue</th></tr></thead>
            <tbody>
              {[...states].sort((a, b) => (b.overdue - a.overdue) || ((b.days || 0) - (a.days || 0))).map((s) => (
                <tr key={s.flowId} onClick={() => go(`#/clients/${s.clientId}`)}>
                  <td><b>{cname(s.clientId)}</b></td>
                  <td className="l">{s.name}</td>
                  <td className="l">{s.finished ? <span className="pill on"><i />Terminado</span> : <span className="pill blue"><i />{s.step}/{s.total} · {s.current?.name}</span>}</td>
                  <td className="l">{s.finished ? '—' : <span className="row gap-s" style={{ minWidth: 140 }}><Bar value={s.blockTasks ? (s.doneTasks / s.blockTasks) * 100 : 0} /><small className="muted">{s.doneTasks}/{s.blockTasks}</small></span>}</td>
                  <td className="l"><span className="row gap-s">{s.assignees.slice(0, 4).map((id) => <Avatar key={id} user={user(id)} size={22} />)}{!s.finished && !s.assignees.length && <small className="muted">—</small>}</span></td>
                  <td className={s.overdue ? 'neg' : ''}>{s.overdue || '—'}</td>
                  <td className={s.days > 14 ? 'neg' : ''}>{s.finished || s.days == null ? '—' : s.days === 0 ? 'hoy' : `${s.days} día${s.days === 1 ? '' : 's'}`}</td>
                  <td className="l muted">{s.next?.name || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {withoutFlow.length > 0 && <p className="muted sm mt-s">Sin flujo aplicado: {withoutFlow.map((c) => c.name).join(', ')}.</p>}
    </div>
  )
}
