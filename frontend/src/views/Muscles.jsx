import { useNavigate, useLocation, useSearchParams } from 'react-router-dom'
import { MUSCLES } from '../lib/muscles.ts'
import { t } from '../lib/i18n.js'
import MuscleExplorer from '../components/MuscleExplorer.jsx'
import { exerciseDetailSheet, addToRoutineSheet } from '../sheets.jsx'
import Icon from '../components/Icon.jsx'
import { sessionBuilderSheet } from '../components/SessionBuilder.jsx'

// `?m=<muscle>` opens on that muscle (Stats' untrained muscles, #553), and back goes where it came from.
export default function Muscles() {
  const nav = useNavigate()
  const loc = useLocation()
  const [params] = useSearchParams()
  const m = params.get('m')
  const initial = m && MUSCLES.includes(m) ? m : null
  const initialMode = params.get('mode') === 'relief' ? 'relief' : 'train'
  const back = loc.state?.from === '/stats' ? '/stats' : loc.state?.from === '/' ? '/' : '/library'
  return <div className="narrow">
    <div className="hdr" style={{ alignItems: 'center', gap: 12, marginBottom: 14 }}>
      <button className="iconbtn" data-back={back} onClick={() => nav(back)} aria-label={back === '/stats' ? t('Stats') : back === '/' ? t('Home') : t('Exercises')} style={{ flexShrink: 0 }}><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, minWidth: 0 }}>
        <h1 style={{ margin: 0, lineHeight: 1.15 }}>{initialMode === 'relief' ? t('Pain Relief') : t('Explore muscles')}</h1>
        <div className="sub" style={{ marginTop: 2 }}>{initialMode === 'relief' ? t('Select the area and rate your pain.') : t('Choose a muscle to see exercises that train it, or build a session from it.')}</div>
      </div>
    </div>

    <MuscleExplorer key={`${initial || ''}:${initialMode}`} initial={initial} initialMode={initialMode} onDetail={exerciseDetailSheet} onPlan={addToRoutineSheet} onBuild={sessionBuilderSheet} />
  </div>
}
