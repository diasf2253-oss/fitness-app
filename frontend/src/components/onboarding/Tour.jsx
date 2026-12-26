/**
 * The "how the app works" tour — Part B of the new-account intro.
 *
 * Dims the screen, cuts a spotlight around one part of the navigation at a time and
 * shows a short tip with Next / Skip. It stays on the current page and only
 * points at the nav, so nothing jumps around underneath. Rules (which stops,
 * when to show, where the card goes) live in tourLogic.js.
 *
 * `onClose()` runs on Done, Skip or Escape; the caller saves `tour_seen`.
 */
import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { cardPosition, tourSteps, visibleRect } from './tourLogic'
import { useT } from '../../i18n/I18nProvider'

/** Lets any screen (Settings' "Show the tour again") start the tour. */
export const TourContext = createContext({ startTour: () => {} })
export const useTour = () => useContext(TourContext)

const PAD = 6   // spotlight breathing room around the highlighted link

function measure(target) {
  return visibleRect(document.querySelectorAll(`[data-tour="${target}"]`))
}

export default function Tour({ onClose, canSwitch = true }) {
  const { t } = useT()
  const steps = tourSteps(canSwitch)
  const [index, setIndex] = useState(0)
  // Glide between stops, but appear in place the first time (no slide in
  // from the corner while the first position is being measured).
  const [glide, setGlide] = useState(false)
  const [rect, setRect] = useState(null)
  const [pos, setPos] = useState({ top: -9999, left: -9999 })
  const cardRef = useRef(null)
  const nextRef = useRef(null)
  const step = steps[index]
  const last = index === steps.length - 1

  // Re-measure on every step and whenever the window changes size or scrolls.
  useLayoutEffect(() => {
    // The gear scrolls away with the page, and the tour can start far down Settings
    if (window.scrollY > 0) window.scrollTo(0, 0)
    const update = () => setRect(measure(step.target))
    update()
    // The nav may still be sliding/fading in when the tour opens straight
    // after the intro — measure again once it has settled.
    const settle = setTimeout(update, 400)
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      clearTimeout(settle)
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [step.target])

  // Place the card once its size is known.
  useLayoutEffect(() => {
    const card = cardRef.current
    if (!card) return
    const size = { width: card.offsetWidth, height: card.offsetHeight }
    setPos(cardPosition(rect, { width: window.innerWidth, height: window.innerHeight }, size))
  }, [rect, index])

  useEffect(() => {
    nextRef.current?.focus()
    if (index > 0) setGlide(true)
  }, [index])

  const next = useCallback(() => {
    if (last) onClose()
    else setIndex(i => i + 1)
  }, [last, onClose])

  useEffect(() => {
    const onKey = e => {
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowRight') next()
      else if (e.key === 'ArrowLeft') setIndex(i => Math.max(0, i - 1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [next, onClose])

  return (
    <div className={glide ? 'tour tour-glide' : 'tour'} role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-text">
      {rect ? (
        <div className="tour-spot" aria-hidden="true" style={{
          top: rect.top - PAD, left: rect.left - PAD,
          width: rect.width + PAD * 2, height: rect.height + PAD * 2,
        }} />
      ) : (
        <div className="tour-dim" aria-hidden="true" />
      )}
      <div className="tour-card" ref={cardRef} style={{ top: pos.top, left: pos.left }}>
        <div className="tour-count">{t('tour.count', { n: index + 1, total: steps.length })}</div>
        <h2 id="tour-title" className="tour-title">{t(step.title)}</h2>
        <p id="tour-text" className="tour-text">{t(step.text)}</p>
        <div className="tour-actions">
          {!last && <button type="button" className="tour-skip" onClick={onClose}>{t('tour.skip')}</button>}
          {index > 0 && (
            <button type="button" className="tour-back" onClick={() => setIndex(i => i - 1)}>{t('common.back')}</button>
          )}
          <button type="button" className="tour-next" ref={nextRef} onClick={next}>
            {last ? t('common.done') : t('common.next')}
          </button>
        </div>
      </div>
    </div>
  )
}
