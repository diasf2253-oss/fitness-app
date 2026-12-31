import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// The label reader (tesseract.js) loads its engine and language data by file
// name at run time. We serve them ourselves, from /ocr/, so scanning needs no
// outside service and keeps working offline. They come straight out of
// node_modules: nothing large is committed.
const OCR_FILES = {
  'worker.min.js': 'tesseract.js/dist/worker.min.js',
  ...Object.fromEntries(['relaxedsimd-lstm', 'simd-lstm', 'lstm'].map(v =>
    [`tesseract-core-${v}.wasm.js`, `tesseract.js-core/tesseract-core-${v}.wasm.js`])),
  ...Object.fromEntries(['eng', 'por', 'deu'].map(l =>
    [`${l}.traineddata.gz`, `@tesseract.js-data/${l}/4.0.0_best_int/${l}.traineddata.gz`])),
}
const ocrSource = name => readFileSync(fileURLToPath(new URL(`./node_modules/${OCR_FILES[name]}`, import.meta.url)))

const ocrFiles = {
  name: 'ocr-files',
  configureServer(server) {
    server.middlewares.use('/ocr/', (req, res, next) => {
      const name = req.url.split('?')[0].replace(/^\//, '')
      if (!OCR_FILES[name]) return next()
      res.setHeader('Content-Type', name.endsWith('.js') ? 'text/javascript' : 'application/octet-stream')
      res.end(ocrSource(name))
    })
  },
  generateBundle() {
    for (const name of Object.keys(OCR_FILES)) this.emitFile({ type: 'asset', fileName: `ocr/${name}`, source: ocrSource(name) })
  },
}

// Every code file of the build, for the service worker (public/sw.js) to save
// at install: the pages are loaded one by one, and must all work offline.
const precacheList = {
  name: 'precache-list',
  generateBundle(_options, bundle) {
    const files = Object.keys(bundle).filter(f => /^assets\/.*\.(js|css|woff2)$/.test(f)).map(f => `/${f}`)
    this.emitFile({ type: 'asset', fileName: 'precache.json', source: JSON.stringify(files) })
  },
}

// Proxy /api calls to the FastAPI backend during development.
// In production, you'd configure your reverse proxy (nginx, etc.) instead.
export default defineConfig({
  plugins: [react(), ocrFiles, precacheList],
  test: { setupFiles: './src/testSetup.js' },
  server: {
    host: true, // bind to 0.0.0.0 so phone on same WiFi can reach the dev server
    // PORT lets a harness (e.g. Claude Code's preview) assign a free port
    port: Number(process.env.PORT) || 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
    },
  },
})
