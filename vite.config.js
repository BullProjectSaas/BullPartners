import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base relativa: funciona en GitHub Pages bajo /<repo>/ sin configurar nada.
// Firebase y React van en archivos aparte: no cambian entre versiones, así el navegador los reutiliza.
export default defineConfig({
  plugins: [react()], base: './',
  build: { rollupOptions: { output: { manualChunks: (id) => (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase') ? 'firebase' : id.includes('node_modules') ? 'vendor' : undefined) } } },
})
