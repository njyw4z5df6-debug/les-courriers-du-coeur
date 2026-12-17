import { ReadAloud } from './ReadAloud'
import { useEffect, useState } from 'react'
import { getDailyPositivePhrase } from '../lib/dailyPositivePhrase'
import './DailyPositivePhrase.css'

export function DailyPositivePhrase() {
  const [phrase, setPhrase] = useState(getDailyPositivePhrase)

  useEffect(() => {
    let timer: number
    const refresh = () => {
      window.clearTimeout(timer)
      const now = new Date()
      setPhrase(getDailyPositivePhrase(now))
      // Recheck at the wall-clock minute, including 08:00, even across a DST weekend.
      timer = window.setTimeout(refresh, 60_000 - (now.getTime() % 60_000))
    }
    refresh()
    // A background mobile tab can pause timers. Refresh when it becomes visible.
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('pageshow', refresh)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('pageshow', refresh)
    }
  }, [])

  return (
    <section className="daily-positive-phrase" aria-labelledby="daily-positive-phrase-title">
      <h2 className="daily-positive-phrase-title" id="daily-positive-phrase-title">La parole du jour</h2>
      <p className="daily-positive-phrase-copy">{phrase}</p>
      <ReadAloud text={phrase} subject="la parole du jour" />
    </section>
  )
}
