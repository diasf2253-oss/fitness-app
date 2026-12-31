/**
 * Small helpers for motion that CSS alone can't do. All of them do nothing
 * when the device asks for reduced motion.
 */
import { useLayoutEffect, useRef } from 'react'

const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)'   // --ease in index.css

export function reducedMotion() {
  return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

/** Resolves after a CSS exit animation of `ms` had time to play. */
export function exitTime(ms) {
  return reducedMotion() ? Promise.resolve() : new Promise(resolve => setTimeout(resolve, ms))
}

/**
 * Glide list items to their new places after a reorder.
 *
 * Give each item `ref={itemRef(id)}` and call `beforeMove(id)` right before
 * changing the order. The moved item is held still under the finger by
 * scrolling the page along with it; the others slide past.
 */
export function useGlide(order) {
  const nodes = useRef(new Map())
  const pending = useRef(null)
  const key = order.join()

  useLayoutEffect(() => {
    const move = pending.current
    pending.current = null
    if (!move) return
    const top = id => nodes.current.get(id)?.getBoundingClientRect().top
    const moved = top(move.id)
    if (moved != null && move.tops.has(move.id)) window.scrollBy({ top: moved - move.tops.get(move.id), behavior: 'instant' })
    if (reducedMotion()) return
    for (const [id, node] of nodes.current) {
      const dy = move.tops.has(id) ? move.tops.get(id) - top(id) : 0
      if (Math.abs(dy) > 1) {
        node.animate?.([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 340, easing: EASE })
      }
    }
  }, [key])

  return {
    itemRef: id => node => { if (node) nodes.current.set(id, node); else nodes.current.delete(id) },
    beforeMove: id => {
      pending.current = {
        id,
        tops: new Map([...nodes.current].map(([k, node]) => [k, node.getBoundingClientRect().top])),
      }
    },
  }
}
