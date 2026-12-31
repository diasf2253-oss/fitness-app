/**
 * The rank-ups a finished workout earned, one after the other over the finish
 * screen. Each closes by itself; a tap goes on, Escape or "Skip" ends it all.
 */
import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../../../i18n/I18nProvider'
import { playRankUp } from '../../../lib/audio'
import { TIER_COLORS } from '../../../local/api/ranks'
import { TIERS } from '../RankEmblem'
import RankUpStage from './RankUpStage'

const DIVISIONS = ['III', 'II', 'I']
const MOST = 3          // the list on the finish screen has them all
const STAY_MS = 1300    // the finished emblem, before moving on

/**
 * Which exercises climbed a division or more, smallest climb first so the
 * biggest is the finale. An exercise's very first rank is no climb. `from` is
 * worked out from the LP gained (the ladder has 100 per division).
 */
export function rankUpsOf(exercises) {
  return exercises
    .filter(e => e.trained && e.ranked && e.lp_gained > 0)
    .map(e => {
      const step = TIERS.indexOf(e.tier) * 3 + DIVISIONS.indexOf(e.division)
      const before = Math.floor((step * 100 + e.lp - e.lp_gained) / 100)
      const tier = TIERS[Math.floor(before / 3)]
      return {
        id: e.exercise_id, name: e.exercise_name, step, before, newTier: tier !== e.tier,
        from: { tier, division: DIVISIONS[before % 3], color: TIER_COLORS[tier] },
        to: { tier: e.tier, division: e.division, color: e.color },
      }
    })
    .filter(up => up.before >= 0 && up.step > up.before)
    .sort((a, b) => a.newTier - b.newTier || a.step - b.step)
    .slice(-MOST)
}

export default function RankUps({ ups, onClose }) {
  const { t } = useT()
  const [at, setAt] = useState(0)
  const [landed, setLanded] = useState(false)
  const box = useRef(null)
  const up = ups[at]

  const next = () => {
    if (at + 1 >= ups.length) return onClose()
    setLanded(false)
    setAt(at + 1)
  }

  useEffect(() => {
    if (!landed) return undefined
    const timer = setTimeout(next, STAY_MS)
    return () => clearTimeout(timer)
  }, [landed, at])

  useEffect(() => {
    const before = document.activeElement
    const scroll = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    box.current.focus({ preventScroll: true })
    return () => {
      document.body.style.overflow = scroll
      before?.focus?.({ preventScroll: true })
    }
  }, [])

  const onKey = e => {
    if (e.key === 'Escape') onClose()
    else if (e.target === box.current && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); next() }
    else if (e.key === 'Tab') { e.preventDefault(); (e.target === box.current ? box.current.querySelector('button') : box.current).focus() }
  }

  return createPortal(
    <div ref={box} className="rank-ups" role="dialog" aria-modal="true" aria-label={t('workout.rankUp.title')}
      tabIndex={-1} onClick={next} onKeyDown={onKey}>
      <RankUpStage key={up.id} from={up.from} to={up.to} size={up.newTier ? 168 : 120}
        onHit={playRankUp} onDone={() => setLanded(true)} />
      <div className="rank-ups-head" key={`name-${up.id}`} role="status">
        <span className="muted">{t('workout.rankUp.title')}{ups.length > 1 && ` ${at + 1}/${ups.length}`}</span>
        <strong>{up.name}</strong>
      </div>
      <button type="button" className="secondary rank-ups-skip" onClick={e => { e.stopPropagation(); onClose() }}>
        {t('workout.rankUp.skip')}
      </button>
    </div>,
    document.body,
  )
}
