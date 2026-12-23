import { createHash } from 'node:crypto'

import { createApp } from 'fondu'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ownScripts } from '../src/vite/prerender.js'
import { arm, release } from './app/routes/_stream/gate.js'

// the scroll-restoring script as it was written before the document was streamed
const TODAYS_SCRIPT = `try{var k=history.state&&history.state["__fondu"],p=k&&JSON.parse(sessionStorage.getItem("fondu-scroll:"+k));if(p){var go=function(){scrollTo(+p.x||0,+p.y||0)},off=function(){go=0};go();["wheel","touchstart","keydown","mousedown"].forEach(function(t){addEventListener(t,off,{once:!0,passive:!0})});addEventListener("load",function(){setTimeout(function(){go&&go()})})}}catch(e){}`

const app = createApp()
const html = { Accept: 'text/html' }

const reader = (res: Response) => {
  const read = res.body!.getReader()
  const decoder = new TextDecoder()
  return async () => {
    const { done, value } = await read.read()
    return done ? null : decoder.decode(value, { stream: true })
  }
}

const chunks = async (res: Response) => {
  const next = reader(res)
  const all: string[] = []
  for (let chunk = await next(); chunk !== null; chunk = await next()) all.push(chunk)
  return all
}

afterEach(() => vi.restoreAllMocks())

