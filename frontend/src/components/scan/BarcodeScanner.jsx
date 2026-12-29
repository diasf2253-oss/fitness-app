/** Point the camera at a product: calls onCode(digits) once the same barcode
 *  has been read twice. A photo works too, for when the live camera won't open. */
import React, { useEffect, useRef, useState } from 'react'
import { useT } from '../../i18n/I18nProvider'
import { readBarcode } from '../../lib/scan/barcode'
import CameraView, { toCanvas } from './CameraView'

const read = canvas => readBarcode(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height))

async function fromPhoto(file) {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return await read(toCanvas(img, { x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight }, 1600))
  } finally { URL.revokeObjectURL(url) }
}

export default function BarcodeScanner({ onCode }) {
  const { t } = useT()
  const [open, setOpen] = useState(false)       // the camera is showing a picture
  const [message, setMessage] = useState(null)
  const [blocked, setBlocked] = useState(false)
  const view = useRef(null)
  const found = useRef(onCode)
  found.current = onCode

  useEffect(() => {
    if (!open) return
    let on = true
    let last = null
    async function look() {
      try {
        const canvas = view.current?.grab(1000)
        const code = canvas && await read(canvas)
        if (!on) return
        if (code && code === last) { on = false; found.current(code); return }
        if (code) last = code
        setMessage(m => (m === t('diary.scan.failed') ? null : m))
      } catch {
        // Usually the reader couldn't download: say so, and keep trying
        if (on) { setMessage(t('diary.scan.failed')); setTimeout(look, 2000) }
        return
      }
      if (on) setTimeout(look, 150)
    }
    look()
    return () => { on = false }
  }, [open, t])

  async function onPhoto(ev) {
    const file = ev.target.files?.[0]
    ev.target.value = ''
    if (!file) return
    setMessage(null)
    try {
      const code = await fromPhoto(file)
      if (code) found.current(code)
      else setMessage(t('diary.scan.notInPhoto'))
    } catch { setMessage(t('diary.scan.photoFailed')) }
  }

  return (
    <div>
      {!blocked && (
        <CameraView ref={view} shape={1.6} onReady={() => setOpen(true)}
          onError={err => { setBlocked(true); setMessage(t(err.name === 'NotAllowedError' ? 'diary.scan.notAllowed' : 'diary.scan.noCamera')) }} />
      )}
      {!blocked && <p className="muted" style={{ textAlign: 'center', margin: '0.8rem 0' }}>{t('diary.scan.aim')}</p>}
      {message && <p role="status">{message}</p>}
      <label className="scan-photo">
        {t('diary.scan.photo')}
        <input type="file" accept="image/*" capture="environment" onChange={onPhoto} />
      </label>
    </div>
  )
}
