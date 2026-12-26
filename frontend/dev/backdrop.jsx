import React from 'react'
import ReactDOM from 'react-dom/client'
import '../src/index.css'
import SceneLayers from '../src/components/backdrop/SceneLayers'

// One scene on its own, to judge the drawing: ?area=health|training|diet&scene=day|dusk|night&wide=1
const q = new URLSearchParams(location.search)
ReactDOM.createRoot(document.getElementById('root')).render(
  <div className="area-backdrop" style={{ zIndex: 0 }}>
    <SceneLayers area={q.get('area') || 'health'} phase={q.get('scene') || 'dusk'} wide={q.get('wide') === '1'} />
  </div>,
)
