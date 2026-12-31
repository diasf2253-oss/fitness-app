/* Runs inside the page. Defines window.__audit(): what can be measured on the
   screen showing now. Every list is a set of examples for a person to check. */
window.__audit = async () => {
  // End every fade now: on a busy laptop colours are otherwise read halfway.
  const still = document.createElement('style')
  still.textContent = '*, *::before, *::after { transition: none !important }'
  document.head.append(still)
  await new Promise(done => setTimeout(done, 50))
  const TAP = 44           // the app's own rule (--tap-min)
  const shown = e => {
    if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false
    const r = e.getBoundingClientRect()
    return r.width > 0 && r.height > 0
  }
  const text = e => String(e.innerText ?? e.textContent ?? '').trim()
  const name = e => String(e.getAttribute('aria-label') || text(e) || e.getAttribute('placeholder') || e.getAttribute('class') || e.tagName).replace(/\s+/g, ' ').slice(0, 40)
  const ownText = e => [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim())
  const all = [...document.body.querySelectorAll('*')].filter(e => shown(e) && !e.closest('.staging-badge'))
  const html = all.filter(e => e instanceof HTMLElement)
  const uniq = list => { const n = {}; list.forEach(k => { n[k] = (n[k] || 0) + 1 }); return Object.entries(n).map(([k, c]) => (c > 1 ? `${k} (×${c})` : k)) }

  const controls = html.filter(e => e.matches('button, a[href], input:not([type=hidden]), select, textarea, [role=button]') && !e.disabled)

  /* Tap size: what actually reacts to a finger, so invisible padding and
     wrapping labels count. Links inside a sentence are exempt (WCAG 2.5.8). */
  const small = []
  for (const e of controls) {
    let r = e.getBoundingClientRect()
    if (r.width >= TAP && r.height >= TAP) continue
    if (e.matches('a') && getComputedStyle(e).display === 'inline' && e.parentElement && text(e.parentElement).length > text(e).length + 2) continue
    e.scrollIntoView({ block: 'center', behavior: 'instant' })
    r = e.getBoundingClientRect()
    const cx = r.x + r.width / 2, cy = r.y + r.height / 2
    const target = e.closest('label') || e
    const hits = (x, y) => { const h = document.elementFromPoint(x, y); return !!h && (target.contains(h) || h.control === e) }
    if (!hits(cx, cy)) continue   // covered, or not really tappable here
    const reach = (dx, dy) => { let n = 0; while (n < TAP / 2 && hits(cx + dx * (n + 1), cy + dy * (n + 1))) n++; return n }
    const w = Math.max(Math.round(r.width), reach(-1, 0) + reach(1, 0)), h = Math.max(Math.round(r.height), reach(0, -1) + reach(0, 1))
    if (w < TAP - 1 || h < TAP - 1) small.push(`${name(e)} ${w}x${h}`)
  }
  scrollTo(0, 0)

  const unlabelled = controls.filter(e => {
    if (e.labels?.length || e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.title) return false
    return e.matches('input, select, textarea') || !text(e)
  }).map(name)

  /* Sideways overflow, and text cut off without an ellipsis. */
  // The screen's own width: on a phone, innerWidth quietly grows to fit whatever sticks out.
  const screenWidth = document.documentElement.clientWidth
  const inScroller = e => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX)) return true; return false }
  const wide = html.filter(e => (ownText(e) || controls.includes(e) || e.id === 'root') && e.getBoundingClientRect().right > screenWidth + 1 && !inScroller(e)).map(name)
  const cut = html.filter(e => {
    const s = getComputedStyle(e)
    return ownText(e) && e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0 && /hidden|clip/.test(s.overflowX) && s.textOverflow !== 'ellipsis' && !/sr-only|visually/.test(e.className)
  }).map(name)

  const tiny = all.filter(e => ownText(e) && !e.closest('svg') && parseFloat(getComputedStyle(e).fontSize) < 11)
    .map(e => `${name(e)} ${getComputedStyle(e).fontSize}`)

  /* Contrast, only where the background is a plain colour. Text over a
     picture or gradient can't be judged by numbers: that's for the eye. */
  const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })
  const cache = {}
  const rgba = c => (cache[c] ??= (() => { pen.clearRect(0, 0, 1, 1); pen.fillStyle = '#000'; pen.fillStyle = c; pen.fillRect(0, 0, 1, 1); const d = pen.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255] })())
  const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1)
  const light = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  const faint = []
  for (const e of html) {
    if (!ownText(e) || e.closest(':disabled, [aria-disabled=true], [aria-hidden=true]')) continue
    const layers = []
    let plain = false
    for (let p = e; p; p = p.parentElement) {
      const s = getComputedStyle(p)
      if (s.backgroundImage !== 'none' || s.opacity !== '1') break
      const c = rgba(s.backgroundColor)
      if (c[3] > 0) layers.push(c)
      if (c[3] === 1) { plain = p !== document.body && p !== document.documentElement; break }
    }
    if (!plain) continue
    const back = layers.reverse().reduce((b, c) => over(c, b))
    const s = getComputedStyle(e)
    const a = light(over(rgba(s.color), back)), b = light(back)
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
    const size = parseFloat(s.fontSize)
    if (ratio < (size >= 24 || (size >= 18.66 && s.fontWeight >= 700) ? 3 : 4.5)) faint.push(`${name(e)} ${ratio.toFixed(1)}:1`)
  }

  return {
    path: location.pathname + location.search, title: text(document.querySelector('h1') || document.body).slice(0, 60),
    headings: document.querySelectorAll('h1').length, height: document.documentElement.scrollHeight,
    small: uniq(small), unlabelled: uniq(unlabelled), wide: uniq(wide).slice(0, 8), cut: uniq(cut).slice(0, 8), tiny: uniq(tiny), faint: uniq(faint),
  }
}
