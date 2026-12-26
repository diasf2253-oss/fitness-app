import React, { memo, useMemo } from 'react'
import { alps } from './alps'
import { greenhouse } from './greenhouse'
import { ocean } from './ocean'
import { LANDSCAPE_W, PORTRAIT_W, dataUri } from './sceneKit'

const DRAW = { health: ocean, training: alps, diet: greenhouse }

// Drawing takes a few milliseconds; the finished layers are kept.
const drawn = new Map()
export function layersFor(area, phase, wide) {
  const key = `${area}-${phase}-${wide}`
  if (!drawn.has(key)) {
    const withUris = nodes => nodes.map(n => (n.svg ? { box: n.box, src: dataUri(n.svg) } : { ...n, kids: withUris(n.kids) }))
    drawn.set(key, withUris(DRAW[area](phase, wide ? LANDSCAPE_W : PORTRAIT_W)))
  }
  return drawn.get(key)
}

const px = n => `calc(var(--s) * ${n})`

function Layer({ node }) {
  if (node.src) {
    const [x, y, w, h] = node.box
    return <img src={node.src} alt="" draggable="false" style={{ left: px(x), top: px(y), width: px(w), height: px(h) }} />
  }
  return (
    <div className={node.cls} style={{ left: px(node.at[0]), top: px(node.at[1]), ...node.style }}>
      {node.kids.map((kid, i) => <Layer key={i} node={kid} />)}
    </div>
  )
}

/** One area's drawing, filling the screen: centred, anchored to the bottom. */
export default memo(function SceneLayers({ area, phase, wide }) {
  const nodes = useMemo(() => layersFor(area, phase, wide), [area, phase, wide])
  return (
    <div className={`scene-art${wide ? ' is-wide' : ''}`}>
      {nodes.map((n, i) => <Layer key={i} node={n} />)}
    </div>
  )
})
