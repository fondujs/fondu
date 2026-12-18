import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** inside the package, so the app finds react, hono and fondu in node_modules as a workspace app does */
export const TMP = fileURLToPath(new URL('../../.tmp-build/', import.meta.url))
/** dev servers' dependency caches, apart from their apps; removed after the run (teardown.ts) */
export const CACHE = join(TMP, 'cache')
