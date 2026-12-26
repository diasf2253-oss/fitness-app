/**
 * The live back camera with a frame to aim with. `ref.grab(maxWidth)` returns
 * the framed part as a canvas. The camera is switched off the moment this
 * unmounts or the app goes to the background.
 */
import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'

/** Where a box of `shape` (width / height) sits inside a picture, filling 88 % of it. */
export function frameIn(width, height, shape) {
  const w = Math.min(width * 0.88, height * 0.88 * shape)
  const h = w / shape
  return { x: (width - w) / 2, y: (height - h) / 2, w, h }
}

export function toCanvas(source, box, maxWidth) {
  const scale = Math.min(1, maxWidth / box.w)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(box.w * scale)
  canvas.height = Math.round(box.h * scale)
  canvas.getContext('2d', { willReadFrequently: true })
    .drawImage(source, box.x, box.y, box.w, box.h, 0, 0, canvas.width, canvas.height)
  return canvas
}

export default forwardRef(function CameraView({ shape = 1.6, onReady, onError }, ref) {
  const video = useRef(null)
  const cb = useRef({})
  cb.current = { onReady, onError }

  useEffect(() => {
    let stream = null
    let gone = false
    const stop = () => { stream?.getTracks().forEach(t => t.stop()); stream = null }
    async function start() {
      if (gone || stream) return
      const asked = Date.now()
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('No camera access here'), { name: 'NotSupportedError' })
        const s = await navigator.mediaDevices.getUserMedia({
          audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        })
        if (gone || stream || document.hidden) { s.getTracks().forEach(t => t.stop()); return }
        stream = s
        video.current.srcObject = s
        await video.current.play()
        const { width, height } = s.getVideoTracks()[0].getSettings()
        cb.current.onReady?.({ ms: Date.now() - asked, width, height })
      } catch (err) { if (!gone) { stop(); cb.current.onError?.(err) } }
    }
    // iOS freezes the picture in the background: let go, and start again on return
    const onVisibility = () => (document.hidden ? stop() : start())
    start()
    document.addEventListener('visibilitychange', onVisibility)
    return () => { gone = true; document.removeEventListener('visibilitychange', onVisibility); stop() }
  }, [])

  useImperativeHandle(ref, () => ({
    grab(maxWidth = 1600) {
      const v = video.current
      if (!v?.videoWidth || v.paused) return null
      // The video is cropped to the box on screen (object-fit: cover); aim inside what's visible
      const seen = v.clientWidth / v.clientHeight
      const w = Math.min(v.videoWidth, v.videoHeight * seen)
      const h = w / seen
      const f = frameIn(w, h, shape)
      return toCanvas(v, { ...f, x: f.x + (v.videoWidth - w) / 2, y: f.y + (v.videoHeight - h) / 2 }, maxWidth)
    },
  }), [shape])

  const frame = frameIn(100, 100 / 0.8, shape)   // the view itself is 4:5
  return (
    <div className="scan-view">
      <video ref={video} playsInline muted />
      <div className="scan-frame" style={{ width: `${frame.w}%`, aspectRatio: String(shape) }} />
    </div>
  )
})
