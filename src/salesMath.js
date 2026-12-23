/* Cálculos de Ventas hechos en la app (el script solo entrega datos crudos). */
/* Leads que cuenta Meta (evento Lead del píxel / formularios). null si Meta no mandó "actions". */
const LEAD_TYPES = ['lead', 'offsite_conversion.fb_pixel_lead', 'onsite_conversion.lead_grouped', 'leadgen_grouped']
export function metaLeadsOf(m) {
  if (!m || !Array.isArray(m.actions)) return m && 'actions' in m ? 0 : null
  const v = {}
  for (const a of m.actions) v[a.action_type] = Number(a.value) || 0
  for (const t of LEAD_TYPES) if (v[t] != null) return v[t]
  return 0
}
const key = (v) => String(v || '').trim().toLowerCase()

export function computeSummary(rows, spend, since, until, manual = []) {
  // Ventas cargadas a mano (sin código de referencia): cuentan como venta, no como lead.
  rows = [...(rows || []), ...(manual || []).map((m) => ({ sold: true, soldDate: m.date, amount: m.amount, campaign: m.campaign || '', ad: m.ad || '', manual: true }))]
  const inR = (d) => { d = String(d || '').slice(0, 10); return d >= since && d <= until }
  const camps = {}, ads = {}, daily = {}, leads = []
  const total = blank({})
  const day = (d, campaign) => {
    const k = d + '|' + key(campaign)
    return daily[k] || (daily[k] = { date: d, campaign: campaign || '', spend: 0, revenue: 0, sales: 0, leads: 0 })
  }
  for (const l of rows || []) {
    const saleDay = String(l.soldDate || l.date || '').slice(0, 10)
    const leadIn = inR(l.date), saleIn = l.sold && inR(saleDay), qualIn = l.qualified && inR(l.qualifiedDate || l.date)
    if (!leadIn && !saleIn && !qualIn) continue
    const ck = key(l.campaign), ak = ck + '|' + key(l.ad)
    const cmp = camps[ck] || (camps[ck] = blank({ campaign: l.campaign }))
    const ad = ads[ak] || (ads[ak] = blank({ ad: l.ad, campaign: l.campaign, adset: l.adset }))
    for (const o of [cmp, ad, total]) {
      if (leadIn) o.leads++
      if (qualIn) o.qualified++
      if (saleIn) {
        o.sales++; o.revenue += Number(l.amount) || 0
        if (l.soldDate && l.date) { o._days += (new Date(l.soldDate) - new Date(l.date)) / 86400000; o._dn++ }
      }
    }
    if (leadIn) { day(l.date.slice(0, 10), l.campaign).leads++; leads.push(l) }
    if (saleIn) { const d = day(saleDay, l.campaign); d.sales++; d.revenue += Number(l.amount) || 0 }
  }
  const hasSpend = !!spend?.hasSpend
  // Meta manda "actions" solo con el script actualizado; si no, el CPL se calcula con los leads de la planilla.
  const metaOn = hasSpend && (!!spend.withActions || (spend.rows || []).some((m) => 'actions' in m))
  if (hasSpend) {
    total.spend = 0
    for (const m of spend.rows || []) {
      const ck = key(m.campaign_name), ak = ck + '|' + key(m.ad_name), v = Number(m.spend) || 0
      const cmp = camps[ck] || (camps[ck] = blank({ campaign: m.campaign_name }))
      const ad = ads[ak] || (ads[ak] = blank({ ad: m.ad_name, campaign: m.campaign_name, adset: m.adset_name }))
      const ml = metaLeadsOf(m) || 0
      for (const o of [cmp, ad, total]) { o.spend = (o.spend || 0) + v; if (metaOn) o.metaLeads = (o.metaLeads || 0) + ml }
    }
    for (const d of spend.daily || []) { const x = day(d.date_start, d.campaign_name); x.spend += Number(d.spend) || 0; if (metaOn) x.metaLeads = (x.metaLeads || 0) + (metaLeadsOf(d) || 0) }
  }
  if (metaOn) {
    for (const o of [total, ...Object.values(camps), ...Object.values(ads)]) o.metaLeads = o.metaLeads || 0
    for (const d of Object.values(daily)) d.metaLeads = d.metaLeads || 0
  }
  const order = (a, b) => (b.revenue - a.revenue) || ((b.spend || 0) - (a.spend || 0)) || (b.leads - a.leads)
  return {
    total: finish(total),
    campaigns: Object.values(camps).map(finish).sort(order),
    ads: Object.values(ads).map(finish).sort(order),
    daily: Object.values(daily).sort((a, b) => a.date.localeCompare(b.date)),
    leads: leads.sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    hasSpend,
    metaLeads: metaOn,
    metaError: spend?.error || null,
  }
}

function blank(o) { return Object.assign(o, { leads: 0, qualified: 0, sales: 0, revenue: 0, spend: null, _days: 0, _dn: 0 }) }
function finish(o) {
  o.closeRate = o.leads ? o.sales / o.leads : null
  o.roas = o.spend ? o.revenue / o.spend : null
  // CPL con los leads que cuenta Meta (las pruebas en las landings no lo distorsionan); sin datos de Meta, con la planilla.
  const ld = o.metaLeads != null ? o.metaLeads : o.leads
  o.cpl = o.spend != null && ld ? o.spend / ld : null
  o.cps = o.spend != null && o.sales ? o.spend / o.sales : null
  o.cpq = o.spend != null && o.qualified ? o.spend / o.qualified : null
  o.avgDays = o._dn ? o._days / o._dn : null
  delete o._days; delete o._dn
  return o
}
