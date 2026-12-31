#!/usr/bin/env node
/**
 * The measured half of /audit. Starts a throwaway copy of the app (sandbox.mjs),
 * opens every screen in a hidden Chrome, and writes report.md, report.json and
 * screenshots. It reports; it never edits the app.
 *
 *   node scripts/audit/run.mjs                     everything
 *   node scripts/audit/run.mjs --area diet         one area: health, training, diet or shared
 *   node scripts/audit/run.mjs --serve             just run the copy, to click around in it
 *   node scripts/audit/run.mjs --serve --empty     the same, as a brand-new account
 *
 *   --app <folder>   the checkout to audit (default: this one)
 *   --out <folder>   where to write (default: notes/audits/<date> in the main checkout)
 */
import { execFile } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs, promisify } from 'node:util'
import { startChrome, wait } from './chrome.mjs'
import { SESSION_KEY, appRoot, mainCheckout, startSandbox } from './sandbox.mjs'

const EXERCISE = '/exercise/…'   // the first one in the library: ids differ per device
const PAGES = {
  health: ['/health', '/calendar', '/insights', '/report'],
  training: ['/workout', '/routines', '/history', '/history?view=sports', '/history?view=muscles', '/ranks', '/generator', '/exercises', EXERCISE],
  diet: ['/diet', '/diet/plan', '/diet/overview', '/diet/goal'],
  shared: ['/settings', '/admin'],
}
const PHONE = { width: 390, height: 844, mobile: true }
const COMPUTER = { width: 1350, height: 850, mobile: false }
const LANGUAGES = ['de', 'pt-BR']
const TOUCH = ['signed-out', 'new-account', 'no-weigh-in', 'phone', 'empty']   // the English phone views
const HERE = dirname(fileURLToPath(import.meta.url))
const inpage = readFileSync(join(HERE, 'inpage.js'), 'utf8')

const { values: opt } = parseArgs({ options: {
  area: { type: 'string' }, app: { type: 'string' }, out: { type: 'string' },
  serve: { type: 'boolean' }, empty: { type: 'boolean' },
} })
if (opt.area && !PAGES[opt.area]) {
  console.error(`Unknown area "${opt.area}". Use one of: ${Object.keys(PAGES).join(', ')}.`)
  process.exit(2)
}

const open = []   // things to shut down, newest first
let stopping = null
const shutDown = () => (stopping ??= (async () => { for (const x of open.reverse()) await x.close().catch(() => {}) })())
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => shutDown().then(() => process.exit(130)))

const keep = async thing => { const x = await thing; open.push(x); return x }
const say = line => console.log(line)

try {
  const app = appRoot(opt.app)
  if (opt.serve) await serve(app)
  else await audit(app)
} catch (err) {
  console.error(err.message)
  process.exitCode = 1
} finally {
  await shutDown()
}
process.exit()

async function serve(app) {
  const box = await keep(startSandbox({ app, empty: opt.empty }))
  await box.call('/api/settings', { method: 'PUT', body: JSON.stringify({ onboarded: !opt.empty, tour_seen: !opt.empty }) })
  say(`Running at ${box.url} with a made-up account. To sign in, run this in the page's console and reload:`)
  say(`localStorage.setItem('${SESSION_KEY}', JSON.stringify(${JSON.stringify(box.session())})); localStorage.setItem('local_first', '1')`)
  say('Ctrl+C stops it and deletes it.')
  await new Promise(() => {})
}

