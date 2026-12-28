import { useEffect, useRef, useState } from 'react'
import { useStore, DELIV_STATUS, monthKey, monthLabel, addMonths, loadBlob } from '../store.jsx'
import { Modal, Field, DelivBadge, Comments, Empty, readFile, fmtDateTime, go, Tabs, Badge, useSrc, VideoEmbed, embedUrl } from '../ui.jsx'

const ACTION_LABEL = { created: 'Creado', sent: 'Enviado a aprobación', approved: 'Aprobado', changes: 'Cambios solicitados', version: 'Nueva versión', reopened: 'Volvió a revisión' }

/* Vista previa de una landing dentro de la app, en celular o computadora. */
function LandingPreview({ url }) {
  const [dev, setDev] = useState('mobile')
  const [k, setK] = useState(0.6)
  const box = useRef(null)
  useEffect(() => {
    if (dev !== 'desktop' || !box.current) return
    const ro = new ResizeObserver(([e]) => setK(e.contentRect.width / 1280))
    ro.observe(box.current)
    return () => ro.disconnect()
  }, [dev])
  const href = /^https?:\/\//.test(url) ? url : 'https://' + url
  return (
    <div className="lp">
      <div className="lp-bar">
        <div className="seg">{[['mobile', '📱 Celular'], ['desktop', '💻 Computadora']].map(([k, l]) => <button key={k} className={dev === k ? 'on' : ''} onClick={() => setDev(k)}>{l}</button>)}</div>
        <a className="link sm ellip" href={href} target="_blank" rel="noreferrer">{href.replace(/^https?:\/\//, '')} ↗</a>
      </div>
      <div className={'lp-stage ' + dev}>
        {dev === 'mobile'
          ? <div className="lp-phone"><iframe src={href} title="Landing" /></div>
          : <div className="lp-desk" ref={box}><iframe src={href} title="Landing" style={{ transform: `scale(${k})`, height: 640 / k }} /></div>}
      </div>
      <p className="muted sm">¿No carga o se ve en blanco? <a href={href} target="_blank" rel="noreferrer">Abrila en otra pestaña</a>. Para marcar algo puntual, sacá una captura y adjuntala en el comentario (📎 o pegándola con Ctrl+V).</p>
    </div>
  )
}

function Media({ v }) {
  const src = useSrc(v?.url)
  if (!v) return null
  if (v.content != null) return <div className="script">{v.content}</div>
  if (v.mediaType === 'landing') return <LandingPreview url={v.url} />
  if (v.mediaType === 'link') return <VideoEmbed url={v.url} vertical />
  if (v.mediaType === 'video') return <video className="media" src={src} controls />
  return <img className="media" src={src} alt="" />
}
// En las listas no se descarga nada: la pieza se carga recién al abrir el anuncio.
function Thumb({ v }) {
  const icon = v?.mediaType === 'landing' ? '🌐' : v?.mediaType === 'video' ? '🎬' : v?.mediaType === 'link' ? '🔗' : '🖼'
  const txt = v?.mediaType === 'landing' ? 'Landing page' : v?.mediaType === 'video' ? 'Video' : v?.mediaType === 'link' ? 'Pieza en link' : 'Imagen'
  return <div className="thumb-ph"><span>{icon}</span><small>{txt} · abrir para ver</small></div>
}

export function DeliverableModal({ id, defaults = {}, onClose }) {
  const { view, user, actions } = useStore()
  const d = id && view.deliverables.find((x) => x.id === id)
  const staff = user.role !== 'client'
  const [meta, setMeta] = useState(() => d ? { title: d.title, month: d.month } : { title: '', type: 'guion', month: monthKey(), clientId: view.clients[0]?.id, ...defaults })
  const [draft, setDraft] = useState('')
  const [media, setMedia] = useState(null)
  const [link, setLink] = useState('')
  const [editing, setEditing] = useState(!d)
  const [showV, setShowV] = useState(null)
  const [reject, setReject] = useState(false)
  const [comment, setComment] = useState('')
  const [produce, setProduce] = useState(false)

  if (id && !d) return <Modal title="Entregable no disponible" onClose={onClose}><p>No existe o no tenés acceso.</p></Modal>

  const type = d?.type || meta.type
  const latest = d?.versions[d.versions.length - 1]
  const shown = showV ? d.versions.find((v) => v.n === showV) : latest
  const userName = (uid) => view.users.find((u) => u.id === uid)?.name || '—'

  const submit = (send) => {
    if (!meta.title.trim()) return alert('Poné un título.')
    let payload = null
    if (type === 'guion' && draft.trim() && draft !== latest?.content) payload = { content: draft }
    const project = view.projects.find((p) => p.clientId === (d?.clientId || meta.clientId))
    if (type === 'landing' && link.trim() && link.trim() !== latest?.url) payload = { mediaType: 'landing', url: link.trim() }
    if (type === 'creatividad' && link.trim()) payload = { mediaType: 'link', url: link.trim() }
    else if (type === 'creatividad' && media) {
      const fid = actions.addFile({ ...media, clientId: d?.clientId || meta.clientId, projectId: project?.id, shared: true, kind: 'media' })
      payload = { mediaType: media.mime.startsWith('video') ? 'video' : 'image', url: 'file:' + fid, name: media.name }
    }
    if (!d && !payload) return alert(type === 'guion' ? 'Escribí el guion.' : type === 'landing' ? 'Pegá el link de la landing.' : 'Subí la imagen o pegá el link del video.')
    if (!d && meta.scriptId) { const nid = actions.produceFrom(meta.scriptId, payload, send); onClose(); go(`#/deliverable/${nid}`); return }
    const newId = actions.saveDeliverable(d ? { id: d.id, ...meta } : { ...meta, projectId: project?.id }, payload, send)
    setEditing(false); setDraft(''); setMedia(null); setLink(''); setShowV(null)
    if (!d) { onClose(); go(`#/deliverable/${newId}`) }
  }

  const startEdit = () => { setDraft(latest?.content || ''); setEditing(true) }

  /* ----- Formulario de creación / nueva versión (equipo) ----- */
  const form = (
    <div className="stack">
      {!d && meta.scriptId && (() => {
        const src = view.deliverables.find((x) => x.id === meta.scriptId)
        return <div className="callout"><b>🎬 Pieza para: {src?.title}</b><p className="muted sm">El título y el texto aprobado se toman del guion/copy. Solo subí la imagen o el video.</p>{src && <details className="mt-s"><summary className="sm">Ver texto aprobado</summary><div className="script mt-s">{src.versions[src.versions.length - 1]?.content}</div></details>}</div>
      })()}
      {!d && !meta.scriptId && <div className="grid2">
        <Field label="Cliente"><select value={meta.clientId} onChange={(e) => setMeta({ ...meta, clientId: e.target.value })}>{view.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Tipo"><select value={meta.type} onChange={(e) => setMeta({ ...meta, type: e.target.value })}><option value="guion">Guion</option><option value="creatividad">Creatividad (imagen/video)</option><option value="landing">Landing page</option></select></Field>
      </div>}
      {!meta.scriptId && <div className="grid2">
        <Field label="Título"><input value={meta.title} onChange={(e) => setMeta({ ...meta, title: e.target.value })} placeholder={type === 'guion' ? 'Guion #1 — Hook de dolor' : type === 'landing' ? 'Landing principal' : 'Anuncio #1 — Video testimonio'} /></Field>
        <Field label="Mes de producción"><select value={meta.month} onChange={(e) => setMeta({ ...meta, month: e.target.value })}>{[-2, -1, 0, 1, 2].map((n) => { const m = addMonths(monthKey(), n); return <option key={m} value={m}>{monthLabel(m)}</option> })}</select></Field>
      </div>}
      {type === 'landing'
        ? <Field label={d ? `Nueva versión (${d.versions.length + 1})` : 'Link de la landing'} hint={d ? 'Si corregiste sobre el mismo link, pegalo igual: se guarda como versión nueva.' : 'Ej.: https://cliente.pages.dev'}>
          <input placeholder="https://…" value={link} onChange={(e) => setLink(e.target.value)} />
          {d && <button type="button" className="link sm mt-s" onClick={() => setLink(latest?.url || '')}>Usar el mismo link</button>}
        </Field>
        : type === 'guion'
        ? <Field label={d ? `Versión ${d.versions.length + 1}` : 'Guion'}><textarea rows={10} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={'HOOK: …\n\nDESARROLLO: …\n\nCTA: …'} /></Field>
        : <Field label={d ? `Nueva versión (${d.versions.length + 1})` : 'Pieza'} hint="Imágenes: se comprimen solas. Videos: subilos a Google Drive (compartido con link) y pegá el link abajo.">
          <input type="file" accept="image/*,video/*" onChange={async (e) => { try { setMedia(await readFile(e.target.files[0])) } catch (err) { alert(err.message) } }} />
          {media && (media.mime.startsWith('video') ? <video className="media mt-s" src={media.url} controls /> : <img className="media mt-s" src={media.url} alt="" />)}
          <input className="mt-s" placeholder="…o pegá un link (Google Drive, YouTube, Loom, Vimeo)" value={link} onChange={(e) => setLink(e.target.value)} />
          {link.trim() && <div className="mt-s"><VideoEmbed url={link} vertical /></div>}
        </Field>}
    </div>
  )

  const footer = staff && editing ? <>
    {d && <button className="btn ghost" onClick={() => setEditing(false)}>Cancelar</button>}
    {!d && <button className="btn ghost" onClick={onClose}>Cancelar</button>}
    <span className="grow" />
    <button className="btn" onClick={() => submit(false)}>Guardar borrador</button>
    <button className="btn primary" onClick={() => submit(true)}>Enviar a aprobación</button>
  </> : null

  if (!d) return <Modal title={meta.scriptId ? 'Subir pieza producida' : 'Nuevo entregable'} onClose={onClose} wide footer={footer}>{form}</Modal>

  const client = view.clients.find((c) => c.id === d.clientId)
  if (produce) return <DeliverableModal defaults={{ scriptId: d.id, type: 'creatividad', title: d.title, clientId: d.clientId, month: d.month }} onClose={() => setProduce(false)} />
  return (
    <Modal title={d.title} onClose={onClose} wide footer={footer}>
      <div className="row gap wrap mb">
        <DelivBadge status={d.status} />
        <Badge color="#475569">{type === 'guion' ? '📝 Guion' : type === 'landing' ? '🌐 Landing page' : '🎨 Creatividad'}</Badge>
        <Badge color="#475569">{monthLabel(d.month)}</Badge>
        {staff && <Badge color="#475569">{client?.name}</Badge>}
        <span className="muted sm">Versión {latest?.n}</span>
      </div>

      {editing ? form : <>
        {showV && <div className="callout">Estás viendo la versión {showV}. <button className="link" onClick={() => setShowV(null)}>Ver la última</button></div>}
        <Media v={shown} />
        {d.scriptId && (() => {
          const src = view.deliverables.find((x) => x.id === d.scriptId)
          const txt = src?.versions[src.versions.length - 1]?.content
          return txt ? <div className="mt"><h4>📝 Texto / guion aprobado</h4><div className="script">{txt}</div></div> : null
        })()}
        {staff && d.producedId && (() => {
          const p = view.deliverables.find((x) => x.id === d.producedId)
          return p ? <div className="callout mt">🎬 Ya tiene pieza producida: <button className="link" onClick={() => go(`#/deliverable/${p.id}`)}>{p.title}</button> <DelivBadge status={p.status} /></div> : null
        })()}

        {/* Acciones del cliente */}
        {!staff && d.status === 'aprobacion' && !reject && (
          <div className="decide">
            <p><b>¿Qué te parece?</b> Aprobalo o contanos qué cambiar.</p>
            <div className="row gap wrap">
              <button className="btn success big" onClick={() => { if (confirm('¿Confirmás que querés aprobar esta pieza?')) { actions.decide(d.id, true, ''); onClose() } }}>✓ Aprobar</button>
              <button className="btn big" onClick={() => setReject(true)}>✏️ Solicitar cambios</button>
            </div>
          </div>
        )}
        {!staff && reject && (
          <div className="decide">
            <Field label="¿Qué cambios necesitás?"><textarea rows={4} autoFocus value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Ej.: cambiar el hook por algo más directo, mencionar la promo de 3 cuotas…" /></Field>
            <div className="row gap"><button className="btn ghost" onClick={() => setReject(false)}>Volver</button><button className="btn primary" disabled={!comment.trim()} onClick={() => { actions.decide(d.id, false, comment.trim()); onClose() }}>Enviar solicitud</button></div>
          </div>
        )}
        {!staff && d.status === 'aprobado' && !reject && <div className="callout ok">
          <p>✅ Esta pieza está aprobada. Si la aprobaste sin querer o querés revisarla de nuevo, podés volver atrás.</p>
          <div className="row gap wrap mt-s">
            <button className="btn" onClick={() => { if (confirm('¿Volver esta pieza a "por aprobar"?')) actions.reopenDeliverable(d.id) }}>↩ Volver a revisar</button>
            <button className="btn" onClick={() => setReject(true)}>✏️ Solicitar cambios</button>
          </div>
        </div>}
        {!staff && d.status === 'cambios' && <div className="callout warn">Recibimos tu pedido de cambios. Te avisamos cuando esté la nueva versión.</div>}

        {/* Acciones del equipo */}
        {staff && (
          <div className="row gap wrap mt">
            <button className="btn" onClick={startEdit}>{type === 'guion' ? '✏️ Nueva versión' : '⬆️ Subir nueva versión'}</button>
            {(d.status === 'borrador' || d.status === 'cambios') && <button className="btn primary" onClick={() => actions.saveDeliverable({ id: d.id }, null, true)}>Enviar a aprobación</button>}
            {['borrador', 'cambios', 'aprobacion'].includes(d.status) && <button className="btn success" onClick={() => { if (confirm('¿Aprobar este entregable en nombre del cliente? Queda registrado en el historial.')) { actions.decide(d.id, true, 'Aprobado por el equipo (corrección enviada por el cliente)'); onClose() } }}>✓ Aprobar nosotros</button>}
            {d.status === 'aprobado' && type === 'guion' && !view.deliverables.some((x) => x.id === d.producedId) && <button className="btn primary" onClick={() => setProduce(true)}>🎬 Subir pieza producida</button>}
            {d.status === 'aprobado' && <button className="btn" onClick={() => { if (confirm('¿Volver esta pieza a "por aprobar"? El cliente va a tener que aprobarla de nuevo.')) actions.reopenDeliverable(d.id) }}>↩ Volver a "por aprobar"</button>}
            <span className="grow" />
            <button className="btn danger ghost" onClick={() => { if (confirm('¿Eliminar entregable?')) { actions.deleteDeliverable(d.id); onClose() } }}>Eliminar</button>
          </div>
        )}
        {staff && d.status === 'cambios' && (() => {
          const last = [...d.history].reverse().find((h) => h.action === 'changes')
          return last?.comment ? <div className="callout warn mt">✏️ <b>{userName(last.by)} pidió:</b> {last.comment}</div> : null
        })()}
      </>}

      <div className="grid2 mt">
        <div>
          <h4>Historial</h4>
          <ul className="timeline">
            {[...d.history].reverse().map((h) => (
              <li key={h.id}><b>{ACTION_LABEL[h.action]}</b> · {userName(h.by)}<small className="muted"> · {fmtDateTime(h.at)}</small>{h.comment && h.action !== 'version' && <p className="muted">“{h.comment}”</p>}</li>
            ))}
          </ul>
        </div>
        <div>
          <h4>Versiones</h4>
          <ul className="versions">
            {[...d.versions].reverse().map((v) => (
              <li key={v.n}><button className={'link' + (shown?.n === v.n ? ' strong' : '')} onClick={() => { setEditing(false); setShowV(v.n === latest.n ? null : v.n) }}>Versión {v.n}</button><small className="muted"> · {userName(v.by)} · {fmtDateTime(v.at)}</small></li>
            ))}
          </ul>
        </div>
      </div>
      <h4>Comentarios</h4>
      <Comments targetType="deliverable" targetId={d.id} clientId={d.clientId} />
    </Modal>
  )
}

export function BulkModal({ defaults = {}, onClose }) {
  const { view, actions } = useStore()
  const [clientId, setClientId] = useState(defaults.clientId || view.clients[0]?.id)
  const [month, setMonth] = useState(monthKey())
  const [links, setLinks] = useState('')
  const [send, setSend] = useState(true)
  const list = links.split('\n').map((l) => l.trim()).filter(Boolean)
  const existing = view.deliverables.filter((d) => d.clientId === clientId && d.month === month && d.type === 'creatividad').length
  const save = () => {
    if (!clientId) return alert('Elegí un cliente.')
    if (!list.length) return alert('Pegá al menos un link.')
    const project = view.projects.find((p) => p.clientId === clientId)
    list.forEach((url, i) => actions.saveDeliverable({ clientId, projectId: project?.id, month, type: 'creatividad', title: `Anuncio #${existing + i + 1}` }, { mediaType: 'link', url }, send))
    alert(`${list.length} anuncio${list.length > 1 ? 's' : ''} ${send ? 'enviados a aprobación' : 'guardados como borrador'}.`)
    onClose()
  }
  return (
    <Modal title="Cargar anuncios en lote" onClose={onClose} footer={<><span className="grow" /><button className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn primary" onClick={save}>Cargar {list.length || ''} anuncio{list.length === 1 ? '' : 's'}</button></>}>
      <div className="grid2">
        <Field label="Cliente"><select value={clientId} onChange={(e) => setClientId(e.target.value)}>{view.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Mes"><select value={month} onChange={(e) => setMonth(e.target.value)}>{[-1, 0, 1].map((n) => { const m = addMonths(monthKey(), n); return <option key={m} value={m}>{monthLabel(m)}</option> })}</select></Field>
      </div>
      <Field label="Links de los anuncios" hint="Uno por línea (Google Drive, YouTube, Loom, Vimeo). Se nombran Anuncio #1, #2… y se pueden renombrar después.">
        <textarea className="bulk-list" rows={8} value={links} onChange={(e) => setLinks(e.target.value)} placeholder={'https://drive.google.com/file/d/...\nhttps://drive.google.com/file/d/...'} />
      </Field>
      <label className="check"><input type="checkbox" checked={send} onChange={(e) => setSend(e.target.checked)} /> Enviar directo a aprobación del cliente</label>
    </Modal>
  )
}

/* Descarga de piezas: Drive (foto o video) o imágenes subidas a la app. Los guiones no se descargan. */
const driveId = (u = '') => (u.match(/drive\.google\.com\/file\/d\/([^/?#]+)/) || u.match(/[?&]id=([^&#]+)/) || [])[1]
export const canDownload = (d) => {
  const v = d.versions[d.versions.length - 1]
  return d.type !== 'guion' && !!v && (v.url?.startsWith('file:') || (v.mediaType === 'link' && !!driveId(v.url)))
}
async function downloadPieces(list) {
  let skipped = 0
  for (const d of list) {
    const v = d.versions[d.versions.length - 1]
    if (v?.url?.startsWith('file:')) {
      const url = await loadBlob(v.url.slice(5)).catch(() => null)
      if (!url) { skipped++; continue }
      const a = document.createElement('a'); a.href = url; a.download = `${d.title}.${(url.match(/^data:\w+\/(\w+)/) || [])[1]?.replace('jpeg', 'jpg') || 'jpg'}`
      document.body.appendChild(a); a.click(); a.remove()
    } else if (driveId(v?.url)) {
      // Descarga directa de Drive: la respuesta es un archivo, así que el navegador lo baja sin salir de la app
      // (confirm=t evita el aviso de "no se pudo analizar" de los videos pesados).
      const a = document.createElement('a')
      a.href = `https://drive.usercontent.google.com/download?id=${driveId(v.url)}&export=download&confirm=t`
      document.body.appendChild(a); a.click(); a.remove()
    } else { skipped++; continue }
    await new Promise((r) => setTimeout(r, 1500))
  }
  return skipped
}

export function DelivCard({ d, showClient, picking, picked, onPick }) {
  const { view } = useStore()
  const v = d.versions[d.versions.length - 1]
  const ok = picking && canDownload(d)
  return (
    <button className={'dcard' + (picked ? ' picked' : '') + (picking && !ok ? ' dim' : '')} onClick={() => (picking ? ok && onPick(d.id) : go(`#/deliverable/${d.id}`))}>
      {picking && ok && <span className={'dpick' + (picked ? ' on' : '')}>{picked ? '✓' : ''}</span>}
      <div className="dthumb">
        {d.type === 'guion' ? <p>{v?.content?.slice(0, 140)}</p> : <Thumb v={v} />}
      </div>
      <div className="dbody">
        <b>{d.title}</b>
        <small className="muted">{showClient && view.clients.find((c) => c.id === d.clientId)?.name + ' · '}{d.type === 'guion' ? 'Guion' : d.type === 'landing' ? 'Landing' : 'Creatividad'} · v{v?.n}</small>
        <DelivBadge status={d.status} />
      </div>
    </button>
  )
}

export default function ApprovalsPage({ clientId, embedded }) {
  const { view, user } = useStore()
  const staff = user.role !== 'client'
  const [tab, setTab] = useState(staff ? 'aprobacion' : 'pending')
  const [type, setType] = useState('all')
  const [creating, setCreating] = useState(false)
  const [bulk, setBulk] = useState(false)
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState([])
  const [dl, setDl] = useState('')
  let list = view.deliverables
  if (clientId) list = list.filter((d) => d.clientId === clientId)
  if (type !== 'all') list = list.filter((d) => d.type === type)
  const count = (s) => list.filter((d) => d.status === s).length
  const tabs = staff
    ? [{ id: 'aprobacion', label: 'Esperando cliente', count: count('aprobacion') }, { id: 'cambios', label: 'Cambios solicitados', count: count('cambios') }, { id: 'borrador', label: 'Borradores', count: count('borrador') }, { id: 'aprobado', label: 'Aprobados' }, { id: 'all', label: 'Todos' }]
    : [{ id: 'pending', label: 'Para aprobar', count: count('aprobacion') }, { id: 'all', label: 'Todo' }]
  const shown = list.filter((d) => tab === 'all' || (tab === 'pending' ? d.status === 'aprobacion' : d.status === tab)).sort((a, b) => b.month.localeCompare(a.month) || a.title.localeCompare(b.title, 'es', { numeric: true }))

  return (
    <div>
      {!embedded && <div className="page-h"><div><h1>{staff ? 'Aprobaciones' : 'Aprobaciones'}</h1><p className="muted">{staff ? 'Guiones y creatividades enviados a los clientes.' : 'Revisá y aprobá los guiones y anuncios que preparamos para vos.'}</p></div>
        {staff && <div className="row gap-s"><button className="btn" onClick={() => setBulk(true)}>⧉ Cargar en lote</button><button className="btn primary" onClick={() => setCreating(true)}>+ Nuevo entregable</button></div>}</div>}
      <div className="toolbar">
        <Tabs tabs={tabs} value={tab} onChange={setTab} />
        <select value={type} onChange={(e) => setType(e.target.value)}><option value="all">Guiones y creatividades</option><option value="guion">Solo guiones</option><option value="creatividad">Solo creatividades</option><option value="landing">Solo landings</option></select>
        {staff && !picking && <button className="btn sm" onClick={() => { setPicking(true); setPicked([]); setDl('') }}>⬇ Descargar</button>}
        {embedded && staff && <><button className="btn sm" onClick={() => setBulk(true)}>⧉ En lote</button><button className="btn primary sm" onClick={() => setCreating(true)}>+ Entregable</button></>}
      </div>
      {picking && (() => {
        const avail = shown.filter(canDownload)
        return <div className="pickbar">
          <b>{picked.length} seleccionada{picked.length === 1 ? '' : 's'}</b>
          <button className="link sm" onClick={() => setPicked(picked.length === avail.length ? [] : avail.map((d) => d.id))}>{picked.length === avail.length && avail.length ? 'Quitar todas' : `Seleccionar todas (${avail.length})`}</button>
          <span className="muted sm grow">{dl || 'Solo fotos y videos (de Drive o subidos a la app). Los guiones no se descargan.'}</span>
          <button className="btn sm ghost" onClick={() => { setPicking(false); setPicked([]) }}>Cancelar</button>
          <button className="btn sm primary" disabled={!picked.length || dl.startsWith('Descargando')} onClick={async () => {
            setDl(`Descargando ${picked.length}… si el navegador pregunta, permití descargas múltiples.`)
            const skipped = await downloadPieces(shown.filter((d) => picked.includes(d.id)))
            setDl(skipped ? `Listo. ${skipped} no se pudieron descargar.` : '✓ Listo: revisá tu carpeta de Descargas.')
          }}>⬇ Descargar {picked.length || ''}</button>
        </div>
      })()}
      {shown.length ? <div className="dgrid">{shown.map((d) => <DelivCard key={d.id} d={d} showClient={staff && !clientId} picking={picking} picked={picked.includes(d.id)} onPick={(id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))} />)}</div>
        : <Empty icon="🎉" title={tab === 'pending' ? 'No tenés nada pendiente de aprobar' : 'Nada por acá'} />}
      {creating && <DeliverableModal defaults={clientId ? { clientId } : {}} onClose={() => setCreating(false)} />}
      {bulk && <BulkModal defaults={clientId ? { clientId } : {}} onClose={() => setBulk(false)} />}
    </div>
  )
}
export { DELIV_STATUS }
