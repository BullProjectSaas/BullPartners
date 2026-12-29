import { createContext, useContext, useEffect, useMemo, useState, useCallback, useRef } from 'react'
import { onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, sendPasswordResetEmail } from 'firebase/auth'
import { collection, doc, onSnapshot, query, where, writeBatch, setDoc, getDoc, deleteDoc, deleteField } from 'firebase/firestore'
import { auth, auth2, fs } from './firebase.js'

/* ============================================================
   Capa de datos de MetaFlash.
   Hoy persiste en localStorage (modo demo, un solo navegador).
   Todas las mutaciones pasan por `actions`, así que cambiar a
   Firebase/Firestore es reemplazar load/save sin tocar la UI.
   ============================================================ */


/* Script central: configuración (solo admins) y llamadas de administración. */
export async function getIntegration() {
  const s = await getDoc(doc(fs, 'meta', 'integration'))
  return s.exists() ? s.data() : { url: '', adminKey: '' }
}
export const saveIntegration = (v) => setDoc(doc(fs, 'meta', 'integration'), v).then(() => setDoc(doc(fs, 'meta', 'public'), { scriptUrl: v.url || '' }))
/* URL del script central para cosas que puede pedir cualquier usuario (por ahora: mails de menciones). */
let publicUrl = null
async function scriptUrlPublic() {
  if (publicUrl) return publicUrl
  const s = await getDoc(doc(fs, 'meta', 'public')).catch(() => null)
  publicUrl = s?.exists() ? s.data().scriptUrl : ''
  return publicUrl
}
/* Mail a las personas arrobadas (lo manda el script con Gmail; si falla, queda igual el aviso en la campanita). */
export async function sendMentionMails(emails, text, title, link) {
  try {
    const base = await scriptUrlPublic()
    if (!base || !emails.length || !auth.currentUser) return
    const t = await auth.currentUser.getIdToken()
    const q = new URLSearchParams({ action: 'mention', t, to: emails.join(','), text: text.slice(0, 800), title: (title || '').slice(0, 120), path: link.replace(/^#/, '') })
    await fetch(`${base}?${q}`, { redirect: 'follow' })
  } catch (e) { console.warn('mail de mención:', e.message) }
}
/* Token de CAPI guardado hasta que el cliente tenga planilla (solo admins lo pueden leer). */
export const getPendingSecret = async (key) => { const s = await getDoc(doc(fs, 'clientSecrets', key)); return s.exists() ? s.data() : null }
export const savePendingSecret = (key, v) => setDoc(doc(fs, 'clientSecrets', key), v)
export const deletePendingSecret = (key) => deleteDoc(doc(fs, 'clientSecrets', key))
/* ---------- Llamadas al script central (blindadas) ----------
   · Máximo 4 pedidos a la vez (Apps Script corta si hay demasiados simultáneos).
   · Corte a los 60 s para que nada quede "cargando" para siempre.
   · Las lecturas se reintentan solas ante fallas de red o del servidor, y pedidos idénticos se comparten.
   · Las escrituras (vender, calificar…) nunca se reintentan solas: así no se duplican. */
const READS = new Set(['ping', 'find', 'rows', 'spend', 'meta', 'summary', 'config', 'accounts', 'test'])
const MAX_PAR = 4
let running = 0
const waiting = []
const slot = () => (running < MAX_PAR ? (running++, Promise.resolve()) : new Promise((r) => waiting.push(r)))
const release = () => { const n = waiting.shift(); if (n) n(); else running-- }
const inflight = new Map()
const recent = new Map() // caché corta de lecturas (60 s)
const TRANSIENT = /Service invoked too many times|Servicio invocado demasiadas veces|Lock|timed out|tiempo|temporarily|temporalmente|rate|demasiadas|limit|Internal error|interno|\(código (4|17|32|613|80004)\b|try again|intent/i
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/* Copia guardada en el navegador de la última respuesta (para mostrar métricas al instante). */
const LS = 'mf:c:'
function lsGet(url) { try { const v = JSON.parse(localStorage.getItem(LS + url)); return v && Date.now() - v.at < 3 * 86400000 ? v.data : null } catch { return null } }
function lsPut(url, data) {
  try {
    const s = JSON.stringify({ at: Date.now(), data })
    if (s.length > 400000) return
    try { localStorage.setItem(LS + url, s) } catch {
      Object.keys(localStorage).filter((k) => k.startsWith(LS)).forEach((k) => localStorage.removeItem(k))
      localStorage.setItem(LS + url, s)
    }
  } catch { /* sin almacenamiento: no pasa nada */ }
}

async function callScript(base, params, msgs, opts = {}) {
  const url = `${base}?${new URLSearchParams(params)}`
  const read = READS.has(params.action)
  if (read && opts.stale) return lsGet(url)
  if (read) {
    const hit = recent.get(url)
    if (hit && Date.now() - hit.at < 60000) return hit.data
    if (inflight.has(url)) return inflight.get(url)
  }
  const run = (async () => {
    let lastErr
    for (let attempt = 0; attempt < (read ? 3 : 1); attempt++) {
      if (attempt) await sleep(1500 * attempt + Math.random() * 800)
      await slot()
      const ctl = new AbortController()
      const timer = setTimeout(() => ctl.abort(), 60000)
      try {
        let res
        try { res = await fetch(url, { signal: ctl.signal, redirect: 'follow' }) } catch (e) {
          lastErr = new Error(e.name === 'AbortError' ? 'La conexión tardó demasiado en responder. Probá de nuevo en un momento.' : msgs.network)
          lastErr.transient = true
          continue
        }
        const text = await res.text()
        let data
        try { data = JSON.parse(text) } catch {
          lastErr = new Error(/<html|<!doctype/i.test(text) && /accounts\.google|signin|ServiceLogin/i.test(text) ? msgs.auth : msgs.weird)
          lastErr.transient = res.status >= 500 || res.status === 429
          if (lastErr.transient) continue
          throw lastErr
        }
        if (data && data.error) {
          lastErr = new Error(data.error)
          if (read && TRANSIENT.test(data.error)) { lastErr.transient = true; continue }
          throw lastErr
        }
        if (read) { recent.set(url, { at: Date.now(), data }); if (['rows', 'spend', 'meta'].includes(params.action)) lsPut(url, data) }
        return data
      } finally { clearTimeout(timer); release() }
    }
    throw lastErr
  })()
  if (read) { inflight.set(url, run); run.finally(() => inflight.delete(url)) }
  return run
}
/* Después de una escritura, las lecturas del mismo cliente se vuelven a pedir (datos frescos). */
export const clearScriptCache = () => recent.clear()

export async function adminApi(integ, params) {
  if (!integ?.url || !integ?.adminKey) throw new Error('Primero configurá la conexión en Ajustes → Equipo → "Conexión con Meta y planillas".')
  return callScript(integ.url.trim(), { ...params, admin: integ.adminKey }, {
    network: 'No se pudo conectar con el script central. Revisá tu internet o la URL.',
    auth: 'El script central pide iniciar sesión: publicalo con acceso "Cualquier usuario".',
    weird: 'El script central respondió algo inesperado. ¿Está publicado para "Cualquier usuario"?',
  })
}

/* Conexión con la planilla de leads del cliente (Apps Script publicado como aplicación web). */
/* opts.stale = true: devuelve al instante la última copia guardada (o null), sin ir a internet. */
export async function sheetApi(client, params, opts) {
  if (!client?.salesUrl) throw new Error('Este cliente todavía no tiene conectada su planilla de leads.')
  const stale = opts?.stale
  const data = await callScript(client.salesUrl.trim(), { ...params, key: client.salesKey || '' }, {
    network: 'No se pudo conectar con la planilla. Revisá tu internet y probá de nuevo.',
    auth: 'La conexión pide iniciar sesión: el script tiene que estar publicado con acceso "Cualquier usuario".',
    weird: 'La planilla respondió algo inesperado. Probá de nuevo en un momento.',
  }, { stale })
  if (stale) return data
  if (!READS.has(params.action)) clearScriptCache()
  return data
}
export const fmtMoney = (n) => '$' + Math.round(Number(n) || 0).toLocaleString('es-AR')
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
export const now = () => new Date().toISOString()
export const monthKey = (d = new Date()) => {
  const x = typeof d === 'string' ? new Date(d) : d
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`
}
export const addMonths = (mk, n) => {
  const [y, m] = mk.split('-').map(Number)
  return monthKey(new Date(y, m - 1 + n, 1))
}
export const monthLabel = (mk) => {
  const [y, m] = mk.split('-').map(Number)
  const s = new Date(y, m - 1, 1).toLocaleDateString('es-AR', { month: 'long', year: 'numeric' })
  return s.charAt(0).toUpperCase() + s.slice(1)
}
const shiftDate = (iso, n) => {
  if (!iso) return iso
  const d = new Date(iso + 'T12:00:00')
  d.setMonth(d.getMonth() + n)
  return d.toISOString().slice(0, 10)
}

export const TASK_STATUS = [
  { id: 'pendiente', label: 'Pendiente', color: '#8A94A6' },
  { id: 'progreso', label: 'En progreso', color: '#3B82F6' },
  { id: 'revision', label: 'En revisión', color: '#D97706' },
  { id: 'completada', label: 'Completada', color: '#16A34A' },
]
export const PRIORITY = [
  { id: 'baja', label: 'Baja', color: '#8A94A6' },
  { id: 'media', label: 'Media', color: '#3B82F6' },
  { id: 'alta', label: 'Alta', color: '#DC2626' },
]
export const DELIV_STATUS = {
  borrador: { label: 'Borrador', color: '#8A94A6' },
  aprobacion: { label: 'Esperando aprobación', color: '#D97706' },
  cambios: { label: 'Cambios solicitados', color: '#DC2626' },
  aprobado: { label: 'Aprobado', color: '#16A34A' },
}
export const PROJECT_STATUS = {
  activo: { label: 'Activo', color: '#16A34A' },
  pausado: { label: 'Pausado', color: '#D97706' },
  finalizado: { label: 'Finalizado', color: '#8A94A6' },
}

/* ---------------- Permisos ---------------- */
export function scopeFor(db, user) {
  if (!user) return null
  if (user.role === 'admin') return { ...db, tasks: db.tasks.filter((t) => !t.locked), allTasks: db.tasks, clientIds: db.clients.map((c) => c.id), notifications: db.notifications.filter((n) => n.userId === user.id) }
  if (user.role === 'team') {
    const ids = new Set([
      ...db.projects.filter((p) => p.ownerId === user.id).map((p) => p.clientId),
      ...db.tasks.filter((t) => t.assigneeId === user.id).map((t) => t.clientId),
    ])
    return filterBy(db, ids, false, user)
  }
  return filterBy(db, new Set([user.clientId]), true, user)
}
function filterBy(db, ids, isClient, user) {
  const inC = (x) => ids.has(x.clientId)
  return {
    ...db,
    clientIds: [...ids],
    clients: db.clients.filter((c) => ids.has(c.id)),
    projects: db.projects.filter(inC),
    tasks: db.tasks.filter((t) => inC(t) && !t.locked && (!isClient || t.visibleToClient)),
    allTasks: db.tasks.filter((t) => inC(t) && (!isClient || t.visibleToClient)),
    deliverables: db.deliverables.filter((d) => inC(d) && (!isClient || d.status !== 'borrador')),
    reports: db.reports.filter((r) => inC(r) && (!isClient || r.published)),
    files: db.files.filter((f) => inC(f) && (!isClient || f.shared)),
    comments: db.comments.filter((c) => inC(c) && (!isClient || !c.internal)),
    news: db.news.filter(inC),
    notifications: db.notifications.filter((n) => n.userId === user.id),
    users: db.users,
  }
}

/* ---------------- Derivados ---------------- */
export function projectProgress(tasks, projectId) {
  const t = tasks.filter((x) => x.projectId === projectId)
  if (!t.length) return 0
  return Math.round((t.filter((x) => x.status === 'completada').length / t.length) * 100)
}
export function monthSummary(db, client, mk) {
  const ads = db.deliverables.filter((d) => d.clientId === client.id && d.month === mk && d.type === 'creatividad')
  const approved = ads.filter((d) => d.status === 'aprobado').length
  const waiting = ads.filter((d) => d.status === 'aprobacion').length
  const changes = ads.filter((d) => d.status === 'cambios').length
  const total = ads.length
  const report = db.reports.find((r) => r.clientId === client.id && r.month === mk && r.published)
  const tasks = db.tasks.filter((t) => t.clientId === client.id && t.month === mk)
  const done = tasks.filter((t) => t.status === 'completada').length
  return { total, approved, waiting, changes, report, tasks: tasks.length, done, pct: total ? Math.round((approved / total) * 100) : 0 }
}

/* ---------------- Contexto (Firebase) ---------------- */
const Ctx = createContext(null)
/* Contenido de archivos: se baja solo cuando se muestra, y queda en memoria. */
export const blobCache = new Map()
const blobLoads = new Map()
export function loadBlob(id) {
  if (blobCache.has(id)) return Promise.resolve(blobCache.get(id))
  if (!blobLoads.has(id)) blobLoads.set(id, getDoc(doc(fs, 'blobs', id)).then((s) => { const u = s.exists() ? s.data().url : null; if (u) blobCache.set(id, u); return u }).finally(() => blobLoads.delete(id)))
  return blobLoads.get(id)
}
/* Pasa los archivos viejos (con el contenido adentro) a "blobs", de a uno y en segundo plano. */
let migrating = false
export async function migrateFiles(files) {
  if (migrating) return
  migrating = true
  try {
    for (const f of files.filter((x) => x.url?.startsWith('data:'))) {
      await setDoc(doc(fs, 'blobs', f.id), { url: f.url, clientId: f.clientId || null })
      blobCache.set(f.id, f.url)
      await setDoc(doc(fs, 'files', f.id), { url: deleteField(), blob: true }, { merge: true })
    }
  } catch (e) { console.warn('migración de archivos pausada:', e.code || e.message) } finally { migrating = false }
}
export const COLLECTIONS = ['clients', 'projects', 'tasks', 'deliverables', 'reports', 'files', 'comments', 'notifications', 'news', 'users', 'workflows', 'billing', 'charges', 'pins']
export const OWNERS = ['leonellallanapersonal@gmail.com']
const empty = () => Object.fromEntries(COLLECTIONS.map((k) => [k, []]))
const clean = (o) => JSON.parse(JSON.stringify(o)) // quita undefined (Firestore no los acepta)
/* Tolera perfiles cargados a mano: "Role ", " admin", sin nombre, etc. */
function normUser(raw, id) {
  const u = {}
  for (const [k, v] of Object.entries(raw || {})) u[k.trim().replace(/^./, (c) => c.toLowerCase())] = typeof v === 'string' ? v.trim() : v
  const role = String(u.role || '').toLowerCase()
  return { ...u, id, role: ['admin', 'team', 'client'].includes(role) ? role : 'client', name: u.name || u.email || 'Usuario', email: u.email || '' }
}

export function StoreProvider({ children }) {
  const [db, setDb] = useState(empty)
  const dbRef = useRef(db)
  const [authUser, setAuthUser] = useState(undefined) // undefined = cargando
  const [profile, setProfile] = useState(undefined)
  const [profileError, setProfileError] = useState('')
  dbRef.current = db

  useEffect(() => onAuthStateChanged(auth, (u) => { setAuthUser(u); if (!u) { setProfile(null); setDb(empty()) } }), [])

  // Perfil del usuario logueado (rol, cliente)
  useEffect(() => {
    if (!authUser) return
    setProfile(undefined)
    const key = (authUser.email || '').toLowerCase()
    return onSnapshot(doc(fs, 'users', key), { includeMetadataChanges: true }, (s) => {
      setProfileError('')
      const isOwner = OWNERS.includes(key)
      if (!s.exists() && isOwner) {
        // Dueño sin perfil: entra igual como admin y se le recrea el perfil en segundo plano.
        const own = { id: key, name: 'Leonel', email: key, role: 'admin' }
        setProfile((prev) => (prev?.id === own.id ? prev : own))
        if (!s.metadata.fromCache) setDoc(doc(fs, 'users', key), own).catch(() => {})
        return
      }
      if (s.metadata.hasPendingWrites) return
      if (!s.exists() && s.metadata.fromCache) return // esperar respuesta del servidor
      const n = s.exists() ? normUser(s.data(), s.id) : null
      setProfile((prev) => (JSON.stringify(prev) === JSON.stringify(n) ? prev : n))
    }, (e) => { setProfileError(e.code || e.message); setProfile(null) })
  }, [authUser])

  // Suscripciones en tiempo real según el rol
  useEffect(() => {
    if (!profile) return
    const cid = profile.clientId
    const staff = profile.role !== 'client'
    const parts = {}
    const put = (key, part, list) => {
      parts[key] ||= {}
      parts[key][part] = list
      const merged = new Map()
      Object.values(parts[key]).flat().forEach((x) => merged.set(x.id, x))
      setDb((prev) => ({ ...prev, [key]: [...merged.values()] }))
    }
    const sub = (key, q, part = 'all') => onSnapshot(q, (snap) => put(key, part, snap.docs.map((d) => (key === 'users' ? normUser(d.data(), d.id) : { ...d.data(), id: d.id }))), (e) => console.error(key, e))
    const C = (k) => collection(fs, k)
    let unsubs
    if (staff) {
      const adminOnly = ['billing', 'charges', 'pins']
      unsubs = COLLECTIONS.filter((k) => k !== 'notifications' && (profile.role === 'admin' || !adminOnly.includes(k))).map((k) => sub(k, C(k)))
      unsubs.push(sub('notifications', query(C('notifications'), where('userId', '==', profile.id))))
    } else {
      unsubs = [
        onSnapshot(doc(fs, 'clients', cid), (s) => put('clients', 'all', s.exists() ? [{ ...s.data(), id: s.id }] : [])),
        sub('projects', query(C('projects'), where('clientId', '==', cid))),
        sub('news', query(C('news'), where('clientId', '==', cid))),
        sub('tasks', query(C('tasks'), where('clientId', '==', cid), where('visibleToClient', '==', true))),
        sub('deliverables', query(C('deliverables'), where('clientId', '==', cid), where('status', 'in', ['aprobacion', 'cambios', 'aprobado']))),
        sub('reports', query(C('reports'), where('clientId', '==', cid), where('published', '==', true))),
        sub('files', query(C('files'), where('clientId', '==', cid), where('shared', '==', true))),
        sub('comments', query(C('comments'), where('clientId', '==', cid), where('internal', '==', false))),
        sub('notifications', query(C('notifications'), where('userId', '==', profile.id))),
        sub('users', query(C('users'), where('role', 'in', ['admin', 'team'])), 'staff'),
        onSnapshot(doc(fs, 'users', profile.id), (s) => put('users', 'me', s.exists() ? [normUser(s.data(), s.id)] : [])),
      ]
    }
    return () => unsubs.forEach((u) => u())
  }, [profile?.id, profile?.role, profile?.clientId]) // eslint-disable-line

  // El admin publica la URL del script para que todos puedan pedir los mails de menciones.
  useEffect(() => {
    if (profile?.role !== 'admin') return
    getIntegration().then(async (i) => {
      if (!i.url) return
      const cur = await getDoc(doc(fs, 'meta', 'public')).catch(() => null)
      if (cur?.data()?.scriptUrl !== i.url) await setDoc(doc(fs, 'meta', 'public'), { scriptUrl: i.url })
    }).catch(() => {})
  }, [profile?.role])

  // Mantenimiento en segundo plano: archivos viejos a "blobs" y limpieza de avisos viejos ya leídos.
  const filesN = db.files.length
  useEffect(() => {
    if (profile?.role !== 'admin' && profile?.role !== 'team') return
    const t = setTimeout(() => {
      if (profile.role === 'admin') migrateFiles(dbRef.current.files)
      const old = new Date(Date.now() - 30 * 86400000).toISOString()
      const del = dbRef.current.notifications.filter((n) => n.read && (n.at || '') < old).slice(0, 300)
      if (del.length) { const b = writeBatch(fs); del.forEach((n) => b.delete(doc(fs, 'notifications', n.id))); b.commit().catch(() => {}) }
    }, 6000)
    return () => clearTimeout(t)
  }, [filesN, profile?.role]) // eslint-disable-line

  // Avanza los flujos (lo hace cualquier miembro del equipo con la app abierta).
  useEffect(() => {
    if (profile && profile.role !== 'client' && flowsReady(db.tasks).length) actionsRef.current?.advanceFlows()
  }, [db.tasks, profile?.role]) // eslint-disable-line
  const actionsRef = useRef(null)

  const user = profile || null
  const view = useMemo(() => scopeFor(db, user), [db, user])

  // Aplica la mutación localmente (optimista) y escribe en Firestore solo lo que cambió.
  const mutate = useCallback((fn) => {
    const prev = dbRef.current
    const next = structuredClone(prev)
    const out = fn(next)
    dbRef.current = next
    setDb(next)
    // Solo se escriben los campos que cambiaron: si dos personas editan cosas distintas
    // del mismo cliente/tarea a la vez, no se pisan entre sí.
    const ops = []
    for (const k of COLLECTIONS) {
      const before = new Map(prev[k].map((x) => [x.id, x]))
      for (const x of next[k]) {
        const old = before.get(x.id)
        if (old && JSON.stringify(old) === JSON.stringify(x)) continue
        const a = clean(x)
        if (!old) { ops.push((b) => b.set(doc(fs, k, x.id), a)); continue }
        const o = clean(old)
        const keys = [...new Set([...Object.keys(a), ...Object.keys(o)])].filter((f) => JSON.stringify(a[f]) !== JSON.stringify(o[f]))
        if (!keys.length) continue
        const data = {}
        for (const f of keys) data[f] = f in a ? a[f] : deleteField()
        ops.push((b) => b.set(doc(fs, k, x.id), data, { mergeFields: keys }))
      }
      const ids = new Set(next[k].map((x) => x.id))
      for (const id of before.keys()) if (!ids.has(id)) ops.push((b) => b.delete(doc(fs, k, id)))
    }
    // Firestore acepta hasta 500 operaciones por lote: se parte en tandas.
    const commitAll = async () => {
      for (let i = 0; i < ops.length; i += 400) {
        const chunk = ops.slice(i, i + 400)
        for (let attempt = 0; ; attempt++) {
          const b = writeBatch(fs)
          chunk.forEach((op) => op(b))
          try { await b.commit(); break } catch (e) {
            if (attempt < 2 && ['unavailable', 'deadline-exceeded', 'resource-exhausted', 'aborted'].includes(e.code)) { await new Promise((r) => setTimeout(r, 1000 * (attempt + 1))); continue }
            throw e
          }
        }
      }
    }
    if (ops.length) commitAll().catch((e) => {
      console.error(e)
      alert(e.code === 'permission-denied' ? 'No tenés permiso para hacer ese cambio.' : 'No se pudo guardar el último cambio (' + (e.code || e.message) + '). Revisá tu internet y recargá la página antes de seguir.')
    })
    return out
  }, [])

  const actions = useMemo(() => buildActions(mutate, () => user, () => dbRef.current), [mutate, user])
  actionsRef.current = actions

  // Migración: perfiles viejos guardados por ID interno pasan a guardarse por email.
  const migrated = useRef(new Set())
  useEffect(() => {
    if (profile?.role !== 'admin') return
    const legacy = db.users.filter((u) => u.email && u.id !== u.email.toLowerCase() && !migrated.current.has(u.id))
    if (!legacy.length) return
    legacy.forEach((u) => migrated.current.add(u.id))
    mutate((d) => {
      for (const u of legacy) {
        const nid = u.email.toLowerCase()
        d.users = d.users.filter((x) => x.id !== u.id && x.id !== nid)
        d.users.push({ ...u, id: nid, email: nid })
        d.tasks.forEach((t) => { if (t.assigneeId === u.id) t.assigneeId = nid })
        d.projects.forEach((p) => { if (p.ownerId === u.id) p.ownerId = nid })
      }
    })
  }, [db.users, profile?.role]) // eslint-disable-line


  const login = async (email, password) => {
    try { await signInWithEmailAndPassword(auth, email.trim(), password); return null } catch (e) { return authError(e) }
  }
  // Primer acceso: crea el administrador inicial (solo funciona una vez; lo controlan las reglas).
  const bootstrap = async (name, email, password) => {
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password)
      const b = writeBatch(fs)
      b.set(doc(fs, 'users', cred.user.uid), { id: cred.user.uid, name, email: email.trim(), role: 'admin' })
      b.set(doc(fs, 'meta', 'setup'), { by: cred.user.uid, at: now() })
      await b.commit()
      return null
    } catch (e) {
      if (auth.currentUser) await signOut(auth)
      return e.code === 'permission-denied' ? 'Ya existe un administrador. Pedile que te cree el acceso.' : authError(e)
    }
  }
  const logout = () => signOut(auth)
  const loading = authUser === undefined || (authUser && profile === undefined)
  const noProfile = authUser && profile === null

  return <Ctx.Provider value={{ db, view, user, actions, login, logout, bootstrap, loading, noProfile, authUser, profileError }}>{children}</Ctx.Provider>
}
export const useStore = () => useContext(Ctx)

export function authError(e) {
  const m = {
    'auth/invalid-credential': 'Email o contraseña incorrectos.', 'auth/wrong-password': 'Email o contraseña incorrectos.', 'auth/user-not-found': 'Email o contraseña incorrectos.',
    'auth/email-already-in-use': 'Ese email ya tiene una cuenta.', 'auth/weak-password': 'La contraseña debe tener al menos 6 caracteres.',
    'auth/invalid-email': 'El email no es válido.', 'auth/too-many-requests': 'Demasiados intentos. Probá en unos minutos.',
  }
  return m[e.code] || e.message
}

/* Crea una cuenta de acceso (Auth + perfil) sin cerrar la sesión actual. */
/* El perfil se guarda por email: si el email ya tenía cuenta (ej. un cliente borrado),
   se reutiliza y se le manda un email para que elija su contraseña. */
export async function createAccount({ name, email, password, role, clientId }) {
  const key = email.trim().toLowerCase()
  let existed = false
  try {
    await createUserWithEmailAndPassword(auth2, key, password)
    await signOut(auth2)
  } catch (e) {
    if (e.code !== 'auth/email-already-in-use') throw e
    existed = true
  }
  await setDoc(doc(fs, 'users', key), clean({ id: key, name, email: key, role, clientId }))
  if (existed) {
    await sendPasswordResetEmail(auth, key).catch(() => {})
    alert(`${key} ya tenía una cuenta de antes, así que la contraseña que pusiste no se aplicó. Le enviamos un email para que elija una nueva.`)
  }
  return key
}
export const sendReset = (email) => sendPasswordResetEmail(auth, email)

/* Bloques listos para activarse: el bloque anterior del mismo flujo está completo. */
export function flowsReady(tasks) {
  const flows = {}
  for (const t of tasks) if (t.flowId) (flows[t.flowId] ||= []).push(t)
  const out = []
  for (const [flowId, ts] of Object.entries(flows)) {
    const lockedIdx = ts.filter((t) => t.locked).map((t) => t.blockIndex)
    if (!lockedIdx.length) continue
    const next = Math.min(...lockedIdx)
    if (ts.filter((t) => t.blockIndex < next).every((t) => t.status === 'completada')) out.push({ flowId, blockIndex: next })
  }
  return out
}

/* ---------------- Acciones + notificaciones ---------------- */
function buildActions(mutate, getUser, getDb) {
  const me = () => getUser()?.id
  const notify = (db, userIds, text, link, exclude = me()) => {
    for (const id of new Set(userIds)) {
      if (!id || id === exclude) continue
      db.notifications.unshift({ id: uid(), userId: id, text, link, at: now(), read: false })
    }
  }
  const staffFor = (db, clientId) => {
    const p = db.projects.filter((x) => x.clientId === clientId).map((x) => x.ownerId)
    return [...db.users.filter((u) => u.role === 'admin').map((u) => u.id), ...p]
  }
  const activate = (db, t) => {
    t.locked = false
    t.activatedAt = now()
    if (t.dueDays != null && !isNaN(t.dueDays)) {
      const d = new Date(); d.setDate(d.getDate() + Number(t.dueDays))
      t.due = d.toISOString().slice(0, 10); t.month = monthKey(d)
    }
    if (t.assigneeId) notify(db, [t.assigneeId], `Nueva tarea (${t.flowName} · ${t.blockName}): "${t.title}"`, `#/task/${t.id}`, null)
  }
  const clientUsers = (db, clientId) => db.users.filter((u) => u.role === 'client' && u.clientId === clientId).map((u) => u.id)

  return {
    /* Clientes */
    /* Devuelve un mensaje de error o null */
    async saveClient(c, login, flows = []) {
      const id = mutate((db) => {
        if (c.id) { Object.assign(db.clients.find((x) => x.id === c.id), c); return c.id }
        const nc = { joinedAt: new Date().toISOString().slice(0, 10), ...c, id: uid(), createdAt: now(), status: c.status || 'activo' }
        db.clients.push(nc)
        return nc.id
      })
      let err = null
      if (login?.email) {
        const ex = getDb().users.find((u) => u.role === 'client' && u.clientId === id)
        try {
          if (ex) {
            if (login.name && login.name !== ex.name) mutate((db) => { db.users.find((u) => u.id === ex.id).name = login.name })
          } else {
            const key = await createAccount({ name: login.name || c.contact || c.name, email: login.email, password: login.password, role: 'client', clientId: id })
            // que el usuario del cliente ya exista localmente para asignarle tareas del flujo
            if (!getDb().users.some((u) => u.id === key)) mutate((db) => { db.users.push({ id: key, name: login.name || c.contact || c.name, email: key, role: 'client', clientId: id }) })
          }
        } catch (e) { err = authError(e) }
      }
      if (flows.length) this.applyWorkflows(id, flows)
      return err
    },
    deleteClient(id) {
      mutate((db) => {
        for (const k of ['projects', 'tasks', 'deliverables', 'reports', 'files', 'comments', 'news']) db[k] = db[k].filter((x) => x.clientId !== id)
        const gone = db.users.filter((u) => u.clientId === id).map((u) => u.id)
        db.users = db.users.filter((u) => u.clientId !== id)
        db.notifications = db.notifications.filter((n) => !gone.includes(n.userId))
        db.clients = db.clients.filter((c) => c.id !== id)
      })
    },
    addManualSale(clientId, sale) {
      mutate((db) => { const c = db.clients.find((x) => x.id === clientId); if (c) c.manualSales = [...(c.manualSales || []), { ...sale, id: uid(), by: me(), at: now() }] })
    },
    deleteManualSale(clientId, id) {
      mutate((db) => { const c = db.clients.find((x) => x.id === clientId); if (c) c.manualSales = (c.manualSales || []).filter((m) => m.id !== id) })
    },
    saveCampaignNotes(clientId, campaign) {
      mutate((db) => { const c = db.clients.find((x) => x.id === clientId); if (c) c.campaign = campaign })
    },
    setAdsStatus(clientId, adsStatus, adsCampaigns) {
      mutate((db) => { const c = db.clients.find((x) => x.id === clientId); if (c) Object.assign(c, { adsStatus, adsCampaigns, adsStatusAt: now() }) })
    },
    /* Finanzas (solo administradores) */
    setBilling(clientId, b) {
      mutate((db) => {
        const cur = db.billing.find((x) => x.id === clientId)
        if (cur) Object.assign(cur, b)
        else db.billing.push({ since: monthKey(), ...b, id: clientId, clientId })
        // Si el primer cobro se corrió para más adelante, se borran los abonos impagos anteriores.
        if (b.since) db.charges = db.charges.filter((ch) => !(ch.clientId === clientId && ch.type === 'abono' && ch.month < b.since && !(ch.payments || []).length))
      })
    },
    /* Crea el cobro del mes de cada abono activo, si todavía no existe. */
    ensureCharges(month) {
      const db0 = getDb()
      const missing = db0.billing.filter((b) => Number(b.amount) > 0 && (b.since || '0000') <= month &&
        db0.clients.some((c) => c.id === b.clientId && c.status === 'activo') &&
        !db0.charges.some((ch) => ch.clientId === b.clientId && ch.month === month && ch.type === 'abono'))
      if (!missing.length) return
      mutate((db) => {
        for (const b of missing) {
          const [y, m] = month.split('-').map(Number)
          const last = new Date(y, m, 0).getDate()
          const due = `${month}-${String(Math.min(Number(b.dueDay) || 10, last)).padStart(2, '0')}`
          db.charges.push({ id: uid(), clientId: b.clientId, month, type: 'abono', concept: `${b.concept || 'Abono mensual'} · ${monthLabel(month)}`, amount: Number(b.amount), due, payments: [], createdAt: now() })
        }
      })
    },
    saveCharge(ch) {
      let id = ch.id
      mutate((db) => {
        if (ch.id) Object.assign(db.charges.find((x) => x.id === ch.id), ch)
        else { id = uid(); db.charges.push({ type: 'extra', payments: [], ...ch, id, createdAt: now() }) }
      })
      return id
    },
    /* Pines de cambio en las métricas (solo administradores). */
    addPin(p) { mutate((db) => { db.pins.push({ id: uid(), ...p, by: me(), at: now() }) }) },
    deletePin(id) { mutate((db) => { db.pins = db.pins.filter((x) => x.id !== id) }) },
    /* Pieza producida a partir de un guion/copy aprobado: hereda título, texto y cliente. */
    produceFrom(scriptId, payload, send) {
      const src = getDb().deliverables.find((x) => x.id === scriptId)
      if (!src) return null
      const id = this.saveDeliverable({ clientId: src.clientId, projectId: src.projectId, month: src.month, title: src.title, type: 'creatividad', scriptId }, payload, send)
      mutate((db) => { const s = db.deliverables.find((x) => x.id === scriptId); if (s) s.producedId = id })
      return id
    },
    deleteCharge(id) { mutate((db) => { db.charges = db.charges.filter((c) => c.id !== id) }) },
    addPayment(chargeId, pay) {
      mutate((db) => { const c = db.charges.find((x) => x.id === chargeId); c.payments = [...(c.payments || []), { id: uid(), ...pay, by: me(), at: now() }] })
    },
    deletePayment(chargeId, payId) {
      mutate((db) => { const c = db.charges.find((x) => x.id === chargeId); c.payments = (c.payments || []).filter((p) => p.id !== payId) })
    },
    /* Flujos de trabajo (plantillas de bloques de tareas encadenados) */
    saveWorkflow(w) {
      let id = w.id
      mutate((db) => {
        if (w.id) Object.assign(db.workflows.find((x) => x.id === w.id), w)
        else { id = uid(); db.workflows.push({ ...w, id, createdAt: now() }) }
      })
      return id
    },
    deleteWorkflow(id) { mutate((db) => { db.workflows = db.workflows.filter((w) => w.id !== id) }) },
    applyWorkflows(clientId, workflowIds) {
      mutate((db) => {
        const clientUser = db.users.find((u) => u.role === 'client' && u.clientId === clientId)
        for (const wid of workflowIds) {
          const w = db.workflows.find((x) => x.id === wid)
          if (!w) continue
          const flowId = uid()
          ;(w.blocks || []).forEach((b, bi) => {
            for (const t of b.tasks || []) {
              if (!t.title?.trim()) continue
              const isClient = t.assignee === 'client'
              const task = {
                id: uid(), clientId, projectId: null, title: t.title.trim(), description: t.description || '',
                assigneeId: isClient ? clientUser?.id || null : t.assignee || null,
                priority: t.priority || 'media', status: 'pendiente', visibleToClient: isClient || !!t.visibleToClient,
                dueDays: t.dueDays === '' || t.dueDays == null ? null : Number(t.dueDays),
                due: '', month: monthKey(), createdAt: now(),
                flowId, flowName: w.name, workflowId: w.id, blockIndex: bi, blockName: b.name || `Bloque ${bi + 1}`, locked: bi > 0,
              }
              if (bi === 0) activate(db, task)
              db.tasks.push(task)
            }
          })
        }
      })
    },
    /* Activa el siguiente bloque de cada flujo cuando el anterior está completo. */
    advanceFlows() {
      const ready = flowsReady(getDb().tasks)
      if (!ready.length) return
      mutate((db) => {
        for (const { flowId, blockIndex } of flowsReady(db.tasks)) {
          for (const t of db.tasks.filter((x) => x.flowId === flowId && x.blockIndex === blockIndex && x.locked)) activate(db, t)
        }
      })
    },
    /* Proyectos */
    deleteProject(id) {
      mutate((db) => {
        db.projects = db.projects.filter((p) => p.id !== id)
        for (const k of ['tasks', 'deliverables', 'files']) db[k].forEach((x) => { if (x.projectId === id) x.projectId = null })
      })
    },
    saveProject(p) {
      mutate((db) => {
        if (p.id) Object.assign(db.projects.find((x) => x.id === p.id), p)
        else db.projects.push({ ...p, id: uid() })
      })
    },
    /* Equipo */
    async saveUser(u) {
      try {
        if (u.id) { mutate((db) => { Object.assign(db.users.find((x) => x.id === u.id), { name: u.name, role: u.role }) }); return null }
        await createAccount(u)
        return null
      } catch (e) { return authError(e) }
    },
    deleteUser(id) { mutate((db) => { db.users = db.users.filter((u) => u.id !== id) }) },
    /* Tareas */
    saveTask(t) {
      let id = t.id
      mutate((db) => {
        const proj = db.projects.find((p) => p.id === t.projectId)
        const clientId = proj?.clientId || t.clientId
        if (t.id) {
          const cur = db.tasks.find((x) => x.id === t.id)
          const reassigned = t.assigneeId && t.assigneeId !== cur.assigneeId
          Object.assign(cur, t, { clientId })
          if (reassigned) notify(db, [t.assigneeId], `Te asignaron la tarea "${t.title}"`, `#/task/${t.id}`)
        } else {
          id = uid()
          const month = t.due ? monthKey(t.due + 'T12:00:00') : monthKey()
          db.tasks.push({ status: 'pendiente', priority: 'media', description: '', month, ...t, id, clientId, createdAt: now() })
          if (t.assigneeId) notify(db, [t.assigneeId], `Nueva tarea asignada: "${t.title}"`, `#/task/${id}`)
        }
      })
      return id
    },
    setTaskStatus(id, status) {
      mutate((db) => {
        const t = db.tasks.find((x) => x.id === id)
        const was = t.status
        t.status = status
        const u = getUser()
        if (status === 'completada' && was !== 'completada' && u?.role === 'client') {
          notify(db, staffFor(db, t.clientId), `${u.name} completó "${t.title}"`, `#/task/${id}`)
        }
      })
    },
    deleteTask(id) { mutate((db) => { db.tasks = db.tasks.filter((t) => t.id !== id) }) },
    duplicateMonth(clientId, fromMk) {
      let n = 0
      mutate((db) => {
        const to = addMonths(fromMk, 1)
        for (const t of db.tasks.filter((x) => x.clientId === clientId && x.month === fromMk)) {
          db.tasks.push({ ...t, id: uid(), status: 'pendiente', month: to, due: shiftDate(t.due, 1), createdAt: now() })
          n++
        }
      })
      return n
    },
    /* Entregables (guiones y creatividades) */
    saveDeliverable(d, versionPayload, send) {
      let id = d.id
      mutate((db) => {
        let cur = d.id && db.deliverables.find((x) => x.id === d.id)
        if (!cur) {
          id = uid()
          cur = { status: 'borrador', versions: [], history: [{ id: uid(), action: 'created', by: me(), at: now(), comment: '' }], createdAt: now(), ...d, id }
          db.deliverables.push(cur)
        } else Object.assign(cur, d)
        if (versionPayload) {
          cur.versions.push({ n: cur.versions.length + 1, ...versionPayload, by: me(), at: now() })
          if (cur.versions.length > 1) cur.history.push({ id: uid(), action: 'version', by: me(), at: now(), comment: `Versión ${cur.versions.length}` })
        }
        if (send) {
          cur.status = 'aprobacion'
          cur.history.push({ id: uid(), action: 'sent', by: me(), at: now(), comment: '' })
          const label = cur.type === 'guion' ? 'guion' : 'creatividad'
          notify(db, clientUsers(db, cur.clientId), `Tenés un ${label} para aprobar: "${cur.title}"`, `#/deliverable/${id}`)
        }
      })
      return id
    },
    decide(id, approved, comment) {
      mutate((db) => {
        const d = db.deliverables.find((x) => x.id === id)
        d.status = approved ? 'aprobado' : 'cambios'
        d.history.push({ id: uid(), action: approved ? 'approved' : 'changes', by: me(), at: now(), comment: comment || '' })
        if (comment) db.comments.push({ id: uid(), targetType: 'deliverable', targetId: id, clientId: d.clientId, text: (approved ? '✅ ' : '✏️ Cambios: ') + comment, by: me(), at: now(), internal: false })
        const name = getUser()?.name
        if (approved && getUser()?.role !== 'client') notify(db, clientUsers(db, d.clientId), `${getUser()?.name} aprobó "${d.title}" con tu corrección`, `#/deliverable/${id}`)
        else notify(db, staffFor(db, d.clientId), approved ? `${name} aprobó "${d.title}"` : `${name} pidió cambios en "${d.title}"`, `#/deliverable/${id}`)
      })
    },
    /* Retroceder: una pieza aprobada vuelve a "por aprobar" (lo puede hacer el equipo o el cliente). */
    reopenDeliverable(id) {
      mutate((db) => {
        const d = db.deliverables.find((x) => x.id === id)
        if (!d) return
        d.status = 'aprobacion'
        d.history.push({ id: uid(), action: 'reopened', by: me(), at: now(), comment: '' })
        const u = getUser()
        const to = u?.role === 'client' ? staffFor(db, d.clientId) : clientUsers(db, d.clientId)
        notify(db, to, `${u?.name} volvió a poner "${d.title}" en revisión`, `#/deliverable/${id}`)
      })
    },
    deleteDeliverable(id) { mutate((db) => { db.deliverables = db.deliverables.filter((d) => d.id !== id) }) },
    /* Reportes */
    saveReport(r, publish) {
      let id = r.id
      mutate((db) => {
        let cur = r.id && db.reports.find((x) => x.id === r.id)
        if (!cur) { id = uid(); cur = { ...r, id, published: false, readAt: null }; db.reports.push(cur) } else Object.assign(cur, r)
        if (publish && !cur.published) {
          cur.published = true
          cur.publishedAt = now()
          cur.readAt = null
          notify(db, clientUsers(db, cur.clientId), `Nuevo reporte publicado: ${cur.title}`, `#/report/${id}`)
        }
      })
      return id
    },
    markReportRead(id) {
      mutate((db) => {
        const r = db.reports.find((x) => x.id === id)
        if (r && !r.readAt) {
          r.readAt = now()
          notify(db, staffFor(db, r.clientId), `${getUser()?.name} vio el reporte "${r.title}"`, `#/report/${id}`)
        }
      })
    },
    deleteReport(id) { mutate((db) => { db.reports = db.reports.filter((r) => r.id !== id) }) },
    /* Archivos */
    addFile(f) {
      const id = uid()
      if (f.url?.startsWith('data:')) {
        // El contenido va a "blobs"; en "files" queda solo la ficha liviana.
        const { url, ...meta } = f
        blobCache.set(id, url)
        mutate((db) => { db.files.push({ shared: true, ...meta, blob: true, id, by: me(), at: now() }) })
        setDoc(doc(fs, 'blobs', id), { url, clientId: f.clientId || null }).catch(() =>
          // Sin permiso para "blobs" (reglas viejas): se guarda como antes, dentro de la ficha.
          setDoc(doc(fs, 'files', id), { url, blob: false }, { merge: true }).catch((e) => console.error('file', e)))
        return id
      }
      mutate((db) => { db.files.push({ shared: true, ...f, id, by: me(), at: now() }) })
      return id
    },
    toggleFileShared(id) { mutate((db) => { const f = db.files.find((x) => x.id === id); f.shared = !f.shared }) },
    deleteFile(id) { blobCache.delete(id); deleteDoc(doc(fs, 'blobs', id)).catch(() => {}); mutate((db) => { db.files = db.files.filter((f) => f.id !== id) }) },
    /* Comentarios */
    addComment(targetType, targetId, clientId, text, internal, mentions = [], files = []) {
      mutate((db) => {
        db.comments.push({ id: uid(), targetType, targetId, clientId, text, by: me(), at: now(), internal: !!internal, ...(mentions.length ? { mentions } : {}), ...(files.length ? { files } : {}) })
        const u = getUser()
        const target = targetType === 'task' ? db.tasks.find((t) => t.id === targetId) : db.deliverables.find((d) => d.id === targetId)
        const link = `#/${targetType}/${targetId}`
        const recipients = u.role === 'client'
          ? [...staffFor(db, clientId), target?.assigneeId]
          : [target?.assigneeId, ...(internal ? [] : clientUsers(db, clientId)), ...staffFor(db, clientId)]
        const ok = (r) => { const ru = db.users.find((x) => x.id === r); return ru && !(internal && ru.role === 'client') }
        notify(db, mentions.filter(ok), `${u.name} te mencionó en "${target?.title}"`, link)
        const mailTo = mentions.filter(ok).map((r) => db.users.find((x) => x.id === r)?.email || r).filter((e) => e.includes('@'))
        if (mailTo.length) setTimeout(() => sendMentionMails(mailTo, text, target?.title, link), 0)
        notify(db, recipients.filter((r) => ok(r) && !mentions.includes(r)), `${u.name} comentó en "${target?.title}"`, link)
      })
    },
    /* Novedades */
    addNews(clientId, text) {
      mutate((db) => {
        db.news.unshift({ id: uid(), clientId, text, by: me(), at: now() })
        notify(db, clientUsers(db, clientId), `Novedad: ${text.slice(0, 60)}`, '#/')
      })
    },
    deleteNews(id) { mutate((db) => { db.news = db.news.filter((n) => n.id !== id) }) },
    /* Ventas: la planilla es la fuente; acá solo se avisa al equipo. */
    setExcludedCampaigns(clientId, list) {
      mutate((db) => { const c = db.clients.find((x) => x.id === clientId); if (c) c.excludedCampaigns = list })
    },
    notifyQualified(clientId, lead, label) {
      mutate((db) => { notify(db, staffFor(db, clientId), `${getUser()?.name} marcó "${label}": ${lead.name || lead.ref}`, `#/sales?ref=${lead.ref}`) })
    },
    notifySale(clientId, lead) {
      mutate((db) => { notify(db, staffFor(db, clientId), `${getUser()?.name} registró una venta: ${lead.name || lead.ref} (${fmtMoney(lead.amount)})`, `#/sales?ref=${lead.ref}`) })
    },
    /* Notificaciones */
    readNotification(id) { mutate((db) => { const n = db.notifications.find((x) => x.id === id); if (n) n.read = true }) },
    readAllNotifications() { mutate((db) => { db.notifications.forEach((n) => { if (n.userId === me()) n.read = true }) }) },
  }
}
