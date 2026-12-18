import { existsSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

/** the Worker `@cloudflare/vite-plugin` 2 builds for prerendering (its own `prerender` directory in the Build Output) */
const PRERENDER_DIR = 'prerender'
const PLUGIN = '@cloudflare/vite-plugin'

/**
 * Checks that the app builds with `@cloudflare/vite-plugin` 2: it is in the plugins, and its package is version 2.
 *
 * This relies on the plugin's package layout: its `package.json` in a `node_modules` directory above the app. The plugin's
 * `exports` do not list `package.json`, so it cannot be resolved as a module.
 */
export function checkCloudflarePlugin(root: string, plugins: ReadonlyArray<{ name: string }>) {
  if (
    !plugins.some(
      (p) => p.name === 'vite-plugin-cloudflare' || p.name.startsWith('vite-plugin-cloudflare:'),
    )
  )
    throw new Error(
      `fondu: target 'cloudflare' needs ${PLUGIN} 2 in the plugins: \`cloudflare({ prerenderWorker: prerenderWorker() })\``,
    )
  const dirs = createRequire(join(root, 'package.json')).resolve.paths(PLUGIN) ?? []
  const file = dirs.map((dir) => join(dir, PLUGIN, 'package.json')).find((f) => existsSync(f))
  if (!file)
    throw new Error(
      `fondu: ${PLUGIN} is in the plugins, but its package.json is in no node_modules above ${root}, so its version is unknown: install it in the app`,
    )
  const version = (JSON.parse(readFileSync(file, 'utf8')) as { version?: string }).version
  if (Number.parseInt(version ?? '', 10) !== 2)
    throw new Error(
      `fondu needs ${PLUGIN} 2, and ${file} is ${version}: migrate with \`npx cf migrate\``,
    )
}

// what a deployed Worker has and a prerender Worker (built, started by the build's preview and never deployed) must not
// `assets` too: the plugin allows them on the entry Worker only
const ENTRY_ONLY = [
  'assets',
  'domains',
  'triggers', // routes, queue consumers, schedules
  'workersDev',
  'previewUrls',
  'tailConsumers',
] as const

type Binding = { type?: string; worker?: string }
interface WorkerConfigLike {
  name: string
  env?: Record<string, unknown>
  experimental?: Record<string, unknown>
}

/**
 * `cloudflare({ prerenderWorker: prerenderWorker() })` (`@cloudflare/vite-plugin` 2): the Worker that prerenders is the
 * app's own, with `FONDU_PRERENDER` set. The plugin builds it next to the app's, and the build's preview starts it.
 *
 * The types are generic, so fondu imports nothing from the plugin: the plugin's `WorkerConfig` is what is passed in
 * and what comes out.
 */
export function prerenderWorker() {
  return { config: prerenderConfig }
}

export function prerenderConfig<W extends WorkerConfigLike>({
  entryWorkerConfig,
}: {
  entryWorkerConfig: W
}): Omit<W, (typeof ENTRY_ONLY)[number]> & {
  name: string
  env: NonNullable<W['env']> & { FONDU_PRERENDER: { type: 'text'; value: string } }
} {
  const config = { ...entryWorkerConfig } as Record<string, unknown>
  for (const key of ENTRY_ONLY) delete config[key]
  const name = `${entryWorkerConfig.name}-prerender`
  // a binding to the entry Worker (a Durable Object class it exports, itself) is to this one, which exports the same
  const env = Object.fromEntries(
    Object.entries(entryWorkerConfig.env ?? {}).map(([key, value]) => {
      const binding = value as Binding | null
      return [
        key,
        binding && typeof binding === 'object' && binding.worker === entryWorkerConfig.name
          ? { ...binding, worker: name }
          : value,
      ]
    }),
  )
  const experimental = entryWorkerConfig.experimental
  if (experimental) {
    const { streamingTailConsumers: _, ...rest } = experimental
    if (Object.keys(rest).length) config.experimental = rest
    else delete config.experimental
  }
  return {
    ...config,
    name,
    env: { ...env, FONDU_PRERENDER: { type: 'text', value: '1' } },
  } as never
}

/**
 * `@cloudflare/vite-plugin` 2 writes `<root>/.cloudflare/output/v1/workers/<worker>/{assets,bundle,worker.config.json}`
 * in its own `buildApp`: the entry Worker in `default` (the client's `outDir` is its `assets`), the prerender Worker in
 * `prerender`. This relies on that layout, and fails the build when what a prerender needs is not there. It returns the
 * entry Worker's `worker.config.json`.
 */
export function prerenderOutput(clientDir: string): string {
  const entry = dirname(clientDir)
  const workerConfig = join(entry, 'worker.config.json')
  if (!existsSync(workerConfig))
    throw new Error(
      `fondu: ${workerConfig} is missing after @cloudflare/vite-plugin's build, so the Build Output is not written`,
    )
  if (!existsSync(join(dirname(entry), PRERENDER_DIR, 'worker.config.json')))
    throw new Error(
      `fondu: routes export prerender, and @cloudflare/vite-plugin built no prerender Worker: ` +
        `\`cloudflare({ prerenderWorker: prerenderWorker() })\`, with \`import { prerenderWorker } from 'fondu/vite'\``,
    )
  return workerConfig
}

/** the client manifest is for the build (asset tags, the version): not a static asset to deploy */
export function removeClientManifest(assets: string) {
  rmSync(resolve(assets, '.vite'), { recursive: true, force: true })
}
