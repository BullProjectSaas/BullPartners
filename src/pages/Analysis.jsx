import { useEffect, useMemo, useState } from 'react'
import { useStore, fmtMoney, sheetApi } from '../store.jsx'
import { Card, Stat, Empty, go } from '../ui.jsx'
import { computeSummary } from '../salesMath.js'
import { ReportModal } from './Reports.jsx'
import { sinceLabel } from './Clients.jsx'

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const PRESETS = [['lastMonth', 'Mes pasado'], ['month', 'Este mes'], ['30', 'Últimos 30 días'], ['90', 'Últimos 90 días'], ['year', 'Este año'], ['custom', 'Personalizado']]
function presetRange(k) {
  const t = new Date()
  let a = new Date(t), b = new Date(t)
  if (k === 'month') a = new Date(t.getFullYear(), t.getMonth(), 1)
  else if (k === 'lastMonth') { a = new Date(t.getFullYear(), t.getMonth() - 1, 1); b = new Date(t.getFullYear(), t.getMonth(), 0) }
  else if (k === 'year') a = new Date(t.getFullYear(), 0, 1)
  else a.setDate(t.getDate() - Number(k) + 1)
  return { preset: k, since: ymd(a), until: ymd(b) }
}
const dayN = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000) + 1
// Período anterior de igual duración (para "Mes pasado" usa el mes calendario anterior).
function prevRange(r) {
  if (r.preset === 'lastMonth' || r.preset === 'month') {
    const a = new Date(r.since + 'T12:00:00')
    const s = new Date(a.getFullYear(), a.getMonth() - 1, 1)
    const e = r.preset === 'month' ? new Date(a.getFullYear(), a.getMonth() - 1, Math.min(new Date().getDate(), new Date(a.getFullYear(), a.getMonth(), 0).getDate())) : new Date(a.getFullYear(), a.getMonth(), 0)
    return { since: ymd(s), until: ymd(e) }
  }
  const n = dayN(r.since, r.until), e = new Date(r.since + 'T12:00:00'); e.setDate(e.getDate() - 1)
  const s = new Date(e); s.setDate(e.getDate() - n + 1)
  return { since: ymd(s), until: ymd(e) }
}

function kpis(sum, fee) {
  const t = sum.total, spend = t.spend || 0, inv = spend + fee
  return {
    spend: sum.hasSpend ? spend : null, fee, invest: inv, leads: t.leads, qualified: t.qualified, sales: t.sales, revenue: t.revenue,
    cpl: t.cpl, qRate: t.leads ? t.qualified / t.leads : null, closeRate: t.closeRate,
    ticket: t.sales ? t.revenue / t.sales : null,
    cacAds: sum.hasSpend && t.sales ? spend / t.sales : null,
    cac: t.sales ? inv / t.sales : null,
    roas: t.roas, roi: inv ? (t.revenue - inv) / inv : null, avgDays: t.avgDays,
  }
}
const pct = (v) => (v == null ? '—' : Math.round(v * 100) + '%')
const x = (v) => (v == null ? '—' : v.toFixed(1).replace('.', ',') + 'x')
const days = (v) => (v == null ? '—' : v < 1 ? 'mismo día' : Math.round(v) + ' días')
// [clave, etiqueta, formato, ¿más es mejor?, explicación]
const ROWS = [
  ['spend', 'Inversión en anuncios', fmtMoney, null, 'Lo gastado en Meta Ads'],
  ['fee', 'Honorarios Bull (prorrateado)', fmtMoney, null, 'Abono mensual proporcional a los días del período'],
  ['leads', 'Leads', (v) => v, true],
  ['cpl', 'Costo por lead (CPL)', fmtMoney, false],
  ['qRate', '% de leads calificados', pct, true],
  ['sales', 'Ventas', (v) => v, true],
  ['closeRate', 'Tasa de cierre', pct, true, 'Ventas / leads'],
  ['revenue', 'Facturación', fmtMoney, true],
  ['ticket', 'Ticket promedio', fmtMoney, true, 'Facturación / ventas'],
  ['cacAds', 'CAC publicitario', fmtMoney, false, 'Inversión en anuncios / ventas'],
  ['cac', 'CAC total', fmtMoney, false, '(Anuncios + honorarios) / ventas'],
  ['roas', 'ROAS', x, true, 'Facturación / inversión en anuncios'],
  ['roi', 'ROI total', pct, true, '(Facturación − anuncios − honorarios) / (anuncios + honorarios)'],
  ['avgDays', 'Días promedio al cierre', days, false, 'Desde que entra el lead hasta la venta'],
]

