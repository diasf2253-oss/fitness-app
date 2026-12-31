/**
 * A throwaway copy of the app to audit: its own empty database, a made-up
 * account with fictional data, and a pretend login service. Everything lives
 * in a temporary folder and only listens on this laptop, so an audit can never
 * read or change real data, and never talks to Supabase.
 */
import { execFileSync, spawn } from 'node:child_process'
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { existsSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { createServer as createSocket } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HOST = '127.0.0.1'
const EMAIL = 'audit@example.com'
/** Where supabase-js keeps the session: "sb-<first part of the host>-auth-token". */
export const SESSION_KEY = 'sb-127-auth-token'

const here = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

/** The main checkout, even when this runs from a git worktree. */
export function mainCheckout() {
  const git = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: here, encoding: 'utf8' })
  return dirname(git.trim())
}

/** The checkout to audit. It needs its dependencies installed. */
export function appRoot(asked) {
  const root = resolve(asked || here)
  const missing = ['backend/.venv/bin/python', 'frontend/node_modules/vite'].filter(p => !existsSync(join(root, p)))
  if (missing.length) {
    throw new Error(`${root} is missing ${missing.join(' and ')}. Install the dependencies there, or pass --app <a checkout that has them>.`)
  }
  return root
}

const b64 = value => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url')

/** Just enough of Supabase Auth: public keys, "who am I?" and a session. */
async function pretendLogin() {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'audit', alg: 'ES256', use: 'sig' }
  const uid = randomUUID()
  const user = {
    id: uid, email: EMAIL, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {},
    email_confirmed_at: '2026-01-01T00:00:00Z', created_at: '2026-01-01T00:00:00Z',
  }
  let url
  const session = () => {
    const now = Math.floor(Date.now() / 1000)
    const body = `${b64({ alg: 'ES256', typ: 'JWT', kid: 'audit' })}.${b64({
      sub: uid, email: EMAIL, aud: 'authenticated', role: 'authenticated', iss: `${url}/auth/v1`, iat: now, exp: now + 36000,
    })}`
    const signature = sign('sha256', Buffer.from(body), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')
    return { access_token: `${body}.${signature}`, token_type: 'bearer', expires_in: 36000, expires_at: now + 36000, refresh_token: 'audit', user }
  }
  const server = createServer((req, res) => {
    const answer = req.url.includes('jwks') ? { keys: [jwk] } : req.url.includes('/user') ? user : session()
    res.writeHead(200, {
      'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*',
    })
    res.end(req.method === 'OPTIONS' ? '' : JSON.stringify(answer))
  })
  await new Promise(done => server.listen(0, HOST, done))
  url = `http://${HOST}:${server.address().port}`
  return { url, session, close: () => { server.closeAllConnections(); server.close() } }
}

function freePort() {
  return new Promise((done, fail) => {
    const socket = createSocket().once('error', fail)
    socket.listen(0, HOST, () => { const { port } = socket.address(); socket.close(() => done(port)) })
  })
}

async function untilUp(url, what, child, log) {
  for (let i = 0; i < 120; i++) {
    if (child?.exitCode != null) break
    try { if ((await fetch(url)).ok) return } catch { /* not up yet */ }
    await new Promise(done => setTimeout(done, 250))
  }
  throw new Error(`The ${what} didn't start.${log ? `\n${readFileSync(log, 'utf8').slice(-1500)}` : ''}`)
}

/**
 * Start the copy. `empty` leaves out the 60 days of fictional data, which shows
 * what a brand-new account sees. Always call close() when finished.
 */
export async function startSandbox({ app, empty = false }) {
  const tmp = mkdtempSync(join(tmpdir(), 'tracker-audit-'))
  const closers = [() => rmSync(tmp, { recursive: true, force: true })]
  let closed = false
  const close = async () => {
    if (closed) return
    closed = true
    for (const fn of closers.reverse()) { try { await fn() } catch { /* keep closing the rest */ } }
  }
  try {
    const login = await pretendLogin()
    closers.push(login.close)
    // Set every value that reaches outside, even to nothing: these win over
    // backend/.env, so real keys and the real database are never picked up.
    const env = {
      ...process.env, PYTHONDONTWRITEBYTECODE: '1',
      DATABASE_URL: `sqlite:///${join(tmp, 'audit.sqlite3')}`, ADMIN_EMAIL: EMAIL, APP_ENV: 'staging',
      SUPABASE_URL: login.url, SUPABASE_PUBLISHABLE_KEY: 'audit', SUPABASE_SECRET_KEY: '',
      ANTHROPIC_API_KEY: '', QSTASH_TOKEN: '', QSTASH_URL: '', VAPID_PRIVATE_KEY: '', VAPID_PUBLIC_KEY: '', PUBLIC_BASE_URL: '',
    }
    const backend = join(app, 'backend')
    const python = join(backend, '.venv/bin/python')
    const run = (...args) => execFileSync(python, args, { cwd: backend, env, stdio: ['ignore', 'pipe', 'pipe'] })
    run('-m', 'alembic', 'upgrade', 'head')
    run('-m', 'app.cli.seed_admin')
    run('-m', 'app.cli.seed')
    if (!empty) run('-m', 'app.cli.seed_sample', '--yes')

    const port = await freePort()
    const api = `http://${HOST}:${port}`
    const backendLog = join(tmp, 'backend.log')
    const log = openSync(backendLog, 'a')
    const child = spawn(python, ['-m', 'uvicorn', 'app.main:app', '--host', HOST, '--port', String(port)], { cwd: backend, env, stdio: ['ignore', log, log] })
    closers.push(() => child.kill())
    await untilUp(`${api}/api/ping`, 'backend', child, backendLog)

    Object.assign(process.env, {
      VITE_SUPABASE_URL: login.url, VITE_SUPABASE_PUBLISHABLE_KEY: 'audit', VITE_API_BASE_URL: '',
      VITE_APP_ENV: 'staging',   // like the server above: fictional weigh-ins count on staging only
      VITE_DEV_AUTOLOGIN_EMAIL: '', VITE_DEV_AUTOLOGIN_PASSWORD: '',
    })
    const frontend = join(app, 'frontend')
    const { createServer: createVite } = await import(pathToFileURL(join(frontend, 'node_modules/vite/dist/node/index.js')))
    const vite = await createVite({
      configFile: join(frontend, 'vite.config.js'), root: frontend, cacheDir: join(tmp, 'vite'), logLevel: 'error',
      server: { host: HOST, port: await freePort(), strictPort: true, hmr: false, proxy: { '/api': { target: api, changeOrigin: true } } },
    })
    closers.push(() => vite.close())
    await vite.listen()
    const url = `http://${HOST}:${vite.config.server.port}`
    await untilUp(url, 'frontend')

    const call = async (path, options = {}) => {
      const res = await fetch(api + path, { ...options, headers: { Authorization: `Bearer ${login.session().access_token}`, 'Content-Type': 'application/json' } })
      if (!res.ok) throw new Error(`${options.method || 'GET'} ${path}: HTTP ${res.status}`)
      return res.json()
    }
    await call('/api/auth/me')   // the first sign-in links the login to the account
    const serverErrors = () => readFileSync(backendLog, 'utf8').split('\n')
      .filter(line => /" 5\d\d |^[\w.]+(Error|Exception)\b/.test(line)).map(line => line.slice(0, 240))
    return { url, api, call, session: login.session, serverErrors, close }
  } catch (err) {
    await close()
    throw err
  }
}
