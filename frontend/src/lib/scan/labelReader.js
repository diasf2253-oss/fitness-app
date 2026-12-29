/**
 * Reads the text on a photographed label, on the device (tesseract.js). The
 * engine and language data come from our own /ocr/ folder and load on first
 * use; the photo never leaves the phone.
 */
let worker = null
let onProgress = null

function getWorker() {
  worker ??= import('tesseract.js').then(async ({ createWorker, OEM, PSM }) => {
    const base = `${window.location.origin}/ocr`
    const w = await createWorker(['eng', 'por', 'deu'], OEM.LSTM_ONLY, {
      workerPath: `${base}/worker.min.js`, corePath: base, langPath: base,
      workerBlobURL: false, cacheMethod: 'none',   // the service worker keeps the files
      logger: m => onProgress?.(m),
    })
    await w.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: '1' })
    return w
  }).catch(err => { worker = null; throw err })
  return worker
}

/** Grey, with the contrast stretched between the darkest and lightest 2 %. */
export function sharpen(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const d = img.data
  const hist = new Uint32Array(256)
  for (let i = 0; i < d.length; i += 4) {
    const g = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8
    d[i] = g
    hist[g] += 1
  }
  const cut = (d.length / 4) * 0.02
  let lo = 0
  let hi = 255
  for (let n = hist[0]; n < cut && lo < 254; n += hist[lo]) lo += 1
  for (let n = hist[255]; n < cut && hi > lo + 1; n += hist[hi]) hi -= 1
  for (let i = 0; i < d.length; i += 4) {
    d[i] = d[i + 1] = d[i + 2] = Math.max(0, Math.min(255, ((d[i] - lo) * 255) / (hi - lo)))
  }
  ctx.putImageData(img, 0, 0)
  return canvas
}

export async function readLabelText(canvas, progress) {
  onProgress = progress
  try {
    const w = await getWorker()
    const { data } = await w.recognize(sharpen(canvas))
    return data.text
  } finally { onProgress = null }
}

/** Frees the memory the reader holds (a lot, on a phone). */
export function closeLabelReader() {
  worker?.then(w => w.terminate()).catch(() => {})
  worker = null
}
