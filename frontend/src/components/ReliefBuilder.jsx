import { useEffect, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t, exerciseNameFor, exerciseNameClass } from '../lib/i18n.js'
import { exOr } from '../lib/exercises.ts'
import { MUSCLE_NAME } from '../lib/muscles.ts'
import { groupOfTerm, shownMuscles } from '../lib/muscle-filter.js'
import { startBuiltSession, exerciseDetailSheet } from '../sheets.jsx'
import { Thumb } from './Media.jsx'
import Icon from './Icon.jsx'
import { Button } from './ui.jsx'

export const PAIN_LABELS = [
  { level: 1, label: 'Tight' },
  { level: 2, label: 'Mild' },
  { level: 3, label: 'Sore' },
  { level: 4, label: 'Painful' },
  { level: 5, label: 'Acute' },
]

const FEEDBACK_KEY = 'opengym.relief.feedback.v1'

export function readReliefFeedback () {
  try {
    const raw = localStorage.getItem(FEEDBACK_KEY)
    const list = raw ? JSON.parse(raw) : []
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

export function saveReliefFeedback (entry) {
  try {
    const next = [...readReliefFeedback(), { ...entry, ts: Date.now() }].slice(-20)
    localStorage.setItem(FEEDBACK_KEY, JSON.stringify(next))
  } catch { /* ignore storage errors */ }
}

const termName = term => { const g = groupOfTerm(term); return g ? t(g.name) : t(MUSCLE_NAME[term] || term) }

function toSessionCfg (item) {
  if (item.holdSec) return { id: item.id, mode: 'time', sets: item.sets || 1, sec: item.holdSec }
  return { id: item.id, mode: 'reps', sets: item.sets || 1, reps: item.reps || 8 }
}

export function ReliefBuilder ({ terms, painLevel, close }) {
  const S = useStore(s => s.S)
  const [loading, setLoading] = useState(true)
  const [data, setData] = useState(null)
  const [err, setErr] = useState(null)
  const [feedback, setFeedback] = useState(null)

  const muscles = shownMuscles(terms)
  const title = `${terms.map(termName).join(' + ')} · ${t(PAIN_LABELS[painLevel - 1]?.label || 'Tight')}`

  useEffect(() => {
    let alive = true
    const recentWorkouts = (S.workouts || []).slice(-5).map(w => ({
      date: w.d || w.date || '',
      name: w.name || w.n || 'Workout',
    }))
    fetch('/api/coach/relief', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        muscles,
        painLevel,
        recentWorkouts,
        feedback: readReliefFeedback().slice(-5),
      }),
    })
      .then(async r => {
        const json = await r.json().catch(() => ({}))
        if (!alive) return
        if (!r.ok) {
          setErr(json.error || `HTTP ${r.status}`)
        } else {
          setData(json)
        }
        setLoading(false)
      })
      .catch(e => {
        if (!alive) return
        setErr(e?.message || 'Failed to build relief session')
        setLoading(false)
      })
    return () => { alive = false }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const items = data?.exercises || []
  const start = () => {
    if (!items.length) return
    startBuiltSession(items.map(toSessionCfg), `Relief: ${title}`, close, { relief: { muscles, painLevel } })
  }

  const pickFeedback = outcome => {
    setFeedback(outcome)
    saveReliefFeedback({ muscles, painLevel, outcome })
    useUI.getState().toast(t('Saved relief feedback: {0}', outcome))
  }

  return <div className="sb" data-relief-builder>
    <h3 style={{ marginBottom: 2 }}>{t('Relief session')}</h3>
    <div className="muted small" style={{ marginBottom: 12 }}>{title}</div>

    {painLevel >= 5 && <div className="card small" role="alert" style={{ marginBottom: 12, border: '1px solid var(--danger, #e5484d)', color: 'var(--danger, #e5484d)' }}>
      <strong>{t('Stop & check red flags:')}</strong>{' '}
      {data?.redFlag || t('If pain is sharp, radiating, or causes numbness/tingling, stop and see a physiotherapist or doctor.')}
    </div>}

    {loading && <div className="empty" style={{ margin: '18px 0' }}>{t('Building your relief session…')}</div>}
    {!loading && err && <div className="empty" style={{ margin: '18px 0' }}>{err}</div>}
    {!loading && !err && !items.length && <div className="empty" style={{ margin: '18px 0' }}>{data?.note || t('No matching gentle relief moves found.')}</div>}

    {!loading && !err && items.length > 0 && <>
      {data?.note && <div className="small dim" style={{ marginBottom: 10 }}>{data.note}</div>}
      <div className="list sb-list">
        {items.map((item, i) => {
          const ex = exOr(item.id)
          const amount = item.holdSec ? `${item.sets || 1} × ${item.holdSec} s` : `${item.sets || 1} × ${item.reps || 8}`
          return <div key={item.id + ':' + i} className="item sb-item tap-host">
            <Thumb ex={ex} />
            <button type="button" className="grow item-open tap-main" onClick={() => ex && exerciseDetailSheet(ex)}>
              <span className={'tt ' + (ex ? exerciseNameClass(ex) : '')}>{ex ? exerciseNameFor(ex) : item.name}</span>
              <span className="ss">{amount}{item.cue ? ' · ' + item.cue : ''}</span>
            </button>
          </div>
        })}
      </div>
      <div className="sb-actions" style={{ marginTop: 14 }}>
        <Button variant="primary" icon="play" onClick={start}>{t('Start relief session')}</Button>
      </div>
    </>}
  </div>
}

export const reliefBuilderSheet = (terms, painLevel) =>
  useUI.getState().openSheet(close => <ReliefBuilder terms={terms} painLevel={painLevel} close={close} />)
