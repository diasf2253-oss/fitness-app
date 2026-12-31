/**
 * A hidden Chrome with an empty temporary profile, driven over Chrome's own
 * debugging connection (no extra packages). It is not the person's Chrome: none
 * of their tabs, logins or history are in it.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CHROME = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
].find(path => path && existsSync(path))

export const wait = ms => new Promise(done => setTimeout(done, ms))

export async function startChrome() {
  if (!CHROME) throw new Error('Google Chrome not found. Install it, or set CHROME_PATH.')
  const profile = mkdtempSync(join(tmpdir(), 'tracker-audit-chrome-'))
  const child = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio', 'about:blank'], { stdio: 'ignore' })
  const gone = new Promise(done => child.once('exit', done))
  const close = async () => {
    child.kill()
    await Promise.race([gone, wait(3000)])
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
  try {
    const portFile = join(profile, 'DevToolsActivePort')
    for (let i = 0; i < 80 && !existsSync(portFile); i++) await wait(125)
    await wait(100)
    const [port, path] = readFileSync(portFile, 'utf8').trim().split('\n')
    const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`)
    await new Promise((done, fail) => { ws.onopen = done; ws.onerror = () => fail(new Error("Couldn't connect to Chrome.")) })

    let nextId = 0
    const waiting = new Map()
    const listeners = new Map()   // sessionId -> fn(event)
    ws.onmessage = ({ data }) => {
      const msg = JSON.parse(data)
      if (!msg.id) { listeners.get(msg.sessionId)?.(msg); return }
      const { done, fail } = waiting.get(msg.id)
      waiting.delete(msg.id)
      msg.error ? fail(new Error(msg.error.message)) : done(msg.result)
    }
    const send = (method, params = {}, sessionId) => new Promise((done, fail) => {
      const id = ++nextId
      const timer = setTimeout(() => { waiting.delete(id); fail(new Error(`${method} took over 45 s`)) }, 45000)
      waiting.set(id, { done: r => { clearTimeout(timer); done(r) }, fail: e => { clearTimeout(timer); fail(e) } })
      ws.send(JSON.stringify({ id, method, params, sessionId }))
    })

    /** A page in its own private window: nothing is shared between two of them. */
    async function openPage({ width, height, mobile, storage = {} }) {
      const { browserContextId } = await send('Target.createBrowserContext')
      const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId })
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
      const on = (method, params) => send(method, params, sessionId)
      const problems = new Set()
      listeners.set(sessionId, ({ method, params }) => {
        if (method === 'Runtime.exceptionThrown') {
          const e = params.exceptionDetails
          problems.add(`crash: ${(e.exception?.description || e.text).split('\n')[0].slice(0, 240)}`)
        } else if (method === 'Runtime.consoleAPICalled' && params.type === 'error') {
          problems.add(`console: ${params.args.map(a => a.value ?? a.description ?? '').join(' ').split('\n')[0].slice(0, 240)}`)
        } else if (method === 'Network.responseReceived' && params.response.status >= 400) {
          problems.add(`HTTP ${params.response.status}: ${params.response.url.replace(/^https?:\/\/[^/]+/, '')}`)
        }
      })
      await Promise.all([on('Page.enable'), on('Runtime.enable'), on('Network.enable')])
      await on('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile })
      // Reduced motion: animations end at once, so nothing is measured halfway.
      await on('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
      await on('Page.addScriptToEvaluateOnNewDocument', {
        source: `if (location.protocol === 'http:') for (const [k, v] of ${JSON.stringify(Object.entries(storage))}) localStorage.setItem(k, v)`,
      })
      const evaluate = async expression => {
        const { result, exceptionDetails } = await on('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text)
        return result.value
      }
      return {
        evaluate,
        goto: async url => { await on('Page.navigate', { url }); await wait(400) },
        /** Problems since the last call. */
        problems: () => { const list = [...problems]; problems.clear(); return list },
        screenshot: async () => {
          const { data } = await on('Page.captureScreenshot', { format: 'jpeg', quality: 70 })
          return Buffer.from(data, 'base64')
        },
        close: async () => { listeners.delete(sessionId); await send('Target.disposeBrowserContext', { browserContextId }) },
      }
    }
    return { openPage, close: async () => { ws.close(); await close() } }
  } catch (err) {
    await close()
    throw err
  }
}
