import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
// Default envPrefix is 'VITE_' — keep it explicit so Cloudflare/Pages bake
// of import.meta.env.VITE_SUPABASE_* is not accidentally narrowed.
export default defineConfig({
  plugins: [react()],
  envPrefix: 'VITE_',
})