describe('a streamed document', () => {
  test('the shell and the page data first, the boundary when its data is there', async () => {
    arm()
    const res = await app.request('/stream', { headers: html })
    const next = reader(res)
    const first = (await next())!
    expect(first).toContain('<script data-page="app"')
    expect(first).toContain('<p id="fallback">Loading</p>')
    expect(first).not.toContain('Late content')
    release()
    let rest = ''
    for (let chunk = await next(); chunk !== null; chunk = await next()) rest += chunk
    expect(rest).toContain('<p id="late">Late content</p>')
    expect(rest.endsWith('</body></html>')).toBe(true)
  })
  test("the status and the headers are the loader's, sent with the first byte", async () => {
    arm()
    const res = await app.request('/stream', { headers: html })
    expect([res.status, res.headers.get('content-type')]).toEqual([202, 'text/html; charset=UTF-8'])
    expect(res.headers.get('content-security-policy')).toContain("'nonce-")
    release()
    await res.text()
  })
  test("React's scripts carry the request's nonce; the whole text has the content", async () => {
    arm()
    const res = await app.request('/stream', { headers: html })
    const nonce = /'nonce-([\w+/=]+)'/.exec(res.headers.get('content-security-policy')!)![1]
    setTimeout(release, 20)
    const text = await res.text()
    expect(text).toContain('Late content')
    const scripts = [...text.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1])
    expect(text).toContain('$RC=')
    expect(
      scripts
        .filter((a) => !a!.includes('data-page'))
        .every((a) => a === ` nonce="${nonce}"` || a === ` nonce="${nonce}" id="_R_"`),
    ).toBe(true)
  })
  test("the scroll script is the shell's, right after the page, before what a boundary adds, as it was", async () => {
    arm()
    const res = await app.request('/stream', { headers: html })
    const nonce = /'nonce-([\w+/=]+)'/.exec(res.headers.get('content-security-policy')!)![1]
    setTimeout(release, 20)
    const text = await res.text()
    const script = `<script nonce="${nonce}" id="_R_">${TODAYS_SCRIPT}</script>`
    expect(text.split(script)).toHaveLength(2)
    expect(text.indexOf('<p id="fallback">Loading</p>')).toBeLessThan(text.indexOf(script))
    expect(text.indexOf(script)).toBeLessThan(text.indexOf('<p id="late">'))
    expect(text.indexOf(script)).toBeLessThan(text.indexOf('$RC='))
    expect(text.slice(0, text.indexOf(script))).toMatch(/<\/div>(<script[^>]*>[^<]*<\/script>)?$/)
  })
  test('a shell over many chunks: the page data before the page, the script in place', async () => {
    arm()
    const res = await app.request('/stream?mode=long', { headers: html })
    const nonce = /'nonce-([\w+/=]+)'/.exec(res.headers.get('content-security-policy')!)![1]
    const next = reader(res)
    const first = (await next())!
    expect(first.indexOf('<script data-page')).toBeLessThan(first.indexOf('<div id="app"'))
    setTimeout(release, 20)
    let text = first
    for (let chunk = await next(); chunk !== null; chunk = await next()) text += chunk
    const script = `<script nonce="${nonce}" id="_R_">${TODAYS_SCRIPT}</script>`
    expect(text.split(script)).toHaveLength(2)
    expect(text.indexOf('<li>item 1999</li>')).toBeLessThan(text.indexOf(script))
    expect(text.indexOf('<p id="fallback">Loading</p>')).toBeLessThan(text.indexOf(script))
    expect(text.indexOf(script)).toBeLessThan(text.indexOf('<p id="late">'))
    expect(text.split('<li>item 1999</li>')).toHaveLength(2)
  })
  test("the page's <title> is in the head, before the page data", async () => {
    arm()
    release()
    const text = await (await app.request('/stream', { headers: html })).text()
    expect(text.indexOf('<title>Streamed</title>')).toBeLessThan(text.indexOf('<script data-page'))
    expect(text.indexOf('<title>')).toBeLessThan(text.indexOf('</head>'))
  })
  test('a shell that throws: the page is rendered in the browser, status as it was', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await app.request('/stream?mode=shell', { headers: html })
    const text = await res.text()
    expect(res.status).toBe(202)
    expect(text).toContain('</script><div id="app"></div></body></html>')
    expect(error).toHaveBeenCalledTimes(1)
    expect(error.mock.calls[0]![0]).toBe(
      '[fondu] server render of "stream" failed, sending it to render in the browser:',
    )
  })
  test('a boundary that throws after the shell: the stream completes, the status was sent, an error logged', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    arm()
    const res = await app.request('/stream?mode=boundary', { headers: html })
    const next = reader(res)
    await next()
    release()
    let rest = ''
    for (let chunk = await next(); chunk !== null; chunk = await next()) rest += chunk
    expect(res.status).toBe(202)
    expect(rest).toContain('$RX(')
    expect(rest.endsWith('</body></html>')).toBe(true)
    expect(error).toHaveBeenCalledTimes(1)
    expect(String(error.mock.calls[0]![0])).toContain('a Suspense boundary of "stream" failed')
  })
  test('a prerendered page waits for every boundary: no script of React in it', async () => {
    arm()
    setTimeout(release, 20)
    const res = await app.request('/stream', { headers: html }, { FONDU_PRERENDER: '1' })
    const text = await res.text()
    expect(text).toContain('<p id="late">Late content</p>')
    expect(text).not.toContain('Loading')
    expect(text).not.toMatch(/\$R[A-Z]|id="[BS]:/)
  })
  test('HEAD: the headers, no render', async () => {
    const res = await app.request('/stream', { method: 'HEAD', headers: html })
    expect([res.status, await res.text()]).toEqual([202, ''])
  })
  test("a static page's inline script hash is unchanged", async () => {
    const res = await app.request('/', { headers: html }, { FONDU_PRERENDER: '1' })
    const { hashes } = ownScripts(
      await res.text(),
      res.headers.get('content-security-policy') ?? undefined,
    )
    const today = `'sha256-${createHash('sha256').update(TODAYS_SCRIPT).digest('base64')}'`
    expect(hashes).toEqual([today])
  })
})

