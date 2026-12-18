import { bindings, defineConfig } from 'cf/config'

export default defineConfig({
  worker: {
    name: 'fondu-app',
    compatibilityDate: '2026-10-01',
    entrypoint: './app/server.ts',
    observability: { enabled: true },
    // The Worker's variables, read with `import { env } from 'cloudflare:workers'`, as
    // app/routes/index.tsx does (types: `cf-typegen`). Secrets: bindings.secret(), .dev.vars,
    // `cf workers secrets`.
    env: { GREETING: bindings.text('Hello from Cloudflare') },
  },
})
