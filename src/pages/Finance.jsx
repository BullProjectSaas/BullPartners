import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore, monthKey, monthLabel, addMonths, fmtMoney } from '../store.jsx'
import { Modal, Field, Empty, Tabs, fmtDate, today, readFile } from '../ui.jsx'

const METHODS = ['Transferencia', 'Mercado Pago', 'Efectivo', 'Tarjeta', 'Otro']
const paid = (c) => (c.payments || []).reduce((s, p) => s + (Number(p.amount) || 0), 0)
const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000)
function statusOf(c) {
  const p = paid(c), rest = c.amount - p
  if (rest <= 0) return { id: 'ok', label: 'Pagado' }
  if (c.due < today()) return { id: 'late', label: `Vencido · ${daysBetween(c.due, today())} días`, partial: p }
  if (p > 0) return { id: 'part', label: `Parcial · ${fmtMoney(p)}` }
  return { id: 'pend', label: 'Pendiente' }
}

function PaymentModal({ charge, onClose }) {
  const { view, actions } = useStore()
  const rest = Math.max(0, charge.amount - paid(charge))
  const [f, setF] = useState({ amount: rest, date: today(), method: 'Transferencia', note: '' })
  const [file, setFile] = useState(null)
  const client = view.clients.find((c) => c.id === charge.clientId)
  return (
    <Modal title="Registrar pago" onClose={onClose} footer={<><span className="grow" /><button className="btn ghost" onClick={onClose}>Cancelar</button>
      <button className="btn primary" onClick={() => { if (!(Number(f.amount) > 0)) return alert('Poné el monto.'); actions.addPayment(charge.id, { ...f, amount: Number(f.amount), file: file ? { name: file.name, url: file.url, mime: file.mime } : null }); onClose() }}>Guardar pago</button></>}>
      {view.billing.find((x) => x.id === charge.clientId)?.notes && <div className="callout mb">📝 {view.billing.find((x) => x.id === charge.clientId).notes}</div>}
      <p className="muted sm mb"><b>{client?.name}</b> · {charge.concept} · total {fmtMoney(charge.amount)}{rest !== charge.amount && ` · falta ${fmtMoney(rest)}`}</p>
      <div className="grid2">
        <Field label="Monto"><input type="number" min="0" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Fecha"><input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
      </div>
      <Field label="Medio de pago"><select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{METHODS.map((m) => <option key={m}>{m}</option>)}</select></Field>
      <Field label="Nota (opcional)"><input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      <Field label="Comprobante (opcional)" hint="Imagen o PDF chico.">
        <input type="file" accept="image/*,application/pdf" onChange={async (e) => { try { setFile(await readFile(e.target.files[0])) } catch (err) { alert(err.message) } }} />
      </Field>
    </Modal>
  )
}

function ChargeModal({ onClose, defaults = {}, charge }) {
  const { view, actions } = useStore()
  const [f, setF] = useState(() => charge ? { ...charge } : { clientId: defaults.clientId || view.clients[0]?.id, concept: '', amount: '', due: today(), note: '', ...defaults })
  return (
    <Modal title={charge ? 'Editar cobro' : 'Cobro extra'} onClose={onClose} footer={<><span className="grow" /><button className="btn ghost" onClick={onClose}>Cancelar</button>
      <button className="btn primary" onClick={() => { if (!f.concept.trim() || !(Number(f.amount) > 0)) return alert('Completá concepto y monto.'); actions.saveCharge({ ...f, amount: Number(f.amount), month: charge ? charge.month : f.due.slice(0, 7) }); onClose() }}>{charge ? 'Guardar' : 'Crear cobro'}</button></>}>
      <Field label="Cliente"><select disabled={!!charge} value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })}>{view.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="Concepto"><input autoFocus value={f.concept} placeholder="Ej.: Producción de video, landing nueva…" onChange={(e) => setF({ ...f, concept: e.target.value })} /></Field>
      <div className="grid2">
        <Field label="Monto"><input type="number" min="0" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Vence"><input type="date" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} /></Field>
      </div>
      <Field label="Nota (opcional)"><input value={f.note || ''} placeholder="Ej.: 20% off por contratar 3 meses" onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
    </Modal>
  )
}