describe('a page with nothing left to stream', () => {
  test('no waiting boundary: the whole document in one chunk', async () => {
    const all = await chunks(await app.request('/', { headers: html }))
    expect(all).toHaveLength(1)
    expect(all[0]!.indexOf('<script data-page')).toBeLessThan(all[0]!.indexOf('<div id="app"'))
    expect(all[0]!.endsWith('</body></html>')).toBe(true)
  })
  test('a shell that waits for data, with no boundary: rendered once it is there, whole', async () => {
    arm()
    setTimeout(release, 20)
    const all = await chunks(await app.request('/stream?mode=waits', { headers: html }))
    expect(all).toHaveLength(1)
    expect(all[0]).toContain('<div id="app"><h1 id="waited">Waited</h1></div>')
    expect(all[0]!.endsWith('</body></html>')).toBe(true)
  })
  test('a boundary that fails at once: the fallback, whole, an error logged once', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const all = await chunks(await app.request('/stream?mode=broken', { headers: html }))
    expect(all).toHaveLength(1)
    expect(all[0]).toContain('<p id="fallback">Loading</p>')
    expect(all[0]!.endsWith('</body></html>')).toBe(true)
    expect(error).toHaveBeenCalledTimes(1)
    expect(String(error.mock.calls[0]![0])).toContain('a Suspense boundary of "stream" failed')
  })
})

describe('a client that leaves (#223)', () => {
  const ends = async (res: Response, next = reader(res), ms = 1500) => {
    let text = ''
    const done = (async () => {
      for (let chunk = await next(); chunk !== null; chunk = await next()) text += chunk
      return true
    })()
    const timeout = new Promise<boolean>((resolve) => setTimeout(resolve, ms, false))
    return { closed: await Promise.race([done, timeout]), text }
  }

  test('an abort while the shell waits ends the render; nothing is logged', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    arm() // never released
    const gone = new AbortController()
    const answer = Promise.resolve(
      app.request(
        new Request('http://localhost/stream?mode=waits', { headers: html, signal: gone.signal }),
      ),
    )
    const later = () => new Promise<null>((resolve) => setTimeout(resolve, 100, null))
    expect(await Promise.race([answer, later()])).toBeNull()
    gone.abort()
    const res = await Promise.race([answer, later()])
    expect(await res?.text()).toContain('<div id="app"></div></body></html>')
    expect(error).not.toHaveBeenCalled()
    release()
  })
  test('an abort stops the render of a boundary that never settles; nothing is logged', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    arm() // never released
    const gone = new AbortController()
    const res = await app.request(
      new Request('http://localhost/stream', { headers: html, signal: gone.signal }),
    )
    const next = reader(res)
    expect(await next()).toContain('<p id="fallback">Loading</p>')
    gone.abort()
    const { closed, text: rest } = await ends(res, next)
    expect(closed).toBe(true)
    expect(rest.endsWith('</body></html>')).toBe(true)
    expect(error).not.toHaveBeenCalled()
    release() // the next test's boundary is its own
  })
  test('the abort is the only thing left out of the log: a boundary that fails is still logged', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    arm()
    const res = await app.request(
      new Request('http://localhost/stream?mode=boundary', {
        headers: html,
        signal: new AbortController().signal,
      }),
    )
    const next = reader(res)
    await next()
    release()
    while ((await next()) !== null);
    expect(String(error.mock.calls[0]![0])).toContain('a Suspense boundary of "stream" failed')
  })
  test('a request that is already aborted: no render, nothing logged', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    arm()
    const res = await app.request(
      new Request('http://localhost/stream', { headers: html, signal: AbortSignal.abort() }),
    )
    const { closed } = await ends(res)
    expect(closed).toBe(true)
    expect(error).not.toHaveBeenCalled()
    release()
  })
  test('an abort with a reason of its own (Node: a string) is not logged either', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    arm()
    const gone = new AbortController()
    const res = await app.request(
      new Request('http://localhost/stream', { headers: html, signal: gone.signal }),
    )
    const next = reader(res)
    await next()
    gone.abort('Client connection prematurely closed.')
    expect((await ends(res, next)).closed).toBe(true)
    expect(error).not.toHaveBeenCalled()
    release()
  })
})
