import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { quasar, transformAssetUrls } from '@quasar/vite-plugin'

export default defineConfig({
  plugins: [
    vue({ template: { transformAssetUrls } }),
    quasar(),
  ],
  server: {
    port: 5174,
    host: true,
    // Im Dev-Betrieb läuft die API separat (cd backend && npm start oder docker compose up db api)
    proxy: { '/api': 'http://localhost:3080' },
  },
  test: { environment: 'node' },
})
