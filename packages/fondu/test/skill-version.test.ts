import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { expect, test } from 'vitest'

const read = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8')

test("the skill's library_version is the package's version", () => {
  const frontmatter = /^---\n([\s\S]*?)\n---/.exec(read('../../../skills/fondu/SKILL.md'))![1]!
  const skill = /^\s*library_version:\s*'?([^'\s]+)'?\s*$/m.exec(frontmatter)![1]
  expect(skill).toBe(JSON.parse(read('../package.json')).version)
})
