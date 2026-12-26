import { describe, expect, it } from 'vitest'
import { filterExercises } from './exerciseFilter'

const ex = (name, extra = {}) => ({ name, primary_muscle: 'chest', equipment: 'barbell', category: 'strength', ...extra })
const LIBRARY = [
  ex('Balance Dome Squat', { primary_muscle: 'quads', equipment: 'bodyweight' }),
  ex('Barbell Bench Press'),
  ex('Pull-Up', { primary_muscle: 'back', equipment: 'bodyweight' }),
  ex('Archer Pull Ups', { primary_muscle: 'back', equipment: 'bodyweight' }),
  ex('Barbell Squat', { primary_muscle: 'quads' }),
  ex('My Squat', { primary_muscle: 'quads', is_custom: true, category: null }),
  ex('Cat Stretch', { category: 'stretching', equipment: 'bodyweight' }),
]
const names = filters => filterExercises(LIBRARY, filters).map(e => e.name)

describe('filterExercises', () => {
  it('matches words in any order, from the start of each word', () => {
    expect(names({ search: 'press bench' })).toEqual(['Barbell Bench Press'])
    expect(names({ search: 'ress' })).toEqual([])
  })
  it('ignores hyphens, case and spacing', () => {
    expect(names({ search: ' pull up ' })).toEqual(['Pull-Up', 'Archer Pull Ups'])
    expect(names({ search: 'PULL-UP' })).toEqual(['Pull-Up', 'Archer Pull Ups'])
  })
  it('puts core and custom exercises before the rest', () => {
    expect(names({ search: 'squat' })).toEqual(['Barbell Squat', 'My Squat', 'Balance Dome Squat'])
  })
  it('combines the muscle, equipment and type filters', () => {
    expect(names({ muscle: 'quads', equipment: 'bodyweight' })).toEqual(['Balance Dome Squat'])
    expect(names({ category: 'stretching' })).toEqual(['Cat Stretch'])
  })
  it('returns everything with no filters', () => {
    expect(names({})).toHaveLength(LIBRARY.length)
  })
})
