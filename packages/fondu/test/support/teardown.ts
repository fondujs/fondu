import { rmSync } from 'node:fs'

import { CACHE } from './tmp.js'

// Once every test file has finished, no dev server's optimizer is still writing to its cache.
export function teardown() {
  rmSync(CACHE, { recursive: true, force: true, maxRetries: 5 })
}
