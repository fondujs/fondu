import { globSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, test } from 'vitest'

import { exportNames } from './export-names.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

type Import = { specifier: string; name: string }

function collectImports(text: string): Import[] {
  const found: Import[] = []
  for (const [, list, specifier] of text.matchAll(
    /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*['"](fondu|fondu\/client)['"]/g,
  ))
    for (const item of list!.split(',')) {
      const name = item
        .trim()
        .replace(/^type\s+/, '')
        .split(/\s+as\s+/)[0]!
        .trim()
      if (name) found.push({ specifier: specifier!, name })
    }
  return found
}

const files = [
  ...globSync('skills/**/*.md', { cwd: root }),
  ...globSync('apps/site/app/routes/docs/**/*.mdx', { cwd: root }),
  'README.md',
].sort()

const exported = (specifier: string) => {
  const entry = specifier === 'fondu' ? '.' : './client'
  return new Set(exportNames(`../${pkg.exports[entry].types}`))
}

describe('docs and skill examples', () => {
  test('import only names fondu exports', () => {
    const known = { fondu: exported('fondu'), 'fondu/client': exported('fondu/client') }
    let count = 0
    const unknown: string[] = []
    for (const file of files)
      for (const { specifier, name } of collectImports(readFileSync(root + file, 'utf8'))) {
        count++
        if (!known[specifier as keyof typeof known].has(name))
          unknown.push(`${file}: '${specifier}' has no export ${name}`)
      }
    expect(unknown).toEqual([])
    expect(count).toBeGreaterThanOrEqual(30)
  })

  test('the collector reports a name that is not exported', () => {
    const names = collectImports(`import { render, defer } from 'fondu'`).map((i) => i.name)
    expect(names.filter((n) => !exported('fondu').has(n))).toEqual(['defer'])
  })

  test('the collector reads type, as and multiline imports', () => {
    expect(
      collectImports(`import {\n  type Register,\n  href as h,\n} from 'fondu/client'`),
    ).toEqual([
      { specifier: 'fondu/client', name: 'Register' },
      { specifier: 'fondu/client', name: 'href' },
    ])
  })
})