function delta(a, b, better) {
  if (a == null || b == null || !b || better == null) return null
  const d = (a - b) / Math.abs(b)
  if (Math.abs(d) < 0.005) return <small className="muted">=</small>
  const good = better ? d > 0 : d < 0
  return <small style={{ color: good ? '#16A34A' : '#DC2626', fontWeight: 600 }}>{d > 0 ? '▲' : '▼'} {Math.abs(Math.round(d * 100))}%</small>
}

// Sugerencias automáticas de próximos pasos según los números.
function suggest(k, p, sum) {
  const s = []
  if (!sum.hasSpend) s.push('Conectar la cuenta publicitaria para medir inversión, CPL y CAC.')
  if (k.leads === 0) s.push('No entraron leads: revisar que las campañas estén activas y que la landing/WhatsApp registre la Ref.')
  if (p && k.cpl && p.cpl && k.cpl > p.cpl * 1.2) s.push(`El CPL subió ${Math.round((k.cpl / p.cpl - 1) * 100)}%: renovar creatividades y probar nuevos ángulos/hooks.`)
  if (k.leads >= 10 && k.qRate != null && k.qRate < 0.3) s.push('Menos del 30% de los leads son calificados: ajustar segmentación y filtrar mejor desde el copy y el formulario.')
  if (k.leads >= 10 && k.closeRate != null && k.closeRate < 0.05) s.push('La tasa de cierre es baja: auditar la atención de los vendedores (tiempos de respuesta, seguimientos) y el guion de venta.')
  if (k.avgDays != null && k.avgDays > 7) s.push(`El cierre tarda ${Math.round(k.avgDays)} días en promedio: armar una secuencia de seguimiento y una oferta con urgencia.`)
  if (k.roas != null && k.roas >= 3) s.push(`ROAS de ${x(k.roas)}: hay margen para escalar presupuesto de forma gradual (+20% cada 3–4 días) en las campañas ganadoras.`)
  if (k.roas != null && k.roas < 1 && k.spend > 0) s.push('El ROAS está por debajo de 1: concentrar presupuesto en las campañas que venden y pausar las que no.')
  if (k.ticket && k.cac && k.ticket < k.cac) s.push('El CAC supera al ticket promedio: subir el ticket (combos, upsell) o trabajar recompra para que cada cliente sea rentable.')
  const top = sum.campaigns.filter((c) => c.sales > 0)[0]
  if (top) s.push(`Campaña con mejores resultados: "${top.campaign}" (${top.sales} ventas, ${fmtMoney(top.revenue)}). Usarla de base para nuevas variantes.`)
  const dead = sum.campaigns.filter((c) => (c.spend || 0) > 0 && c.sales === 0 && c.leads > 0).sort((a, b) => b.spend - a.spend)[0]
  if (dead && sum.total.sales > 0) s.push(`"${dead.campaign}" gastó ${fmtMoney(dead.spend)} sin ventas: revisar o pausar.`)
  return s
}

