/**
 * How an exercise is done: our own animated clip where there is one
 * (ExerciseVideo.jsx), plus RepDB's how-to steps (https://repdb.co). An
 * exercise without a clip shows a plain icon in lists and just the steps in
 * its sheet: RepDB's own drawings are not used (owner's ruling, Dec 2026 —
 * their light-blue style clashed with the clips).
 *
 * The steps live in /exercise-media/, downloaded at build time by
 * scripts/fetch-exercise-media.mjs and found through `exercise.media_slug`.
 * Custom exercises have none, and any file can be missing offline.
 *
 * Both RepDB and MoveKit (names and muscles behind the clips) ask for a visible
 * credit — keep <ExerciseCredits /> on screen in the library and in Settings.
 */
import React, { useEffect, useState } from 'react'
import Modal from '../ui/Modal'
import ExerciseVideo from './ExerciseVideo'
import { videoFor } from '../../lib/exerciseVideos'
import { useT } from '../../i18n/I18nProvider'

const stepsUrl = slug => `/exercise-media/${encodeURIComponent(slug)}.json`

function Placeholder() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <path d="M8 12h8M5.5 8v8M8 6.5v11M16 6.5v11M18.5 8v8M3 10.5v3M21 10.5v3" />
    </svg>
  )
}

/**
 * Small still: the clip's first frame, or a plain icon. Tapping it opens the how-to sheet; `decorative` makes
 * it a plain picture, for use inside something that is already a button.
 */
export function ExerciseThumb({ exercise, decorative = false }) {
  const { t } = useT()
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)
  const slug = exercise.media_slug
  useEffect(() => setFailed(false), [slug])

  const clip = videoFor(slug)
  const picture = clip && !failed
    ? <img src={`/exercise-videos/${clip}-thumb.webp`} alt="" width="48" height="48" loading="lazy" decoding="async" onError={() => setFailed(true)} />
    : <Placeholder />
  if (decorative || !slug) return <span className="ex-thumb">{picture}</span>
  return (
    <>
      <button type="button" className="ex-thumb" onClick={() => setOpen(true)} aria-label={t('exMedia.open', { name: exercise.name })}>
        {picture}
      </button>
      {open && (
        <Modal title={exercise.name} onClose={() => setOpen(false)}>
          <ExerciseHowTo exercise={exercise} />
        </Modal>
      )}
    </>
  )
}

/** Clip + steps + tips for one library exercise. */
export function ExerciseHowTo({ exercise }) {
  const { t, lang } = useT()
  const [info, setInfo] = useState(null)
  const [failed, setFailed] = useState(false)
  const slug = exercise.media_slug

  useEffect(() => {
    let live = true
    setInfo(null)
    setFailed(false)
    fetch(stepsUrl(slug))
      .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() })
      .then(data => { if (live) setInfo(data) })
      .catch(() => { if (live) setFailed(true) })
    return () => { live = false }
  }, [slug])

  // RepDB writes in English and German; other languages read the English
  const steps = info?.steps[lang] || info?.steps.en || []
  const tips = info?.tips[lang] || info?.tips.en || []
  return (
    <div className="ex-howto">
      <ExerciseVideo exercise={exercise} />
      {failed && <p className="muted">{t('exMedia.noSteps')}</p>}
      {steps.length > 0 && (
        <>
          <h3>{t('exMedia.steps')}</h3>
          <ol>{steps.map(s => <li key={s}>{s}</li>)}</ol>
        </>
      )}
      {tips.length > 0 && (
        <>
          <h3>{t('exMedia.tips')}</h3>
          <ul>{tips.map(s => <li key={s}>{s}</li>)}</ul>
        </>
      )}
    </div>
  )
}

/** The credits both licences require: RepDB's steps, and
 *  MoveKit's exercise data (CC BY 4.0), which our clips were made from. */
export function ExerciseCredits() {
  const { t } = useT()
  const link = (href, text) => <a href={href} target="_blank" rel="noopener noreferrer">{text}</a>
  return (
    <p className="muted" style={{ textAlign: 'center', fontSize: '0.8rem' }}>
      {t('exMedia.credit', { link: link('https://repdb.co', 'RepDB (repdb.co)') })}
      <br />
      {t('exMedia.clipCredit', {
        link: link('https://movekit.com', 'MoveKit'),
        license: link('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0'),
      })}
    </p>
  )
}