function BillingModal({ client, onClose }) {
  const { view, actions } = useStore()
  const b = view.billing.find((x) => x.id === client.id) || {}
  const [f, setF] = useState({ since: b.since || monthKey(), amount: b.amount || '', dueDay: b.dueDay || 10, concept: b.concept || 'Abono MetaFlash', notes: b.notes || '' })
  return (
    <Modal title={`Abono · ${client.name}`} onClose={onClose} footer={<><span className="grow" /><button className="btn ghost" onClick={onClose}>Cancelar</button>
      <button className="btn primary" onClick={() => { const drop = view.charges.filter((ch) => ch.clientId === client.id && ch.type === 'abono' && ch.month < f.since && !(ch.payments || []).length); if (drop.length && !confirm(`Se van a borrar ${drop.length} cobro(s) sin pagar anteriores a ${monthLabel(f.since)}. ¿Seguimos?`)) return; actions.setBilling(client.id, { since: f.since, amount: Number(f.amount) || 0, dueDay: Number(f.dueDay) || 10, concept: f.concept.trim() || 'Abono mensual', notes: f.notes }); onClose() }}>Guardar</button></>}>
      <Field label="Concepto"><input value={f.concept} onChange={(e) => setF({ ...f, concept: e.target.value })} /></Field>
      <div className="grid2">
        <Field label="Monto mensual" hint="0 = sin abono"><input type="number" min="0" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Día de vencimiento"><input type="number" min="1" max="31" value={f.dueDay} onChange={(e) => setF({ ...f, dueDay: e.target.value })} /></Field>
      </div>
      <Field label="Primer cobro mensual" hint="Ej.: si pagó el 25/11, elegí diciembre o enero según corresponda. Desde ese mes se cobra todos los meses.">
        <select value={f.since} onChange={(e) => setF({ ...f, since: e.target.value })}>
          {[-2, -1, 0, 1, 2, 3].map((n) => { const m = addMonths(monthKey(), n); return <option key={m} value={m}>{monthLabel(m)} (vence el {Math.min(Number(f.dueDay) || 10, 31)})</option> })}
        </select>
      </Field>
      <Field label="Notas de cobro" hint="Condiciones especiales: promociones, descuentos, acuerdos de pago, datos de facturación…">
        <textarea rows={4} value={f.notes} placeholder="Ej.: Promo 3 meses: $350.000/mes hasta febrero, después $450.000. Factura A a nombre de…" onChange={(e) => setF({ ...f, notes: e.target.value })} />
      </Field>
      <p className="muted sm">El cobro se genera solo cada mes mientras el cliente esté activo. Si cambiás el monto, aplica desde el próximo cobro que se genere.</p>
    </Modal>
  )
}

