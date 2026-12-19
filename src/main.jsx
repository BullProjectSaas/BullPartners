import { StrictMode, Component } from 'react'

class Boundary extends Component {
  state = { err: null }
  static getDerivedStateFromError(err) { return { err } }
  componentDidCatch(err) { recoverFromFirestore(err) }
  render() {
    if (!this.state.err) return this.props.children
    if (isFsCrash(this.state.err)) return <div className="login"><div className="login-card"><h2>Reconectando…</h2><p className="muted sm">Se perdió la conexión con la base de datos. Volvemos a cargar solos.</p><button className="btn mt" onClick={() => location.reload()}>Recargar ahora</button></div></div>
    return <div className="login"><div className="login-card"><h2>Algo salió mal</h2><p className="muted sm">{String(this.state.err.message || this.state.err)}</p><button className="btn mt" onClick={() => location.reload()}>Recargar</button></div></div>
  }
}
// Fallo interno del SDK de Firestore: se recupera solo recargando (máx. una vez por minuto).
const isFsCrash = (e) => /INTERNAL ASSERTION FAILED|Unexpected state/i.test(String(e?.message || e))
function recoverFromFirestore(e) {
  if (!isFsCrash(e)) return
  try {
    const last = Number(sessionStorage.getItem('mf:fsreload') || 0)
    if (Date.now() - last < 60000) return
    sessionStorage.setItem('mf:fsreload', String(Date.now()))
  } catch { /* sin almacenamiento */ }
  setTimeout(() => location.reload(), 300)
}
window.addEventListener('error', (e) => recoverFromFirestore(e.error || e.message))
window.addEventListener('unhandledrejection', (e) => recoverFromFirestore(e.reason))
import { createRoot } from 'react-dom/client'
import { StoreProvider } from './store.jsx'
import App from './App.jsx'
import './styles.css'
import { applyStoredTheme } from './ui.jsx'

applyStoredTheme()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Boundary><StoreProvider><App /></StoreProvider></Boundary>
  </StrictMode>,
)
