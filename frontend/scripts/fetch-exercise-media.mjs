/**
 * Downloads RepDB's exercise drawings and how-to steps into
 * public/exercise-media/ (git-ignored). Runs before `npm run dev` / `build`.
 *
 * Why at build time and not in git: RepDB's free licence (https://repdb.co)
 * allows use inside an app with a visible credit, but not republishing the set
 * — and this repo is public.
 *
 * Output:  <id>.webp        the start pose (or the only one)
 *          <id>-peak.webp   the end pose, when there is one
 *          <id>.json        { animated, steps: {en, de}, tips: {en, de} }
 *          .version         the finished version, so later runs skip this
 *
 * A missing or incomplete download fails the build. With --optional (dev) it
 * only warns: the app shows placeholders.
 *
 * Keep REPDB_COMMIT equal to the one in backend/app/cli/import_exercises.py,
 * and bump MEDIA_CACHE in public/sw.js when it changes.
 */
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const REPDB_COMMIT = '240f80216db18050f19d9cd8402ca126476d2b96'
const LAYOUT = 1   // bump when the output format below changes
const VERSION = `${REPDB_COMMIT}-${LAYOUT}`
const URL_ = `https://codeload.github.com/RepDB/exercise-dataset/tar.gz/${REPDB_COMMIT}`
const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/exercise-media')
const SAFE_ID = /^[a-z0-9-]+$/

async function download() {
  let lastError
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(URL_, { signal: AbortSignal.timeout(180_000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return Buffer.from(await res.arrayBuffer())
    } catch (err) {
      lastError = err
      console.warn(`exercise media: attempt ${attempt} failed (${err.message})`)
    }
  }
  throw lastError
}

async function main() {
  const stamp = path.join(OUT, '.version')
  if (existsSync(stamp) && readFileSync(stamp, 'utf8') === VERSION) return

  console.log('exercise media: downloading RepDB drawings (one time per version)…')
  const work = mkdtempSync(path.join(tmpdir(), 'repdb-'))
  // Build next to the target and swap at the end: never a half-filled folder.
  const next = `${OUT}.tmp`
  try {
    const archive = path.join(work, 'repdb.tar.gz')
    writeFileSync(archive, await download())
    execFileSync('tar', ['-xzf', archive, '-C', work])
    const root = path.join(work, `exercise-dataset-${REPDB_COMMIT}`)

    rmSync(next, { recursive: true, force: true })
    mkdirSync(next, { recursive: true })
    const { exercises, count } = JSON.parse(readFileSync(path.join(root, 'exercises.json'), 'utf8'))
    if (exercises.length !== count) throw new Error(`expected ${count} exercises, got ${exercises.length}`)
    for (const ex of exercises) {
      if (!SAFE_ID.test(ex.id)) throw new Error(`unexpected exercise id ${ex.id}`)
      const flat = ex.images.flat
      const animated = !!(flat.start && flat.peak)
      const copy = (from, to) => copyFileSync(path.join(root, 'images/flat', path.basename(from)), path.join(next, to))
      copy(animated ? flat.start : flat.main, `${ex.id}.webp`)
      if (animated) copy(flat.peak, `${ex.id}-peak.webp`)
      writeFileSync(path.join(next, `${ex.id}.json`), JSON.stringify({
        animated,
        steps: { en: ex.instructions_en, de: ex.instructions_de },
        tips: { en: ex.tips_en, de: ex.tips_de },
      }))
    }
    writeFileSync(path.join(next, '.version'), VERSION)
    rmSync(OUT, { recursive: true, force: true })
    renameSync(next, OUT)
    console.log(`exercise media: ${count} exercises ready`)
  } finally {
    rmSync(work, { recursive: true, force: true })
    rmSync(next, { recursive: true, force: true })
  }
}

main().catch((err) => {
  if (process.argv.includes('--optional')) {
    console.warn(`exercise media: skipped (${err.message}) — exercises show placeholders`)
    return
  }
  console.error(`exercise media: ${err.message}`)
  process.exit(1)
})
