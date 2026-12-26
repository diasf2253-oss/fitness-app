/**
 * Searching the exercise library — shared by the library page and the picker.
 */
import { CORE_EXERCISES } from '../local/api/coreExercises'

export const MUSCLES = [
  'chest', 'back', 'shoulders', 'biceps', 'triceps', 'quads', 'hamstrings',
  'glutes', 'calves', 'core', 'adductors', 'forearms',
]
export const EQUIPMENT = [
  'barbell', 'dumbbell', 'cable', 'machine', 'smith', 'kettlebell', 'band', 'bodyweight', 'other',
]
export const CATEGORIES = ['strength', 'olympic', 'stretching', 'cardio', 'plyometrics']

// "Pull-Up", "pull up" and "Pull Ups" should all find each other
const words = text => (text || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)

const isFamiliar = ex => ex.is_custom || CORE_EXERCISES.has(ex.name)

/**
 * Exercises matching every filter. Each search word must start a word of the
 * name, in any order ("press bench" finds "Barbell Bench Press"). The user's
 * own and the common core exercises come first, then the rest, both A–Z.
 */
export function filterExercises(exercises, { search = '', muscle = '', equipment = '', category = '' } = {}) {
  const wanted = words(search)
  return exercises
    .filter(ex => {
      if (muscle && ex.primary_muscle !== muscle) return false
      if (equipment && (ex.equipment || '').toLowerCase() !== equipment) return false
      if (category && ex.category !== category) return false
      const name = words(ex.name)
      return wanted.every(w => name.some(n => n.startsWith(w)))
    })
    .sort((a, b) => isFamiliar(b) - isFamiliar(a) || a.name.localeCompare(b.name))
}
