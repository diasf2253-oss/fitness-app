/**
 * The opening screen: the three rings draw themselves, then turn until the app
 * is ready. Always the same, however long it takes; after SLOW a line says it
 * is still loading (that line and the drawing are plain CSS in index.html).
 *
 * It is written straight into index.html, not in React, so it is on screen
 * before any of the app's code has arrived. This file only decides when it
 * goes: every part of the app that isn't ready yet *holds* it (useSplash), and
 * when nobody does and the rings are drawn, it leaves. A sign-in later on
 * brings the same screen back.
 *
 * Without the element (tests, dev pages) everything here does nothing.
 */
import { useEffect } from 'react'
import { t } from '../../i18n'

const DRAWN_MS = 900    // the rings are complete and linked (index.html)
const LEAVE_MS = 360    // .splash.is-leaving
const SETTLE_MS = 40    // one part lets go, the next takes hold: not a gap

let el = typeof document === 'undefined' ? null : document.getElementById('splash')
const markup = el?.outerHTML
let holds = 0
let timer = null

/** How long the drawing has been running (0 under reduced motion → no wait). */
function drawingLeft() {
  const spin = el.querySelector('.splash-mark')?.getAnimations?.()[0]
  return spin ? Math.max(0, DRAWN_MS - Number(spin.currentTime || 0)) : 0
}

function show() {
  if (!markup || (el && !el.classList.contains('is-leaving'))) return
  el?.remove()
  const box = document.createElement('div')
  box.innerHTML = markup
  el = box.firstElementChild
  el.querySelector('.splash-note').textContent = t('splash.slow')
  document.body.append(el)
}

function leave() {
  if (holds > 0 || !el) return
  const wait = drawingLeft()
  if (wait > 0) { timer = setTimeout(leave, wait); return }
  const going = el
  going.classList.add('is-leaving')
  setTimeout(() => { going.remove(); if (el === going) el = null }, LEAVE_MS)
}

/** Let the screen go if nobody needs it. */
export function settleSplash() {
  clearTimeout(timer)
  timer = setTimeout(leave, SETTLE_MS)
}

/** Keep (or bring back) the opening screen. Returns the function that lets go. */
export function holdSplash() {
  holds++
  clearTimeout(timer)
  show()
  let held = true
  return () => {
    if (!held) return
    held = false
    holds--
    settleSplash()
  }
}

/** Steps under the rings: labels in order, `now` = how many are finished. */
export function splashSteps(labels, now) {
  const list = el?.querySelector('.splash-steps')
  if (!list) return
  if (list.children.length !== labels.length) {
    list.replaceChildren(...labels.map(() => {
      const li = document.createElement('li')
      li.innerHTML = '<span class="splash-dot"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 8.4l2.7 2.6L12 5.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></span><span></span>'
      return li
    }))
  }
  labels.forEach((label, i) => {
    const li = list.children[i]
    li.className = i < now ? 'done' : i === now ? 'now' : ''
    li.lastElementChild.textContent = label
  })
}

/** Rendered while a part of the app isn't ready: keeps the opening screen up. */
export function SplashHold() {
  useEffect(holdSplash, [])
  return null
}