async function audit(app) {
  const today = new Date().toLocaleDateString('sv')
  const out = resolve(opt.out || join(mainCheckout(), 'notes/audits', today + (opt.area ? `-${opt.area}` : '')))
  const shots = join(out, 'screens')
  mkdirSync(shots, { recursive: true })
  const chosen = opt.area ? PAGES[opt.area] : Object.values(PAGES).flat()
  const has = area => !opt.area || opt.area === area
  const report = { date: today, app, area: opt.area || 'all', screens: [] }

  // What people download before the app opens. A process of its own, because the
  // copies below switch this one to development mode.
  const weighing = promisify(execFile)(process.execPath, [join(HERE, 'weigh.mjs'), app], { env: { ...process.env, NODE_ENV: 'production' } })
    .then(({ stdout }) => JSON.parse(stdout), err => ({ error: err.message.slice(0, 300) }))
  const chrome = await keep(startChrome())
  const [full, fresh] = await Promise.all([keep(startSandbox({ app })), keep(startSandbox({ app, empty: true }))])
  say('The throwaway copies are running.')

  const signedIn = box => ({ [SESSION_KEY]: JSON.stringify(box.session()), local_first: '1' })
  const settings = (box, body) => box.call('/api/settings', { method: 'PUT', body: JSON.stringify(body) })
  const onScreen = page => page.evaluate(`(async () => {
    const quiet = () => document.querySelector('#root')?.innerText.trim() && !document.querySelector('.loading, .spinner, [aria-busy=true]')
    for (let i = 0; i < 60 && !quiet(); i++) await new Promise(r => setTimeout(r, 100))
    await document.fonts.ready
    await new Promise(r => setTimeout(r, 700))
  })()`)
  async function look(page, view, label) {
    await onScreen(page)
    const image = `${view}${label.replace(/[^a-z0-9]+/gi, '-').replace(/-$/, '')}.jpg`
    const found = await page.evaluate(`${inpage}; window.__audit()`)
    await wait(300)   // colours fade when the area changes: let them settle first
    writeFileSync(join(shots, image), await page.screenshot())
    report.screens.push({ view, screen: label, image, ...found, problems: page.problems() })
  }
  /** Every chosen page, shared between two windows to save time. Returns the first. */
  async function tour(box, view, size, pages = chosen) {
    const half = Math.ceil(pages.length / 2)
    const windows = await Promise.all([pages.slice(0, half), pages.slice(half)].filter(list => list.length).map(async list => {
      const page = await chrome.openPage({ ...size, storage: signedIn(box) })
      for (const path of list) {
        let address = path
        if (path === EXERCISE) {
          await page.goto(`${box.url}/exercises`); await onScreen(page)
          address = `/exercise/${await page.evaluate("import('/src/lib/api.js').then(m => m.apiFetch('/api/exercises')).then(list => list[0].id)")}`
        }
        await page.goto(box.url + address)
        await look(page, view, path)
      }
      return page
    }))
    await Promise.all(windows.slice(1).map(p => p.close()))
    return windows[0]
  }

  // 1. First steps: signed out, then the new-account intro.
  if (has('shared')) {
    const out = await chrome.openPage(PHONE)
    for (const path of ['/login', '/join']) { await out.goto(full.url + path); await look(out, 'signed-out', path) }
    await out.close()
    const intro = await chrome.openPage({ ...PHONE, storage: signedIn(fresh) })
    await intro.goto(fresh.url); await look(intro, 'new-account', '/intro')
    await intro.close()
  }
  await Promise.all([full, fresh].map(box => settings(box, { onboarded: true, tour_seen: true })))

  // 2. Lifts but no weigh-in is a state of its own (sample weigh-ins never count for ranks).
  if (has('training')) await (await tour(full, 'no-weigh-in', PHONE, ['/ranks'])).close()
  await full.call('/api/health/weight', { method: 'POST', body: JSON.stringify({ date: today, weight_kg: 82.5, source: 'manual' }) })

  // 3. Every page: phone, computer and an account with nothing in it yet.
  const views = await Promise.all([tour(full, 'phone', PHONE), tour(full, 'computer', COMPUTER), tour(fresh, 'empty', PHONE)])
  say(`Measured ${report.screens.length} screens.`)

  // 4. Does the phone's own copy of the API answer like the server?
  report.parity = await compareAnswers(full, views[0], today)

  // 5. A workout in progress.
  if (has('training')) {
    const page = views[0]
    await page.goto(`${full.url}/workout`); await onScreen(page)
    const started = await page.evaluate(`(() => { const b = [...document.querySelectorAll('button, a')].find(e => /^Upper A/.test(e.innerText.trim())); b?.click(); return !!b })()`)
    if (started) { await wait(1200); await look(page, 'phone', '/workout (in progress)') }
    else report.screens.push({ view: 'phone', screen: '/workout (in progress)', problems: ["audit: couldn't start the seeded routine \"Upper A\""] })
  }
  await Promise.all(views.map(p => p.close()))

  // 6. Longer words: German and Portuguese on the phone.
  for (const language of LANGUAGES) {
    await settings(full, { language })
    await (await tour(full, language, { ...PHONE })).close()
  }
  report.serverErrors = [...new Set([...full.serverErrors(), ...fresh.serverErrors()])]

  report.bundle = await weighing

  writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 1))
  writeFileSync(join(out, 'report.md'), markdown(report))
  say(`Done: ${report.screens.length} screens. Report: ${join(out, 'report.md')}`)
}

