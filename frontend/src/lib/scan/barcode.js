/**
 * Reads product barcodes on the device (zxing-wasm). iPhone Safari has no
 * usable built-in scanner, so we ship one; it loads on first use only.
 */
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url'

let ready = null

/** Load the reader ahead of the first frame. Served by us, not a CDN. */
export function prepareBarcodes() {
  ready ??= prepareZXingModule({
    overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
    fireImmediately: true,
  }).catch(err => { ready = null; throw err })   // offline the first time: let the next try load it
  return ready
}

/** The digits of the first product barcode in the picture, or null. */
export async function readBarcode(imageData) {
  await prepareBarcodes()
  const found = await readBarcodes(imageData, {
    formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE'], tryHarder: true, maxNumberOfSymbols: 1,
  })
  return found.find(r => r.isValid)?.text ?? null
}
