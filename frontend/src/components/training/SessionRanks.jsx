/**
 * LP while and after working out: the line on each exercise card, and the
 * finish screen's list. The numbers come from GET /api/ranks/session/{id}.
 *
 * LP only rises when a set beats the best ever, so on every other set the line
 * says how close it came instead. The wording stays factual (PRODUCT.md: the
 * app never congratulates).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { apiFetch } from '../../lib/api'
import { useT } from '../../i18n/I18nProvider'
import WidgetLabel from '../ui/WidgetLabel'
import { RankBadge } from './RankBadge'
import RankEmblem, { TIERS, overallRank } from './RankEmblem'
import { rankText } from './RankBadge'
import RankUps, { rankUpsOf } from './rankup/RankUps'

/** { ranks: {exercise_id: entry}, reload }. A slow older answer never replaces a newer one. */
export function useSessionRanks(sessionId) {
  const [ranks, setRanks] = useState({})
  const latest = useRef(0)
  const reload = useCallback(async () => {
    const mine = ++latest.current
    try {
      const data = await apiFetch(`/api/ranks/session/${sessionId}`)
      if (mine === latest.current) setRanks(Object.fromEntries(data.exercises.map(e => [e.exercise_id, e])))
    } catch (_) { /* the workout works without ranks */ }
  }, [sessionId])
  useEffect(() => { reload() }, [reload])
  return { ranks, reload }
}

/** What the workout did for one exercise, in a few words; null = nothing to say yet. */
export function gainText(rank, t) {
  if (!rank) return null
  if (rank.lp_gained > 0) return t('workout.lp.gain', { n: rank.lp_gained })
  if (rank.first_rank) return t('workout.lp.first')
  if (rank.new_best) return t('workout.lp.newBest')
  if (rank.percent_of_best != null) return t('workout.lp.percent', { n: rank.percent_of_best })
  return null
}

const improved = rank => rank.lp_gained > 0 || rank.first_rank || rank.new_best

/** Counts up each time the rank rises, so a changed `key` replays the pop. */
export function useRises(rank) {
  const [rises, setRises] = useState(0)
  const last = useRef(null)
  const place = !rank ? null : !rank.ranked ? -1
    : (TIERS.indexOf(rank.tier) * 3 + ['III', 'II', 'I'].indexOf(rank.division)) * 100 + rank.lp
  useEffect(() => {
    if (place == null) return
    if (last.current != null && place > last.current) setRises(n => n + 1)
    last.current = place
  }, [place])
  return rises
}

export function LpLine({ rank, rises }) {
  const { t, term } = useT()
  if (!rank) return <div className="lp-line" aria-hidden="true" />   // holds the space while loading
  const text = gainText(rank, t)
  return (
    <div className="lp-line" role="status">
      {rank.ranked ? (
        <>
          <span key={`rank-${rises}`} className={rises ? 'lp-pop' : undefined} style={{ color: rankText(rank.color), fontWeight: 600 }}>
            {term('ranks.tiers', rank.tier)} {rank.division}
          </span>
          <span className="tnum">{t('workout.lp.now', { n: rank.lp })}</span>
        </>
      ) : <span>{t(`ranks.reason.${rank.reason}`)}</span>}
      {text && (
        <span key={rises} className={`lp-gain tnum${improved(rank) ? ' up' : ''}${rises ? ' lp-pop' : ''}`}>{text}</span>
      )}
      {rank.ranked && (
        <span className="lp-track" aria-hidden="true">
          <span className="lp-fill" style={{ transform: `scaleX(${rank.lp / 100})`, background: rank.color }} />
        </span>
      )}
    </div>
  )
}

/** How long the finish screen (and its sound) is there before a rank-up plays over it. */
const RANK_UP_AFTER_MS = 900

/** Finish screen: LP per exercise, the workout's total and the overall rank;
 * climbed ranks get their animation first. */
export function SessionRankSummary({ sessionId }) {
  const { t, term } = useT()
  const [data, setData] = useState(null)
  const [overall, setOverall] = useState(null)
  const [ups, setUps] = useState([])
  useEffect(() => {
    let live = true
    apiFetch(`/api/ranks/session/${sessionId}`).then(d => { if (live) setData(d) }).catch(() => {})
    apiFetch('/api/ranks').then(d => { if (live) setOverall(overallRank(d)) }).catch(() => {})
    return () => { live = false }
  }, [sessionId])

  useEffect(() => {
    const climbed = rankUpsOf(data?.exercises || [])
    if (!climbed.length) return undefined
    const timer = setTimeout(() => setUps(climbed), RANK_UP_AFTER_MS)
    return () => clearTimeout(timer)
  }, [data])

  const rows = (data?.exercises || []).filter(e => e.trained)
  if (!rows.length) return null
  return (
    <div className="card">
      {ups.length > 0 && <RankUps ups={ups} onClose={() => setUps([])} />}
      <div className="row" style={{ gap: '0.9rem' }}>
        <RankEmblem tier={overall?.tier} division={overall?.division} color={overall?.color} size={52} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <WidgetLabel>{t('ranksPage.overall')}</WidgetLabel>
          <div style={{ color: rankText(overall?.color), fontWeight: 600 }}>
            {overall ? `${term('ranks.tiers', overall.tier)} ${overall.division}` : t('ranks.unranked')}
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="stat-num" style={{ fontSize: '1.8rem' }}>+{data.lp_gained}</div>
          <div className="muted" style={{ fontSize: '0.8125rem' }}>{t('workout.lp.total')}</div>
        </div>
      </div>
      <ul className="lp-rows">
        {rows.map(e => (
          <li key={e.exercise_id}>
            <span style={{ flex: 1, minWidth: 0 }}>
              {e.exercise_name}
              {!e.ranked && <span className="muted lp-why">{t(`ranks.reason.${e.reason}`)}</span>}
            </span>
            <RankBadge rank={e} />
            <span className={`lp-gain tnum${improved(e) ? ' up' : ''}`}>{gainText(e, t)}</span>
          </li>
        ))}
      </ul>
      {data.lp_gained === 0 && <p className="muted" style={{ fontSize: '0.8rem', margin: '0.6rem 0 0' }}>{t('workout.lp.why')}</p>}
    </div>
  )
}
