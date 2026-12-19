import { initializeApp } from 'firebase/app'
import { initializeAuth, connectAuthEmulator, indexedDBLocalPersistence, browserLocalPersistence, inMemoryPersistence } from 'firebase/auth'
import { initializeFirestore, memoryLocalCache, connectFirestoreEmulator } from 'firebase/firestore'

// Config pública del SDK web (no es secreta: la seguridad la dan las reglas de Firestore).
export const firebaseConfig = {
  apiKey: 'AIzaSyDXX7LN9xM9UP4U8G-aBAGu7a9ySF-0KZM',
  authDomain: 'metaflash-bull.firebaseapp.com',
  projectId: 'metaflash-bull',
  storageBucket: 'metaflash-bull.firebasestorage.app',
  messagingSenderId: '271777494167',
  appId: '1:271777494167:web:f28b1c8917c1686a6325d2',
}

export const app = initializeApp(firebaseConfig)
// Sesión recordada en el dispositivo hasta que la persona toque "Salir".
export const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] })
// Datos en memoria: la copia local en IndexedDB del SDK fallaba con "INTERNAL ASSERTION FAILED"
// y dejaba la app trabada. La apertura rápida la dan los cachés propios de la app.
export const fs = initializeFirestore(app, { localCache: memoryLocalCache() })
// Borra (una sola vez) la copia vieja que quedó guardada en el navegador.
try {
  if (!localStorage.getItem('mf:fsclean')) {
    indexedDB.databases?.().then((dbs) => dbs.filter((d) => d.name?.startsWith('firestore/')).forEach((d) => indexedDB.deleteDatabase(d.name)))
    localStorage.setItem('mf:fsclean', '1')
  }
} catch { /* sin almacenamiento */ }
// App secundaria: crea usuarios nuevos sin cerrar la sesión del admin.
export const auth2 = initializeAuth(initializeApp(firebaseConfig, 'secondary'), { persistence: inMemoryPersistence })

// Solo para pruebas locales (npm run dev con VITE_EMULATOR=1)
if (import.meta.env.VITE_EMULATOR) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  connectAuthEmulator(auth2, 'http://127.0.0.1:9099', { disableWarnings: true })
  connectFirestoreEmulator(fs, '127.0.0.1', 8080)
}
