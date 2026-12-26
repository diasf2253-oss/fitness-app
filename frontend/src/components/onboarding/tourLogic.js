/**
 * Rules for the "how the app works" tour (Part B of the new-account intro).
 *
 * Pure functions only, so they can be tested without a browser. The component
 * that draws the spotlight lives in Tour.jsx.
 */

/** The stops, in order: switching area, this area's pages, Settings. `target`
 * matches a `data-tour="…"` attribute in the navigation (phone bar or computer
 * sidebar). With a single area on there is nothing to switch, so that stop goes.
 * `title`/`text` are message keys (tour.steps.<target>.title/.text). */
export const tourSteps = canSwitch => ['switch', 'tabs', 'settings']
  .filter(target => canSwitch || target !== 'switch')
  .map(target => ({ target, title: `tour.steps.${target}.title`, text: `tour.steps.${target}.text` }))

/**
 * Show the tour only when the account was explicitly marked "not yet" —
 * the intro sets `tour_seen: false`. `null`/missing means the account
 * predates the tour and counts as seen, so existing users are never ambushed.
 */
export const shouldShowTour = settings => settings?.tour_seen === false

/** The settings change that ends the tour (Done or Skip). */
export const TOUR_DONE_PAYLOAD = { tour_seen: true }

const GAP = 12       // space between the highlighted element and the card
const MARGIN = 12    // minimum space between the card and the screen edge

/**
 * Where to put the tip card for a highlighted element.
 *
 * `rect` is the element's box ({top, left, width, height}) or null when it
 * can't be found — then the card is simply centred. The card goes above the
 * element when it sits in the lower half of the screen (the phone's bottom
 * bar), otherwise below; on a computer's sidebar, beside it when there's room.
 * The card is always kept fully on screen.
 */
export function cardPosition(rect, viewport, card) {
  const { width: vw, height: vh } = viewport
  const { width: cw, height: ch } = card
  const clampX = x => Math.min(Math.max(x, MARGIN), Math.max(MARGIN, vw - cw - MARGIN))
  const clampY = y => Math.min(Math.max(y, MARGIN), Math.max(MARGIN, vh - ch - MARGIN))

  if (!rect) return { top: clampY((vh - ch) / 2), left: clampX((vw - cw) / 2) }

  const right = rect.left + rect.width
  // Sidebar link (narrow column on the left, lots of room to its right).
  if (right + GAP + cw + MARGIN <= vw && rect.left < vw / 3 && rect.height < vh / 3 && vw >= 1024) {
    return { top: clampY(rect.top + rect.height / 2 - ch / 2), left: right + GAP }
  }
  const centreX = rect.left + rect.width / 2 - cw / 2
  if (rect.top + rect.height / 2 > vh / 2) {
    return { top: clampY(rect.top - GAP - ch), left: clampX(centreX) }
  }
  return { top: clampY(rect.top + rect.height + GAP), left: clampX(centreX) }
}

/** Pick the visible element among several with the same `data-tour` value
 * (the bottom bar and the sidebar both carry one; only one is showing). */
export function visibleRect(elements) {
  for (const el of elements) {
    const r = el.getBoundingClientRect()
    if (r.width > 0 && r.height > 0) return { top: r.top, left: r.left, width: r.width, height: r.height }
  }
  return null
}
