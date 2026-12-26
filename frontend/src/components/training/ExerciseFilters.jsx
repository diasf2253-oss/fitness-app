/**
 * Search box + muscle / equipment / type filters for the exercise library,
 * used by the library page and the picker. The library holds ~700 exercises,
 * so the list is shown a page at a time.
 */
import React, { useMemo, useState } from 'react'
import { CATEGORIES, EQUIPMENT, MUSCLES, filterExercises } from '../../lib/exerciseFilter'
import { useT } from '../../i18n/I18nProvider'

const PAGE = 60
const NO_FILTERS = { search: '', muscle: '', equipment: '', category: '' }

export function useExerciseFilter(exercises) {
  const [filters, setFilters] = useState(NO_FILTERS)
  const [limit, setLimit] = useState(PAGE)
  const matches = useMemo(() => filterExercises(exercises, filters), [exercises, filters])
  return {
    ...filters,
    set: (key, value) => { setFilters(f => ({ ...f, [key]: value })); setLimit(PAGE) },
    matches,
    visible: matches.slice(0, limit),
    showMore: () => setLimit(n => n + PAGE),
  }
}

export default function ExerciseFilters({ filter, autoFocus = false }) {
  const { t, term } = useT()
  const select = (key, label, group, options) => (
    <select aria-label={label} value={filter[key]} onChange={e => filter.set(key, e.target.value)}>
      <option value="">{label}</option>
      {options.map(o => <option key={o} value={o}>{term(group, o)}</option>)}
    </select>
  )
  return (
    <>
      <input
        placeholder={t('picker.search')}
        aria-label={t('picker.search')}
        value={filter.search}
        onChange={e => filter.set('search', e.target.value)}
        autoFocus={autoFocus}
      />
      <div className="ex-filters">
        {select('muscle', t('picker.allMuscles'), 'muscles', MUSCLES)}
        {select('equipment', t('picker.allEquipment'), 'equipment', EQUIPMENT)}
        {select('category', t('picker.allCategories'), 'exerciseCategories', CATEGORIES)}
      </div>
    </>
  )
}

export function ShowMore({ filter }) {
  const { t } = useT()
  const left = filter.matches.length - filter.visible.length
  if (left <= 0) return null
  return (
    <button type="button" className="secondary" onClick={filter.showMore}>
      {t('picker.showMore', { count: left })}
    </button>
  )
}
