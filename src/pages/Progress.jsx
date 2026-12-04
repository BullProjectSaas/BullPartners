import { useState } from 'react'
import { useStore } from '../store.jsx'
import { Avatar, Badge, Empty, Progress as Bar, go, today } from '../ui.jsx'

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

export default function ProgressView() {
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
