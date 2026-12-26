/**
 * Looping demo clip of an exercise (our own Blender animations).
 *
 * The files live in /exercise-videos/, and lib/exerciseVideos.js knows which
 * clip belongs to which `media_slug`. An exercise without a clip shows
 * `children` instead; so does a clip that cannot be loaded.
 *
 * A clip plays only while it is on screen. With "reduce motion" on, or when
 * the phone blocks autoplay (low power mode), it waits for a tap.
 */
import React, { useEffect, useRef, useState } from 'react'
import { useT } from '../../i18n/I18nProvider'
import { isClosestMatch, videoFor } from '../../lib/exerciseVideos'

const FILL = { position: 'absolute', inset: 0, width: '100%', height: '100%' }
const PLAY = { ...FILL, borderRadius: 0, boxShadow: 'none', background: 'transparent', color: 'var(--color-primary)', fontSize: 44, lineHeight: 1 }

export default function ExerciseVideo({ exercise, children = null }) {
  const { t } = useT()
  const ref = useRef(null)
  const clip = videoFor(exercise.media_slug)
  const [paused, setPaused] = useState(false)
  // A clip can fail once while the service worker takes over the page, so it gets a second try.
  const [error, setError] = useState({ clip: null, count: 0 })
  const tries = error.clip === clip ? error.count : 0

  useEffect(() => {
    const video = ref.current
    if (!video) return undefined
    // React sets the property but not the attribute; iOS wants both before play().
    video.muted = true
    video.defaultMuted = true
    setPaused(false)

    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setPaused(true)
      return undefined
    }
    const play = () => video.play()?.catch(err => { if (err.name === 'NotAllowedError') setPaused(true) })
    if (!('IntersectionObserver' in window)) {
      play()
      return () => video.pause()
    }
    const observer = new IntersectionObserver(
      ([entry]) => (entry.isIntersecting ? play() : video.pause()),
      { threshold: 0.2 },
    )
    observer.observe(video)
    return () => { observer.disconnect(); video.pause() }
  }, [clip, tries])

  if (!clip || tries > 1) return children

  const label = t('exMedia.alt', { name: exercise.name })
  const start = () => ref.current?.play()?.then(() => setPaused(false), () => {})
  return (
    <>
    <div className="ex-demo">
      <video
        key={`${clip}-${tries}`}
        ref={ref}
        src={`/exercise-videos/${clip}.mp4${tries ? '?retry' : ''}`}
        poster={`/exercise-videos/${clip}.webp`}
        width="960" height="960"
        style={{ ...FILL, objectFit: 'cover' }}
        muted loop playsInline preload="metadata"
        disablePictureInPicture disableRemotePlayback
        aria-label={label}
        onError={() => setError({ clip, count: tries + 1 })}
      />
      {paused && <button type="button" style={PLAY} onClick={start} aria-label={label}>▶</button>}
    </div>
    {isClosestMatch(exercise.media_slug) && <p className="muted ex-demo-note">{t('exMedia.closest')}</p>}
    </>
  )
}
