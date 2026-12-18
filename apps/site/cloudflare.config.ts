import { defineConfig } from 'cf/config'

export default defineConfig({
  worker: {
    name: 'fondu-site',
    compatibilityDate: '2026-10-01',
    entrypoint: './app/server.ts',
    workersDev: false,
    previewUrls: false,
    domains: ['fondu.dev'],
  },
})
