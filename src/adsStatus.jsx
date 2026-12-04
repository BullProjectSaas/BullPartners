import { useEffect } from 'react'
import { useStore, sheetApi, getIntegration, adminApi } from './store.jsx'

/* Estado de los anuncios de un cliente, leído de Meta:
   running = hay campañas activas · paused = tiene campañas pero ninguna activa · prelaunch = todavía no hay campañas. */
export const ADS_STATUS = {
  running: { label: 'Anuncios circulando', color: '#16A34A', icon: '🟢' },
  paused: { label: 'Campaña pausada', color: '#D97706', icon: '🟠' },
  prelaunch: { label: 'Pre-lanzamiento', color: '#2563EB', icon: '🔵' },
}

export function AdsBadge({ client }) {
  const s = ADS_STATUS[client.adsStatus || 'prelaunch']
  return <span className="pill" style={{ color: s.color, background: s.color + '14', borderColor: s.color + '33' }} title={client.adsCampaigns ? `${client.adsCampaigns.active} activas de ${client.adsCampaigns.total}` : ''}><i />{s.label}</span>
}

let integP = null
const accountOf = async (c) => {
  if (c.adAccountId) return c.adAccountId
  integP ||= getIntegration().catch(() => null)
  const integ = await integP
  return adminApi(integ, { action: 'config', client: c.salesKey }).then((r) => r.config?.adAccountId).catch(() => null)
}

export async function fetchCampaigns(c) {
  if (!c.salesUrl) return null
  const account = await accountOf(c)
  if (!account) return null
  const r = await sheetApi(c, { action: 'meta', path: `act_${account}/campaigns?fields=name,effective_status&limit=200` })
  const off = new Set(c.excludedCampaigns || [])
  const list = (r.data || []).filter((x) => !off.has(x.name))
  return { active: list.filter((x) => x.effective_status === 'ACTIVE').length, total: list.length }
}

const statusFrom = (camps) => (!camps || !camps.total ? 'prelaunch' : camps.active ? 'running' : 'paused')

/* Actualiza en segundo plano el estado de anuncios de los clientes (solo admins, como mucho cada 30 min por cliente). */
const lastRun = {}
export function useRefreshAdsStatus(clients) {
  const { user, actions } = useStore()
  useEffect(() => {
    if (user?.role !== 'admin') return
    for (const c of clients) {
      if (c.status === 'finalizado' || !c.salesUrl) continue
      if (lastRun[c.id] && Date.now() - lastRun[c.id] < 30 * 60 * 1000) continue
      lastRun[c.id] = Date.now()
      fetchCampaigns(c).then((camps) => {
        if (!camps) return
        const st = statusFrom(camps)
        if (st !== c.adsStatus || JSON.stringify(camps) !== JSON.stringify(c.adsCampaigns)) actions.setAdsStatus(c.id, st, camps)
      }).catch(() => { lastRun[c.id] = 0 })
    }
  }, [clients.map((c) => c.id + (c.salesUrl || '')).join(), user?.role]) // eslint-disable-line
}
