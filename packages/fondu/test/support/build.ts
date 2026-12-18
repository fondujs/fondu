import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

import { createBuilder, type InlineConfig } from 'vite'

import fondu, { type FonduOptions } from '../../src/vite/index.js'
import { CACHE, TMP } from './tmp.js'

export function tempApp(files: Record<string, string>) {
  mkdirSync(TMP, { recursive: true })
  const root = mkdtempSync(join(TMP, 'app-'))
  const all = { 'package.json': '{"type":"module"}', 'app/server.ts': '', ...files }
  for (const [name, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), text)
  }
  // For a dev server's `cacheDir`: its dependency optimizer keeps running after `close()` returns, and writes to the cache
  // (by default <root>/node_modules/.vite). Once `remove()` has deleted the root, rolldown fails to write there ("Failed to
  // write file in ...\\deps_temp_...\\react.js", an unhandled rejection that fails the run on Windows; on Linux it
  // recreates the root, the leaked .tmp-build/app-*). Outside the root, the cache is not in the way of `remove()`.
  const cacheDir = join(CACHE, basename(root))
  // Windows can briefly report ENOTEMPTY after Vite shuts down its watcher.
  return {
    root,
    cacheDir,
    remove: () => rmSync(root, { recursive: true, force: true, maxRetries: 5 }),
  }
}

export async function buildClient(
  root: string,
  options: Partial<FonduOptions> = {},
  config: InlineConfig = {},
) {
  const builder = await createBuilder({
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: [fondu({ target: 'node', ...options })],
    ...config,
  })
  await builder.build(builder.environments.client!)
}
