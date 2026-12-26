/**
 * The hand-picked core of the shared exercise library. The workout generator
 * picks only from these plus the user's own exercises: it chooses
 * alphabetically, so the full ~700-exercise library would give odd programs.
 *
 * Twin of CORE_MEDIA in backend/app/services/training/exercise_library.py
 * (a backend test checks the two lists match).
 */
export const CORE_EXERCISES = new Set([
  'Barbell Bench Press',
  'Incline Barbell Press',
  'Dumbbell Bench Press',
  'Incline Dumbbell Press',
  'Cable Fly',
  'Dumbbell Fly',
  'Barbell Row',
  'Pull-Up',
  'Lat Pulldown',
  'Seated Cable Row',
  'Dumbbell Row',
  'Deadlift',
  'T-Bar Row',
  'Overhead Press (Barbell)',
  'Dumbbell Shoulder Press',
  'Lateral Raise',
  'Cable Lateral Raise',
  'Face Pull',
  'Rear Delt Fly',
  'Barbell Curl',
  'Dumbbell Curl',
  'Hammer Curl',
  'Cable Curl',
  'Incline Dumbbell Curl',
  'Tricep Pushdown',
  'Overhead Tricep Extension',
  'Close-Grip Bench Press',
  'Skull Crusher',
  'Barbell Squat',
  'Leg Press',
  'Bulgarian Split Squat',
  'Leg Extension',
  'Hack Squat',
  'Romanian Deadlift',
  'Leg Curl (Lying)',
  'Hip Thrust',
  'Cable Pull-Through',
  'Standing Calf Raise',
  'Seated Calf Raise',
  'Plank',
  'Cable Crunch',
  'Hanging Leg Raise',
])
