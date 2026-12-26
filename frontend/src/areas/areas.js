/**
 * The app's three areas: Health, Training, Diet. Pure rules, no React:
 * which page belongs to which area, which areas are on, and which one opens.
 *
 * `settings.enabled_areas` (null = all three) lives on the account; the area
 * last used is remembered per device. Server twin of the list check:
 * services/user_settings.valid_areas.
 */

/** Left to right, as in the switcher. Health comes first: it ties the others together. */
export const AREA_KEYS = ['health', 'training', 'diet']

/** Each area's four tabs (first one = its home) and extra pages reached from
 *  them (listed in the computer's sidebar, not in the phone's bar). */
export const AREAS = {
  health: {
    tabs: [
      { to: '/health', label: 'areas.tabs.today', icon: 'today' },
      { to: '/calendar', label: 'areas.tabs.calendar', icon: 'calendar' },
      { to: '/insights', label: 'nav.insights', icon: 'insights' },
      { to: '/report', label: 'nav.report', icon: 'report' },
    ],
    more: [],
  },
  training: {
    tabs: [
      { to: '/workout', label: 'nav.workout', icon: 'workout' },
      { to: '/routines', label: 'nav.routines', icon: 'routines' },
      { to: '/history', label: 'nav.history', icon: 'history' },
      { to: '/ranks', label: 'nav.ranks', icon: 'ranks' },
    ],
    more: [
      { to: '/generator', label: 'nav.generator', icon: 'generator' },
      { to: '/exercises', label: 'nav.exercises', icon: 'exercises' },
    ],
  },
  diet: {
    tabs: [
      { to: '/diet', label: 'areas.tabs.today', icon: 'today' },
      { to: '/diet/plan', label: 'areas.tabs.plan', icon: 'plan' },
      { to: '/diet/nutrients', label: 'areas.tabs.nutrients', icon: 'nutrients' },
      { to: '/diet/goal', label: 'areas.tabs.goal', icon: 'goal' },
    ],
    more: [],
  },
}

export const homeOf = area => AREAS[area].tabs[0].to

/** A non-empty list of distinct known areas. */
export const validAreas = v => Array.isArray(v) && v.length > 0
  && new Set(v).size === v.length && v.every(k => AREA_KEYS.includes(k))

/** The areas that are on, in switcher order (anything unreadable ⇒ all three). */
export function enabledAreas(settings) {
  const v = settings?.enabled_areas
  return validAreas(v) ? AREA_KEYS.filter(k => v.includes(k)) : [...AREA_KEYS]
}

/** Switch one area on or off. The last one on can't be switched off. */
export function toggleArea(on, key) {
  const next = AREA_KEYS.filter(k => (k === key ? !on.includes(k) : on.includes(k)))
  return next.length ? next : on
}

/** The area a page belongs to, or null for shared pages (Settings, Admin, sign-in). */
export function areaForPath(pathname) {
  if (pathname.startsWith('/exercise/')) return 'training'
  const under = to => pathname === to || pathname.startsWith(`${to}/`)
  return AREA_KEYS.find(k => [...AREAS[k].tabs, ...AREAS[k].more].some(p => under(p.to))) ?? null
}

/** Where the app opens: always Health; with Health off, the area last used. */
export function openingArea(on, last) {
  if (on.includes('health')) return 'health'
  return on.includes(last) ? last : on[0]
}

/** The scene shows at full strength on an area's first page only; everywhere
 *  else (long lists, forms) and during a workout it steps back. */
export const isSceneDimmed = (pathname, workoutActive = false) =>
  workoutActive || !AREA_KEYS.some(k => homeOf(k) === pathname)

const LAST_KEY = 'last_area'
export function readLastArea() {
  try {
    const v = localStorage.getItem(LAST_KEY)
    return AREA_KEYS.includes(v) ? v : null
  } catch { return null }
}
export function saveLastArea(area) {
  try { localStorage.setItem(LAST_KEY, area) } catch { /* private mode: not critical */ }
}