/* Ingresos cobrados por mes (12 meses), una sola serie, con crecimiento vs. mes anterior. */
function IncomeChart({ months }) {
  const wrap = useRef(null)
  const [w, setW] = useState(600)
  const [hover, setHover] = useState(null)
  useEffect(() => {
    const el = wrap.current; if (!el) return
    const ro = new ResizeObserver(() => setW(el.clientWidth)); ro.observe(el); setW(el.clientWidth)
    return () => ro.disconnect()
  }, [])
  const H = 210, pl = 52, pr = 8, pt = 22, pb = 24, ih = H - pt - pb, iw = Math.max(10, w - pl - pr)
  const max = Math.max(1, ...months.map((m) => m.total))
  const p = Math.pow(10, Math.floor(Math.log10(max / 4))), n = max / 4 / p
  const step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p, top = Math.ceil(max / step) * step
  const y = (v) => pt + ih - (v / top) * ih, slot = iw / months.length, bw = Math.min(28, slot - 8)
  const compact = (v) => (v >= 1e6 ? '$' + (v / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 }) + 'M' : v >= 1e3 ? '$' + Math.round(v / 1e3) + 'k' : '$' + v)
  const growth = (i) => (i > 0 && months[i - 1].total ? (months[i].total - months[i - 1].total) / months[i - 1].total : null)
  const last = months.length - 1, h = hover ?? null
  return (
    <div className="chart" ref={wrap}>
      <div className="chart-box" onMouseLeave={() => setHover(null)}>
        <svg width={w} height={H} role="img" aria-label="Ingresos cobrados por mes">
          {Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step).map((v) => (
            <g key={v}><line x1={pl} x2={w - pr} y1={y(v)} y2={y(v)} className="grid" /><text x={pl - 6} y={y(v) + 4} textAnchor="end" className="axis">{compact(v)}</text></g>
          ))}
          {months.map((m, i) => {
            const x = pl + i * slot + (slot - bw) / 2, hh = Math.max(m.total ? 2 : 0, pt + ih - y(m.total)), r = Math.min(4, bw / 2, hh)
            return (
              <g key={m.month}>
                {h === i && <rect x={pl + i * slot} y={pt} width={slot} height={ih} className="hover-band" />}
                {hh > 0 && <path fill="var(--s-rev)" d={`M${x},${pt + ih} V${pt + ih - hh + r} Q${x},${pt + ih - hh} ${x + r},${pt + ih - hh} H${x + bw - r} Q${x + bw},${pt + ih - hh} ${x + bw},${pt + ih - hh + r} V${pt + ih} Z`} />}
                {i === last && m.total > 0 && <text x={x + bw / 2} y={pt + ih - hh - 6} textAnchor="middle" className="axis strong">{compact(m.total)}</text>}
                <text x={pl + i * slot + slot / 2} y={H - 6} textAnchor="middle" className="axis">{monthLabel(m.month).slice(0, 3)}</text>
                <rect x={pl + i * slot} y={0} width={slot} height={H} fill="transparent" onMouseEnter={() => setHover(i)} onClick={() => setHover(h === i ? null : i)} />
              </g>
            )
          })}
          <line x1={pl} x2={w - pr} y1={pt + ih} y2={pt + ih} className="baseline" />
        </svg>
        {h != null && (
          <div className="tip" style={{ left: Math.min(Math.max(pl + h * slot + slot / 2, 90), w - 90) }}>
            <b>{monthLabel(months[h].month)}</b>
            <div>Cobrado <span>{fmtMoney(months[h].total)}</span></div>
            {growth(h) != null && <div className="muted">vs. mes anterior <span className={growth(h) >= 0 ? 'pos' : 'neg'}>{growth(h) >= 0 ? '▲' : '▼'} {Math.abs(Math.round(growth(h) * 100))}%</span></div>}
          </div>
        )}
      </div>
    </div>
  )
}