/** Every GET the server offers without an id in its address, asked both ways. */
async function compareAnswers(box, page, today) {
  const spec = await box.call('/openapi.json')
  const paths = Object.entries(spec.paths).filter(([path, ops]) =>
    ops.get && path.startsWith('/api/') && !path.includes('{') && !/\/api\/(auth|admin|sync|push|dev|coach|ingest|ping)/.test(path))
    .map(([path, ops]) => {
      const needed = (ops.get.parameters || []).filter(p => p.in === 'query' && p.required)
      return needed.length ? `${path}?${needed.map(p => `${p.name}=${/month/.test(p.name) ? today.slice(0, 7) : /year/.test(p.name) ? today.slice(0, 4) : today}`).join('&')}` : path
    })
  return page.evaluate(`(async () => {
    const { apiFetch } = await import('/src/lib/api.js')
    const token = JSON.parse(localStorage.getItem('${SESSION_KEY}')).access_token
    const ignore = /^(id|uuid|user_id|updated_at|created_at|generated_at|server_time)$|_id$/
    const diff = (a, b, at, list) => {
      if (list.length > 7) return list
      if (typeof a === 'number' && typeof b === 'number') {
        const gap = Math.abs(a - b)
        if (gap > 1e-6) list.push({ at, server: a, phone: b, rounding: gap <= (Number.isInteger(a) && Number.isInteger(b) ? 1 : 0.1001) })
      } else if (a && b && typeof a === 'object' && typeof b === 'object') {
        if (Array.isArray(a) && a.length !== b.length) list.push({ at: at + '.length', server: a.length, phone: b.length })
        else if (!Array.isArray(a) && Object.keys(a).length && Object.keys(a).every(k => /^\\d+$/.test(k))) return list   // keyed by row id
        else for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!ignore.test(k)) diff(a[k], b[k], at + '.' + k, list)
      } else if ((a ?? null) !== (b ?? null)) list.push({ at, server: JSON.stringify(a)?.slice(0, 60), phone: JSON.stringify(b)?.slice(0, 60) })
      return list
    }
    const result = { same: [], different: [], notCompared: [] }
    for (const path of ${JSON.stringify(paths)}) {
      const res = await fetch(path, { headers: { Authorization: 'Bearer ' + token } })
      if (!res.ok || !(res.headers.get('content-type') || '').includes('json')) { result.notCompared.push(path + ' (server: ' + res.status + ')'); continue }
      const server = await res.json()
      try {
        const list = diff(server, await apiFetch(path), '', [])
        list.length ? result.different.push({ path, list }) : result.same.push(path)
      } catch (err) { result.different.push({ path, list: [{ at: 'phone error', server: 'ok', phone: err.message }] }) }
    }
    return result
  })()`)
}

function markdown(r) {
  const lines = [`# Audit measurements · ${r.date} · ${r.area}`, '',
    'Made by `scripts/audit/run.mjs` on fictional data. These are leads to check, not confirmed problems.', '']
  /** One line per thing, with the screens it was seen on. */
  const section = (title, key, note, views) => {
    const found = new Map()
    for (const s of r.screens) {
      if (views && !views.includes(s.view)) continue
      for (const item of s[key] || []) {
        const id = item.replace(/ \(×\d+\)$/, '')
        found.set(id, [...(found.get(id) || []), `${s.screen}${s.view === 'phone' ? '' : ` (${s.view})`}`])
      }
    }
    lines.push(`## ${title} (${found.size})`, '', ...(note ? [note, ''] : []))
    lines.push(...(found.size ? [...found].map(([id, on]) => `- ${id} · ${on.length > 5 ? `${on.slice(0, 5).join(', ')} and ${on.length - 5} more` : on.join(', ')}`) : ['None.']), '')
  }
  section('Errors on a page', 'problems')
  lines.push('## Server errors', '', ...(r.serverErrors.length ? r.serverErrors.map(e => `- \`${e}\``) : ['None.']), '')
  section('Sticks out sideways', 'wide')
  section('Text cut off', 'cut')
  section('Controls without a name', 'unlabelled', 'A screen reader has nothing reliable to say for these.', TOUCH)
  section('Low contrast', 'faint', 'Only text on a plain background; text over a scene needs an eye.')
  section('Tap area under 44 px', 'small', 'Phone only, in English. Width x height of what reacts to a finger.', TOUCH)
  section('Text under 11 px', 'tiny', '', TOUCH)
  const headings = r.screens.filter(s => s.headings !== undefined && s.headings !== 1)
  lines.push('## Not exactly one main heading', '', ...(headings.length ? headings.map(s => `- ${s.screen} (${s.view}): ${s.headings}`) : ['None.']), '')
  const p = r.parity
  lines.push('## Phone copy vs server', '', `${p.same.length} answers match.`, '')
  for (const { path, list } of p.different) {
    const real = list.filter(d => !d.rounding)
    lines.push(real.length ? `- **${path}**: ${real.map(d => `${d.at || 'answer'}: server ${d.server}, phone ${d.phone}`).join('; ')}` : `- ${path}: last-digit rounding only (${list[0].at}: ${list[0].server} vs ${list[0].phone})`)
  }
  if (p.notCompared.length) lines.push('', `Not compared: ${p.notCompared.join(', ')}`)
  const b = r.bundle
  lines.push('', '## Download before the app opens', '', ...(b.error ? [`Couldn't build: ${b.error}`] : [`${b.entryKB} KB (${b.entryGzipKB} KB compressed); ${b.laterFiles} other files load later.`, '',
    ...b.biggestParts.map(x => `- ${x.part}: ${x.kbBeforeMinifying} KB before minifying`)]), '')
  return lines.join('\n')
}
