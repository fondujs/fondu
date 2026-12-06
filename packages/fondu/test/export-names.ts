import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const read = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8')

export function exportNames(file: string): string[] {
  const code = read(file)
    .replace(/`(?:\\[\s\S]|[^`\\])*`/g, '``')
    .replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
  const names = new Set<string>()
  for (const [, name] of code.matchAll(
    /^export (?:declare )?(?:async )?(?:function|class|const|let|interface|type|enum) (\w+)/gm,
  ))
    names.add(name!)
  for (const [, list] of code.matchAll(/^export (?:type )?\{([^}]*)\}/gm))
    for (const item of list!.split(','))
      if (item.trim())
        names.add(
          item
            .trim()
            .replace(/^type\s+/, '')
            .split(/\s+as\s+/)
            .at(-1)!,
        )
  if (/^export default /m.test(code)) names.add('default')
  return [...names].sort()
}