export default function FinancePage() {
  const { view, actions } = useStore()
  const [mk, setMk] = useState(monthKey())
  const [tab, setTab] = useState('month')
  const [pay, setPay] = useState(null)
  const [extra, setExtra] = useState(false)
  const [bill, setBill] = useState(null)
  const [editCh, setEditCh] = useState(null)
  const charges = view.charges || [], billing = view.billing || []
  const cname = (id) => view.clients.find((c) => c.id === id)?.name || '—'

  useEffect(() => { if (mk <= monthKey()) actions.ensureCharges(mk) }, [mk, billing.length, view.clients.length]) // eslint-disable-line

  const payments = useMemo(() => charges.flatMap((c) => (c.payments || []).map((p) => ({ ...p, charge: c }))), [charges])
  const monthCharges = charges.filter((c) => c.month === mk).sort((a, b) => a.due.localeCompare(b.due))
  const active = billing.filter((b) => Number(b.amount) > 0 && view.clients.some((c) => c.id === b.clientId && c.status === 'activo'))
  const recurring = active.reduce((s, b) => s + Number(b.amount), 0)
  const collected = payments.filter((p) => (p.date || '').startsWith(mk)).reduce((s, p) => s + Number(p.amount), 0)
  const billed = monthCharges.reduce((s, c) => s + c.amount, 0)
  const pending = monthCharges.filter((c) => c.due >= today()).reduce((s, c) => s + Math.max(0, c.amount - paid(c)), 0)
  const overdueList = charges.filter((c) => c.due < today() && c.amount - paid(c) > 0)
  const overdue = overdueList.reduce((s, c) => s + c.amount - paid(c), 0)
  const upcoming = charges.filter((c) => c.amount - paid(c) > 0 && (c.due < today() || daysBetween(today(), c.due) <= 15)).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 6)
  const months = Array.from({ length: 12 }, (_, i) => addMonths(monthKey(), i - 11)).map((m) => ({ month: m, total: payments.filter((p) => (p.date || '').startsWith(m)).reduce((s, p) => s + Number(p.amount), 0) }))

  const reminder = (c) => {
    const msg = `Hola! Te recordamos el pago de ${c.concept} por ${fmtMoney(c.amount - paid(c))}${c.due < today() ? `, vencido el ${fmtDate(c.due)}` : `, con vencimiento el ${fmtDate(c.due)}`}. ¡Gracias! — Bull Partners`
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank')
  }

  return (
    <div>
      <div className="page-h">
        <div><h1>Finanzas</h1><p className="muted">Abonos, cobros y vencimientos de la agencia. Solo administradores.</p></div>
        <div className="row gap-s wrap">
          <div className="seg"><button onClick={() => setMk(addMonths(mk, -1))}>‹</button><button className="on">{monthLabel(mk)}</button><button onClick={() => setMk(addMonths(mk, 1))}>›</button></div>
          <button className="btn" onClick={() => setExtra(true)}>+ Cobro extra</button>
        </div>
      </div>

      <div className="kpis mb fin">
        <div className="kpi"><span>Ingreso recurrente (abonos)</span><b>{fmtMoney(recurring)}</b><small>{active.length} clientes con abono</small></div>
        <div className="kpi"><span>Cobrado en {monthLabel(mk).split(' ')[0].toLowerCase()}</span><b className="pos">{fmtMoney(collected)}</b><small>{billed ? Math.round((collected / billed) * 100) + '% de lo facturado' : '—'}</small></div>
        <div className="kpi"><span>Pendiente</span><b>{fmtMoney(pending)}</b><small>por vencer este mes</small></div>
        <div className="kpi"><span>Vencido</span><b className={overdue ? 'neg' : ''}>{fmtMoney(overdue)}</b><small>{overdueList.length ? `${new Set(overdueList.map((c) => c.clientId)).size} cliente(s)` : 'nada vencido'}</small></div>
        <div className="kpi"><span>Ticket promedio</span><b>{active.length ? fmtMoney(recurring / active.length) : '—'}</b><small>por cliente / mes</small></div>
      </div>

      <div className="grid2 mb fin-grid">
        <div className="card"><h3>Ingresos cobrados por mes</h3><IncomeChart months={months} /></div>
        <div className="card"><h3>Próximos vencimientos</h3>
          {upcoming.length ? upcoming.map((c) => {
            const late = c.due < today()
            return (
              <div key={c.id} className="fin-up" onClick={() => setPay(c)}>
                <span><b className={late ? 'neg' : ''}>{cname(c.clientId)}</b><small className="muted block">{c.concept}</small></span>
                <span className="r"><b className={late ? 'neg' : ''}>{fmtMoney(c.amount - paid(c))}</b><small className={'block ' + (late ? 'neg' : 'muted')}>{late ? `vencido hace ${daysBetween(c.due, today())} días` : `vence ${fmtDate(c.due)}`}</small></span>
              </div>
            )
          }) : <p className="muted sm">Nada por vencer en los próximos 15 días. 👌</p>}
        </div>
      </div>

      <div className="card">
        <Tabs value={tab} onChange={setTab} tabs={[{ id: 'month', label: 'Cobros del mes' }, { id: 'billing', label: 'Abonos por cliente' }, { id: 'history', label: 'Historial de pagos' }]} />
        {tab === 'month' && (monthCharges.length ? (
          <div className="ov-wrap"><table className="ov fin-t">
            <thead><tr><th>Cliente</th><th className="l">Concepto</th><th>Monto</th><th>Vence</th><th className="l">Estado</th><th className="l">Pago</th><th /></tr></thead>
            <tbody>{monthCharges.map((c) => {
              const st = statusOf(c), last = (c.payments || []).slice(-1)[0]
              return (
                <tr key={c.id} className="static">
                  <td><b>{cname(c.clientId)}</b></td><td className="l">{c.concept}{c.note && <small className="muted block">📝 {c.note}</small>}</td><td>{fmtMoney(c.amount)}</td><td>{fmtDate(c.due)}</td>
                  <td className="l"><span className={'pill ' + (st.id === 'ok' ? 'on' : st.id === 'late' ? 'late' : st.id === 'part' ? 'warn' : 'off')}><i />{st.label}</span></td>
                  <td className="l sm muted">{last ? <>{fmtDate(last.date)} · {last.method}{last.file && <> · <a href={last.file.url} download={last.file.name} target="_blank" rel="noreferrer">📎</a></>}</> : '—'}</td>
                  <td><button className="link" onClick={() => setEditCh(c)}>Editar</button>{' '}{st.id !== 'ok' && <><button className="link" onClick={() => setPay(c)}>Registrar pago</button>{' '}<button className="link" onClick={() => reminder(c)}>Recordatorio</button></>}
                    {c.type === 'extra' && !(c.payments || []).length && <> <button className="link neg" onClick={() => confirm('¿Eliminar este cobro?') && actions.deleteCharge(c.id)}>Eliminar</button></>}</td>
                </tr>
              )
            })}</tbody>
          </table></div>
        ) : <Empty icon="💵" title="No hay cobros este mes" text='Cargá el abono de cada cliente en la pestaña "Abonos por cliente" y los cobros se generan solos.' />)}
        {tab === 'billing' && (
          <div className="ov-wrap"><table className="ov fin-t">
            <thead><tr><th>Cliente</th><th className="l">Concepto</th><th>Abono mensual</th><th>Vence el día</th><th>Cobra desde</th><th className="l">Estado</th><th className="l">Notas de cobro</th><th /></tr></thead>
            <tbody>{view.clients.map((c) => {
              const b = billing.find((x) => x.id === c.id)
              return (
                <tr key={c.id} onClick={() => setBill(c)}>
                  <td><b>{c.name}</b></td><td className="l">{b?.concept || '—'}</td><td>{b?.amount ? fmtMoney(b.amount) : <span className="muted">sin abono</span>}</td><td>{b?.dueDay || '—'}</td><td>{b?.since ? (b.since > monthKey() ? <b>{monthLabel(b.since)}</b> : monthLabel(b.since)) : '—'}</td>
                  <td className="l"><span className={'pill ' + (c.status === 'activo' ? 'on' : 'off')}><i />{c.status === 'activo' ? 'Activo' : c.status === 'pausado' ? 'Pausado' : 'Finalizado'}</span></td>
                  <td className="l fin-note" title={b?.notes || ''}>{b?.notes ? '📝 ' + b.notes : <span className="muted">—</span>}</td>
                  <td><button className="link">Editar</button></td>
                </tr>
              )
            })}</tbody>
          </table></div>
        )}
        {tab === 'history' && (payments.length ? (
          <div className="ov-wrap"><table className="ov fin-t">
            <thead><tr><th>Fecha</th><th className="l">Cliente</th><th className="l">Concepto</th><th>Monto</th><th className="l">Medio</th><th /></tr></thead>
            <tbody>{[...payments].sort((a, b) => (b.date || '').localeCompare(a.date || '')).map((p) => (
              <tr key={p.id} className="static">
                <td>{fmtDate(p.date)}</td><td className="l"><b>{cname(p.charge.clientId)}</b></td><td className="l">{p.charge.concept}{p.note && <small className="muted block">{p.note}</small>}</td>
                <td>{fmtMoney(p.amount)}</td><td className="l">{p.method}{p.file && <> · <a href={p.file.url} download={p.file.name} target="_blank" rel="noreferrer">📎</a></>}</td>
                <td><button className="link neg" onClick={() => confirm('¿Eliminar este pago?') && actions.deletePayment(p.charge.id, p.id)}>Eliminar</button></td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <Empty icon="🧾" title="Todavía no hay pagos registrados" />)}
      </div>

      {pay && <PaymentModal charge={pay} onClose={() => setPay(null)} />}
      {extra && <ChargeModal onClose={() => setExtra(false)} />}
      {editCh && <ChargeModal charge={editCh} onClose={() => setEditCh(null)} />}
      {bill && <BillingModal client={bill} onClose={() => setBill(null)} />}
    </div>
  )
}
