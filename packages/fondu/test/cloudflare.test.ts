import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { describe, expect, test } from 'vitest'

import {
  checkCloudflarePlugin,
  prerenderConfig,
  prerenderOutput,
  prerenderWorker,
} from '../src/vite/cloudflare.js'
import { buildApp } from './build-app.js'

const temp = () => mkdtempSync(join(tmpdir(), 'fondu-cf-'))
const write = (file: string, text: string) => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)
}
const plugins = [
  { name: 'vite-plugin-cloudflare' },
  { name: 'vite-plugin-cloudflare:build-output' },
]
const withPlugin = (version: string) => {
  const root = temp()
  write(
    join(root, 'node_modules/@cloudflare/vite-plugin/package.json'),
    JSON.stringify({ name: '@cloudflare/vite-plugin', version }),
  )
  return root
}

describe('the version of @cloudflare/vite-plugin', () => {
  test('2: accepted, read from the app root or a directory above it', () => {
    const root = withPlugin('2.2.0')
    try {
      expect(() => checkCloudflarePlugin(root, plugins)).not.toThrow()
      mkdirSync(join(root, 'apps/site'), { recursive: true })
      expect(() => checkCloudflarePlugin(join(root, 'apps/site'), plugins)).not.toThrow()
    } finally {
      rmSync(root, { recursive: true })
    }
  })

  for (const version of ['1.72.1', '3.0.0', '0.9.0', 'next'])
    test(`${version}: refused, with how to migrate`, () => {
      const root = withPlugin(version)
      try {
        expect(() => checkCloudflarePlugin(root, plugins)).toThrow(
          `fondu needs @cloudflare/vite-plugin 2, and ${join(root, 'node_modules/@cloudflare/vite-plugin/package.json')} is ${version}: migrate with \`npx cf migrate\``,
        )
      } finally {
        rmSync(root, { recursive: true })
      }
    })

  test('in the plugins but not installed above the app: refused', () => {
    const root = temp()
    try {
      expect(() => checkCloudflarePlugin(root, plugins)).toThrow(
        'its package.json is in no node_modules above',
      )
    } finally {
      rmSync(root, { recursive: true })
    }
  })

  test('not in the plugins: refused, saying what to add', () => {
    const root = withPlugin('2.2.0')
    try {
      expect(() => checkCloudflarePlugin(root, [{ name: 'fondu' }])).toThrow(
        "target 'cloudflare' needs @cloudflare/vite-plugin 2 in the plugins: `cloudflare({ prerenderWorker: prerenderWorker() })`",
      )
    } finally {
      rmSync(root, { recursive: true })
    }
  })
})

describe('prerenderWorker()', () => {
  const entry = {
    name: 'shop',
    compatibilityDate: '2026-10-01',
    entrypoint: './app/server.ts',
    assets: { runWorkerFirst: ['/api/*'] },
    domains: ['shop.example.com'],
    triggers: [
      { type: 'fetch', pattern: 'example.com/*' },
      { type: 'queue', name: 'jobs' },
      { type: 'scheduled', schedule: '0 * * * *' },
    ],
    workersDev: false,
    previewUrls: false,
    tailConsumers: [{ worker: 'logs' }],
    experimental: { streamingTailConsumers: [{ worker: 'logs' }], firstPartyWorker: true },
    observability: { enabled: true },
    env: {
      GREETING: { type: 'text', value: 'hello' },
      ROOMS: { type: 'durable-object', worker: 'shop', exportName: 'Room' },
      OTHER_ROOMS: { type: 'durable-object', worker: 'elsewhere', exportName: 'Room' },
      SELF: { type: 'worker', worker: 'shop' },
    },
    exports: { Room: { type: 'durable-object', storage: 'sqlite' } },
  }

  test('is a config for cloudflare({ prerenderWorker }): a function of the entry Worker', () => {
    expect(Object.keys(prerenderWorker())).toEqual(['config'])
    expect(prerenderWorker().config({ entryWorkerConfig: entry })).toEqual(
      prerenderConfig({ entryWorkerConfig: entry }),
    )
  })

  test('the entry Worker as it is, named <name>-prerender, with FONDU_PRERENDER', () => {
    const config = prerenderConfig({ entryWorkerConfig: entry })
    expect(config.name).toBe('shop-prerender')
    expect(config).toMatchObject({
      compatibilityDate: '2026-10-01',
      entrypoint: './app/server.ts',
      observability: { enabled: true },
      exports: entry.exports,
    })
    expect(config.env).toMatchObject({
      GREETING: entry.env.GREETING,
      FONDU_PRERENDER: { type: 'text', value: '1' },
    })
  })

  test('without what only the deployed Worker has', () => {
    const config = prerenderConfig({ entryWorkerConfig: entry }) as Record<string, unknown>
    for (const key of [
      'assets',
      'domains',
      'triggers',
      'workersDev',
      'previewUrls',
      'tailConsumers',
    ])
      expect(config, key).not.toHaveProperty(key)
    expect(config.experimental).toEqual({ firstPartyWorker: true })
    const only = prerenderConfig({
      entryWorkerConfig: { name: 'a', experimental: { streamingTailConsumers: [] } },
    })
    expect(only).not.toHaveProperty('experimental')
  })

  test('a binding to the entry Worker is to this one, which exports the same classes', () => {
    const { env } = prerenderConfig({ entryWorkerConfig: entry })
    expect(env.ROOMS).toEqual({
      type: 'durable-object',
      worker: 'shop-prerender',
      exportName: 'Room',
    })
    expect(env.SELF).toEqual({ type: 'worker', worker: 'shop-prerender' })
    expect(env.OTHER_ROOMS).toEqual(entry.env.OTHER_ROOMS)
  })

  test('the entry Worker is left as it was, and one with no env gets only FONDU_PRERENDER', () => {
    const before = JSON.stringify(entry)
    prerenderConfig({ entryWorkerConfig: entry })
    expect(JSON.stringify(entry)).toBe(before)
    expect(prerenderConfig({ entryWorkerConfig: { name: 'a' } }).env).toEqual({
      FONDU_PRERENDER: { type: 'text', value: '1' },
    })
  })
})

