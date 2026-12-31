/**
 * Placeholders in the shape of the cards that are about to appear. They use
 * the real cards' own classes and heights, so nothing jumps when the data
 * arrives. They only appear after 200 ms (loading.css).
 *
 *   <Skeleton kind="health" />   health · diet · training · list · cards
 *   <PageSkeleton path={pathname} />   a whole page whose code is still loading
 */
import React from 'react'
import { useT } from '../../i18n/I18nProvider'
import './loading.css'

const Bone = ({ w, h = 12, style }) => <span className="bone" style={{ width: w, height: h, ...style }} />
const BARS = [52, 70, 44, 88, 63, 75, 40, 95, 58, 66, 82, 49, 72, 60, 90, 46, 78, 55, 68, 84]

/** Same rows as GoalBarCard / WeightCard: head, figure, change, chart, legend. */
function ChartCard({ bars }) {
  return (
    <div className="card">
      <div className="weight-card-head" style={{ height: 32 }}>
        <Bone w={64} />
        <span className="card-head-actions"><Bone w={56} h={28} style={{ borderRadius: 99 }} /><Bone w={52} h={28} style={{ borderRadius: 99 }} /></span>
      </div>
      <div style={{ height: 40.5, display: 'flex', alignItems: 'center' }}><Bone w={130} h={32} /></div>
      <div style={{ marginTop: '0.35rem', height: 22.5, display: 'flex', alignItems: 'center' }}><Bone w={170} h={10} /></div>
      {bars ? (
        <>
          <div className="skel-bars" style={{ aspectRatio: '340 / 150', marginTop: '0.7rem', padding: '7% 7% 6% 0' }}>
            {BARS.map((h, i) => <span key={i} className="bone" style={{ height: `${h}%` }} />)}
          </div>
          <div style={{ marginTop: '0.35rem', height: 17, display: 'flex', alignItems: 'center' }}><Bone w={150} h={9} /></div>
        </>
      ) : <Bone w="100%" h={148} style={{ margin: '0.4rem 0 22px', borderRadius: 14 }} />}
    </div>
  )
}

function DietCard() {
  return (
    <div className="card">
      <div className="row" style={{ gap: '1.75rem', marginBottom: '1rem' }}>
        {[118, 92].map(w => <div key={w} style={{ height: 81.6, paddingTop: 11 }}><Bone w={w} h={40} /><Bone w={70} h={10} style={{ marginTop: 14 }} /></div>)}
      </div>
      {[70, 58, 44].map(w => (
        <div key={w} style={{ marginBottom: '0.7rem' }}>
          <div className="row" style={{ justifyContent: 'space-between', height: 22.5, marginBottom: 4 }}><Bone w={w} h={10} /><Bone w={76} h={10} /></div>
          <Bone w="100%" h={6} />
        </div>
      ))}
      <div style={{ height: 19.2, display: 'flex', alignItems: 'center' }}><Bone w={120} h={9} /></div>
    </div>
  )
}

function Rows({ n = 5 }) {
  return (
    <div className="list-group">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="list-row row" style={{ height: 52, padding: '0 1rem', justifyContent: 'space-between' }}>
          <Bone w={`${[46, 34, 52, 40, 30][i % 5]}%`} /><Bone w={62} h={10} />
        </div>
      ))}
    </div>
  )
}

const KINDS = {
  health: () => <><ChartCard bars /><ChartCard /><ChartCard bars /></>,
  diet: () => <><DietCard /><Rows n={4} /></>,
  training: () => (
    <>
      <div className="card row" style={{ height: 70, padding: '0 1rem', gap: '0.8rem' }}>
        <Bone w={46} h={46} style={{ borderRadius: 14 }} /><div><Bone w={64} h={9} /><Bone w={92} h={14} style={{ marginTop: 9 }} /></div>
      </div>
      <Bone w="100%" h={44} style={{ borderRadius: 99, marginBottom: '1rem' }} />
      <Rows />
    </>
  ),
  list: () => <Rows n={7} />,
  cards: () => <><ChartCard /><ChartCard /></>,
}

export default function Skeleton({ kind = 'list' }) {
  const { t } = useT()
  const Kind = KINDS[kind]
  return <div className="skel" role="status" aria-label={t('states.loading')}><div aria-hidden="true"><Kind /></div></div>
}

const BY_PATH = [
  [/^\/health/, 'health'], [/^\/diet(\/overview)?$/, 'diet'], [/^\/workout/, 'training'],
  [/^\/(routines|history|exercises|settings)/, 'list'],
]

export function PageSkeleton({ path = '' }) {
  return (
    <div className="page">
      <div className="skel" aria-hidden="true"><Bone w={190} h={26} style={{ margin: '8px 0 26px' }} /></div>
      <Skeleton kind={BY_PATH.find(([re]) => re.test(path))?.[1] ?? 'cards'} />
    </div>
  )
}
