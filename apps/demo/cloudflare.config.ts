import { bindings, defineConfig, triggers } from 'cf/config'

export default defineConfig({
  worker: {
    name: 'fondu-demo',
    compatibilityDate: '2026-10-01',
    entrypoint: './app/server.ts',
    workersDev: false,
    previewUrls: false,
    observability: {
      enabled: true,
    },
    domains: ['demo.fondu.dev'],
    triggers: [
      triggers.scheduled({
        schedule: '0 */6 * * *',
      }),
    ],
    env: {
      DB: bindings.d1({
        name: 'fondu-demo',
        id: '1bc3f487-f766-444d-9eba-31e17d8cb826',
      }),
      BETTER_AUTH_SECRET: bindings.secret(),
    },
  },
})
