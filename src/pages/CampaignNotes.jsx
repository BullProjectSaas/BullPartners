import { useState } from 'react'
import { useStore } from '../store.jsx'
import { Card, Field, fmtDateTime } from '../ui.jsx'

const PLACEMENTS = ['Feed de Facebook', 'Feed de Instagram', 'Stories', 'Reels', 'Marketplace', 'Messenger', 'Audience Network', 'Ubicaciones automáticas (Advantage+)']
const EMPTY = { objective: '', budget: '', videos: '', images: '', placements: [], campaigns: '', adsets: '', leadMessage: '', audience: '', notes: '' }

/* Ficha de configuración de campaña del cliente (solo equipo). */
export default function CampaignNotes({ client }) {
  const { actions, view, user } = useStore()
  const saved = client.campaign || {}
  const [f, setF] = useState(() => ({ ...EMPTY, ...saved }))
  const [edit, setEdit] = useState(!client.campaign)
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }))
  const who = view.users.find((u) => u.id === saved.by)?.name
  const save = () => { actions.saveCampaignNotes(client.id, { ...f, at: new Date().toISOString(), by: user.id }); setEdit(false) }
  const val = (v) => (v === '' || v == null || (Array.isArray(v) && !v.length) ? <span className="muted">—</span> : Array.isArray(v) ? v.join(' · ') : v)

  if (!edit) return (
    <Card title="Configuración de la campaña" action={<button className="btn sm" onClick={() => { setF({ ...EMPTY, ...saved }); setEdit(true) }}>✏️ Editar</button>}>
      <div className="cn-grid">
        <div><small>Objetivo</small><b>{val(saved.objective)}</b></div>
        <div><small>Presupuesto diario</small><b>{val(saved.budget)}</b></div>
        <div><small>Creativos en video</small><b>{val(saved.videos)}</b></div>
        <div><small>Creativos en foto</small><b>{val(saved.images)}</b></div>
        <div className="wide"><small>Ubicaciones prendidas</small><b>{val(saved.placements)}</b></div>
        <div><small>Campañas</small><b>{val(saved.campaigns)}</b></div>
        <div><small>Conjuntos de anuncios</small><b>{val(saved.adsets)}</b></div>
      </div>
      {saved.leadMessage && <><h4>Mensaje que recibe / envía el lead</h4><div className="script">{saved.leadMessage}</div></>}
      {saved.audience && <><h4>Público / segmentación</h4><div className="script">{saved.audience}</div></>}
      {saved.notes && <><h4>Notas</h4><div className="script">{saved.notes}</div></>}
      {saved.at && <p className="muted sm mt">Última actualización: {fmtDateTime(saved.at)}{who ? ` · ${who}` : ''}</p>}
    </Card>
  )
  return (
    <Card title="Configuración de la campaña">
      <div className="grid2">
        <Field label="Objetivo de la campaña"><input placeholder="Ej.: Mensajes / Clientes potenciales / Ventas" value={f.objective} onChange={(e) => set('objective', e.target.value)} /></Field>
        <Field label="Presupuesto diario"><input placeholder="Ej.: $15.000 por día" value={f.budget} onChange={(e) => set('budget', e.target.value)} /></Field>
        <Field label="Cantidad de campañas"><input type="number" min="0" value={f.campaigns} onChange={(e) => set('campaigns', e.target.value)} /></Field>
        <Field label="Cantidad de conjuntos de anuncios"><input type="number" min="0" value={f.adsets} onChange={(e) => set('adsets', e.target.value)} /></Field>
        <Field label="Cantidad de creativos en video"><input type="number" min="0" value={f.videos} onChange={(e) => set('videos', e.target.value)} /></Field>
        <Field label="Cantidad de creativos en foto"><input type="number" min="0" value={f.images} onChange={(e) => set('images', e.target.value)} /></Field>
      </div>
      <Field label="Ubicaciones prendidas">
        <div className="cn-checks">{PLACEMENTS.map((p) => <label key={p} className="check"><input type="checkbox" checked={f.placements.includes(p)} onChange={(e) => set('placements', e.target.checked ? [...f.placements, p] : f.placements.filter((x) => x !== p))} /> {p}</label>)}</div>
      </Field>
      <Field label="Mensaje que recibe / envía el lead" hint="Ej.: el texto prellenado de WhatsApp o la respuesta automática"><textarea rows={3} value={f.leadMessage} onChange={(e) => set('leadMessage', e.target.value)} /></Field>
      <Field label="Público / segmentación"><textarea rows={3} placeholder="Ej.: 25–55 años, Córdoba +40 km, intereses: construcción…" value={f.audience} onChange={(e) => set('audience', e.target.value)} /></Field>
      <Field label="Notas"><textarea rows={4} placeholder="Cualquier dato útil: pruebas hechas, qué funcionó, pendientes…" value={f.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
      <div className="row gap">{client.campaign && <button className="btn ghost" onClick={() => setEdit(false)}>Cancelar</button>}<span className="grow" /><button className="btn primary" onClick={save}>Guardar</button></div>
    </Card>
  )
}
