import { useEffect, useState } from 'react'
import { Analytics } from '@vercel/analytics/react'
import { canMeasure, filterAnalytics } from '../lib/consentedAnalytics'

export function ConsentedAnalytics({ path }: { path: string }) {
  const [allowed, setAllowed] = useState(() => canMeasure(path))
  useEffect(() => {
    const sync = () => setAllowed(canMeasure(path))
    sync()
    window.addEventListener('cdc-audience-changed', sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener('cdc-audience-changed', sync)
      window.removeEventListener('storage', sync)
    }
  }, [path])
  return allowed ? <Analytics beforeSend={filterAnalytics} /> : null
}