export default function AnalysisPage() {
  const { view, user } = useStore()
  const q = new URLSearchParams(window.location.hash.split('?')[1] || '')
  const clients = view.clients.filter((c) => c.status !== 'finalizado').sort((a, b) => a.name.localeCompare(b.name))
  const [cid, setCid] = useState(q.get('c') || clients.find((c) => c.salesUrl)?.id || clients[0]?.id || '')
  const [range, setRange] = useState(() => presetRange('lastMonth'))
  const [cur, setCur] = useState(null), [prev, setPrev] = useState(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const [report, setReport] = useState(null)
  const client = view.clients.find((c) => c.id === cid)
  const pr = useMemo(() => prevRange(range), [range])

  useEffect(() => {
    if (!client?.salesUrl) { setCur(null); setPrev(null); return }
    let off = false
    setBusy(true); setErr(''); setCur(null); setPrev(null)
    const load = (r) => Promise.all([
      sheetApi(client, { action: 'rows', since: r.since, until: r.until }),
      sheetApi(client, { action: 'spend', since: r.since, until: r.until }).catch((e) => ({ hasSpend: false, error: e.message })),
    ]).then(([rows, sp]) => computeSummary(rows.rows, sp, r.since, r.until, client.manualSales))
    Promise.all([load(range), load(pr).catch(() => null)])
      .then(([a, b]) => { if (!off) { setCur(a); setPrev(b) } })
      .catch((e) => !off && setErr(e.message)).finally(() => !off && setBusy(false))
    return () => { off = true }
  }, [client?.id, client?.salesUrl, range.since, range.until, (client?.manualSales || []).length]) // eslint-disable-line

  const monthly = Number((view.billing || []).find((b) => b.clientId === cid)?.amount) || 0
  const fee = (r) => Math.round(monthly * dayN(r.since, r.until) / 30.4)
  const k = cur && kpis(cur, fee(range)), p = prev && kpis(prev, fee(pr))
  const tips = cur ? suggest(k, p, cur) : []
  const fmtR = (r) => `${new Date(r.since + 'T12:00:00').toLocaleDateString('es-AR', { day: 'numeric', month: 'short' })} – ${new Date(r.until + 'T12:00:00').toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' })}`

  const makeReport = () => {
    const keep = ['spend', 'leads', 'cpl', 'sales', 'closeRate', 'revenue', 'ticket', 'cac', 'roas']
    setReport({
      clientId: cid, month: range.since.slice(0, 7), title: `Reporte ${fmtR(range)}`,
      metrics: ROWS.filter(([key]) => keep.includes(key) && k[key] != null).map(([key, label, f]) => ({ label, value: String(f(k[key])) })),
      conclusions: [
        `Invertimos ${fmtMoney(k.invest)} (anuncios + honorarios) y generamos ${k.leads} leads y ${k.sales} ventas por ${fmtMoney(k.revenue)}.`,
        k.cac != null && `Cada cliente nuevo costó ${fmtMoney(k.cac)} y dejó un ticket promedio de ${fmtMoney(k.ticket)}.`,
        p && p.leads != null && `Respecto al período anterior: leads ${p.leads} → ${k.leads}, ventas ${p.sales} → ${k.sales}.`,
      ].filter(Boolean).join('\n'),
      nextSteps: tips.map((t) => '• ' + t).join('\n'),
    })
  }

  return (
    <div className="analysis">
      <div className="page-h">
        <div><h1>Análisis</h1><p className="muted">Elegí un cliente y un período: métricas de negocio, comparación con el período anterior y próximos pasos para el reporte.</p></div>
        {cur && <div className="row gap-s no-print"><button className="btn ghost" onClick={() => window.print()}>🖨 Imprimir / PDF</button><button className="btn primary" onClick={makeReport}>📄 Crear reporte con estos datos</button></div>}
      </div>
      <Card>
        <div className="row gap wrap no-print">
          <label className="field"><span>Cliente</span><select value={cid} onChange={(e) => { setCid(e.target.value); history.replaceState(null, '', `#/analysis?c=${e.target.value}`) }}>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}{c.salesUrl ? '' : ' (sin planilla)'}</option>)}</select></label>
          <label className="field"><span>Período</span><select value={range.preset} onChange={(e) => setRange(e.target.value === 'custom' ? { ...range, preset: 'custom' } : presetRange(e.target.value))}>
            {PRESETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          {range.preset === 'custom' && <>
            <label className="field"><span>Desde</span><input type="date" value={range.since} onChange={(e) => setRange({ ...range, since: e.target.value })} /></label>
            <label className="field"><span>Hasta</span><input type="date" value={range.until} onChange={(e) => setRange({ ...range, until: e.target.value })} /></label></>}
        </div>
        {client && <p className="sm mt"><b>{client.name}</b> · {sinceLabel(client)} · Período: {fmtR(range)} <span className="muted">(compara con {fmtR(pr)})</span>{monthly ? <> · Abono {fmtMoney(monthly)}/mes</> : <span className="muted"> · Sin abono cargado en Finanzas</span>}</p>}
      </Card>

      {!client ? <Empty title="No hay clientes" /> : !client.salesUrl
        ? <Card><Empty icon="🔗" title="Este cliente no tiene la planilla de leads conectada" text="Sin la planilla no hay leads ni ventas para analizar." action={user.role === 'admin' && <button className="btn" onClick={() => go(`#/clients/${client.id}`)}>Ir al cliente</button>} /></Card>
        : err ? <Card><p className="error">No se pudieron leer los datos: {err}</p></Card>
        : busy || !cur ? <Card><p className="muted">Cargando datos del período…</p></Card>
        : <>
          <div className="stats4 card mt">
            <Stat label="CAC total" value={k.cac != null ? fmtMoney(k.cac) : '—'} sub="Costo por cliente nuevo" />
            <Stat label="Ticket promedio" value={k.ticket != null ? fmtMoney(k.ticket) : '—'} sub={`${k.sales} ventas`} />
            <Stat label="ROAS" value={x(k.roas)} sub={`Facturación ${fmtMoney(k.revenue)}`} />
            <Stat label="ROI total" value={pct(k.roi)} sub="Incluye honorarios" color={k.roi != null ? (k.roi >= 0 ? '#16A34A' : '#DC2626') : undefined} />
          </div>
          {cur.metaError && <p className="muted sm">⚠️ No se pudo leer la inversión de Meta: {cur.metaError}</p>}
          <div className="grid2 mt">
            <Card title="Métricas del período">
              <div className="an-table">
                <div className="an-row an-h"><span>Métrica</span><span>Este período</span><span>Anterior</span><span>Cambio</span></div>
                {ROWS.map(([key, label, f, better, help]) => (
                  <div key={key} className="an-row" title={help || ''}>
                    <span>{label}{help && <small className="muted"> ⓘ</small>}</span>
                    <b>{k[key] == null ? '—' : f(k[key])}</b>
                    <span className="muted">{p && p[key] != null ? f(p[key]) : '—'}</span>
                    <span>{p ? delta(k[key], p[key], better) : null}</span>
                  </div>))}
              </div>
            </Card>
            <Card title="Próximos pasos sugeridos">
              {tips.length ? <ul className="an-tips">{tips.map((t, i) => <li key={i}>{t}</li>)}</ul> : <p className="muted sm">Sin alertas: los números vienen bien. Mantener y testear nuevas creatividades.</p>}
              <p className="muted sm">Son sugerencias automáticas según los números. Al crear el reporte las podés editar antes de publicarlo.</p>
            </Card>
          </div>
          <Card title="Resultados por campaña" className="mt">
            <div className="an-table">
              <div className="an-row an-c an-h"><span>Campaña</span><span>Inversión</span><span>Leads</span><span>CPL</span><span>Ventas</span><span>CAC</span><span>Ticket</span><span>ROAS</span></div>
              {cur.campaigns.map((c) => (
                <div key={c.campaign} className="an-row an-c"><span className="ellip" title={c.campaign}>{c.campaign || '(sin campaña)'}</span>
                  <span>{c.spend != null ? fmtMoney(c.spend) : '—'}</span><span>{c.leads}</span><span>{c.cpl != null ? fmtMoney(c.cpl) : '—'}</span>
                  <span>{c.sales}</span><span>{c.cps != null ? fmtMoney(c.cps) : '—'}</span><span>{c.sales ? fmtMoney(c.revenue / c.sales) : '—'}</span><span>{x(c.roas)}</span></div>))}
              {!cur.campaigns.length && <p className="muted sm">Sin datos en el período.</p>}
            </div>
          </Card>
        </>}
      {report && <ReportModal defaults={report} onClose={() => setReport(null)} />}
    </div>
  )
}
