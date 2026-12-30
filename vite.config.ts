import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { sharedRoomPlugin } from './server/vite-plugin.mjs'

export default defineConfig({
  plugins: [react(), sharedRoomPlugin()],
  server: { allowedHosts: true },
  build: { rollupOptions: { output: { manualChunks: {
    map: ['leaflet', 'react-leaflet'],
  } } } },
})
