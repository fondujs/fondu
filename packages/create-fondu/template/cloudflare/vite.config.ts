import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import fondu, { prerenderWorker } from 'fondu/vite'
import { defineConfig } from 'vite'

// The Cloudflare plugin runs the Worker (cloudflare.config.ts `entrypoint`: app/server.ts) in workerd, in dev
// too. One `vite build` writes the client and the Worker; `cf deploy` builds and ships it.
export default defineConfig({
  plugins: [
    cloudflare({ prerenderWorker: prerenderWorker() }),
    fondu({ target: 'cloudflare' }),
    tailwindcss(),
  ],
})