describe("the plugin's Build Output, where the prerender needs it", () => {
  const layout = (...files: string[]) => {
    const root = temp()
    for (const file of files) write(join(root, '.cloudflare/output/v1/workers', file), '{}')
    return { root, clientDir: join(root, '.cloudflare/output/v1/workers/default/assets') }
  }

  test("the entry Worker's worker.config.json is missing: an error, not a skip", () => {
    const { root, clientDir } = layout('prerender/worker.config.json')
    try {
      expect(() => prerenderOutput(clientDir)).toThrow(
        `${join(root, '.cloudflare/output/v1/workers/default/worker.config.json')} is missing`,
      )
    } finally {
      rmSync(root, { recursive: true })
    }
  })

  test('no prerender Worker: an error that says to pass prerenderWorker()', () => {
    const { root, clientDir } = layout('default/worker.config.json')
    try {
      expect(() => prerenderOutput(clientDir)).toThrow(
        "built no prerender Worker: `cloudflare({ prerenderWorker: prerenderWorker() })`, with `import { prerenderWorker } from 'fondu/vite'`",
      )
    } finally {
      rmSync(root, { recursive: true })
    }
  })

  test('both there: the entry Worker’s config', () => {
    const { root, clientDir } = layout('default/worker.config.json', 'prerender/worker.config.json')
    try {
      expect(prerenderOutput(clientDir)).toBe(
        join(root, '.cloudflare/output/v1/workers/default/worker.config.json'),
      )
    } finally {
      rmSync(root, { recursive: true })
    }
  })
})

describe('a Cloudflare build', { timeout: 180_000 }, () => {
  const home = 'export default function Home() { return <h1>Home</h1> }\n'
  const output = (app: { dir: string }, ...path: string[]) =>
    join(app.dir, '.cloudflare/output/v1/workers', ...path)

  test('routes ask for prerendering and no prerender Worker is built: the build fails, saying what to add', async () => {
    await expect(
      buildApp(
        { 'app/routes/index.tsx': `${home}export const prerender = true\n` },
        { target: 'cloudflare', cloudflare: '{}' },
      ),
    ).rejects.toThrow(
      '`cloudflare({ prerenderWorker: prerenderWorker() })`, with `import { prerenderWorker }',
    )
  })

  test('no cloudflare() in the plugins: the build fails, saying what to add', async () => {
    await expect(
      buildApp(
        { 'app/routes/index.tsx': `${home}export const prerender = true\n` },
        { target: 'cloudflare', cloudflare: false },
      ),
    ).rejects.toThrow("target 'cloudflare' needs @cloudflare/vite-plugin 2 in the plugins")
  })

  test('prerenders through the plugin; the manifest is not an asset; a devOnly Worker is not built', async () => {
    const app = await buildApp(
      {
        'app/routes/index.tsx': `${home}export const prerender = true\n`,
        'dev-only.ts': `export default { fetch: () => new Response('dev') }\n`,
      },
      {
        target: 'cloudflare',
        cloudflare: `{ prerenderWorker: prerenderWorker(), auxiliaryWorkers: [{ devOnly: true, config: { name: 'dev-only', compatibilityDate: '2026-10-01', entrypoint: './dev-only.ts' } }] }`,
      },
    )
    try {
      const assets = output(app, 'default/assets')
      expect(readFileSync(join(assets, 'index.html'), 'utf8')).toContain('"component":"index"')
      expect(existsSync(join(assets, '_fondu/pages/index.json'))).toBe(true)
      expect(existsSync(join(assets, '.vite'))).toBe(false)
      const config = JSON.parse(readFileSync(output(app, 'default/worker.config.json'), 'utf8'))
      expect(config.assets.runWorkerFirst).toEqual(['/index', '/*/index'])
      expect(existsSync(output(app, 'prerender/worker.config.json'))).toBe(true)
      // the plugin builds its Workers, and leaves out the devOnly one
      expect(existsSync(output(app, 'dev-only'))).toBe(false)
    } finally {
      app.remove()
    }
  })
})
