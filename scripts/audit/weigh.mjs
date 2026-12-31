/** Builds the app in memory (nothing is written) and prints what its first file is made of, as JSON. */
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'

const frontend = join(process.argv[2], 'frontend')
const { build } = await import(pathToFileURL(join(frontend, 'node_modules/vite/dist/node/index.js')))
const { output } = await build({
  configFile: join(frontend, 'vite.config.js'), root: frontend, logLevel: 'silent', build: { write: false, copyPublicDir: false },
})
const chunks = output.filter(o => o.type === 'chunk')
const entry = chunks.find(c => c.isEntry)
const kb = n => Math.round(n / 1024)
const parts = {}
for (const [id, { renderedLength }] of Object.entries(entry.modules)) {
  const pkg = id.split('node_modules/').pop().split('/')
  const key = id.includes('node_modules/')
    ? (pkg[0].startsWith('@') ? pkg.slice(0, 2).join('/') : pkg[0])
    : `src/${id.split('/src/')[1]?.split('/').slice(0, 2).join('/') ?? 'other'}`
  parts[key] = (parts[key] || 0) + renderedLength
}
console.log(JSON.stringify({
  entryKB: kb(entry.code.length), entryGzipKB: kb(gzipSync(entry.code).length), laterFiles: chunks.length - 1,
  biggestParts: Object.entries(parts).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([part, n]) => ({ part, kbBeforeMinifying: kb(n) })),
}))
