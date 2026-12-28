import { useEffect, useState } from 'react'
import { cafeMember } from '../lib/cafe'
import type { CafeBlocked, CafeStatus } from '../lib/cafe'
import { subscribeMemberToPush } from '../lib/pushNotifications'

export function CafeSettings() {
  const [preferences, setPreferences] = useState<CafeStatus>()
  const [blocks, setBlocks] = useState<CafeBlocked[]>([])
  const [feedback, setFeedback] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    const refresh = () => { void Promise.all([cafeMember<CafeStatus>('status'), cafeMember<CafeBlocked[]>('blocked')])
      .then(([status, blocked]) => {
        if (!active) return
        setPreferences(status)
        setBlocks(blocked)
      }).catch(() => { if (active) setFeedback('Préférences du Café indisponibles pour le moment.') }) }
    refresh()
    window.addEventListener('cdc-notification-preferences-changed', refresh)
    return () => { active = false; window.removeEventListener('cdc-notification-preferences-changed', refresh) }
  }, [])

  async function change(key: 'internal' | 'push', enabled: boolean) {
    if (!preferences || busy) return
    setBusy(true)
    try {
      if (key === 'push' && enabled) await subscribeMemberToPush()
      await cafeMember('settings', { [key]: enabled })
      setPreferences({ ...preferences, [key]: enabled })
      setFeedback(key === 'push' && enabled ? 'Les alertes du Café sont autorisées sur cet appareil.' : 'Préférences du Café enregistrées.')
    } catch (error) { setFeedback(error instanceof Error ? error.message : 'Enregistrement impossible.') }
    finally { setBusy(false) }
  }

  async function unblock(author: string) {
    setBusy(true)
    try {
      await cafeMember('unblock', { author })
      setBlocks(items => items.filter(item => item.author !== author))
      setFeedback('Membre débloqué.')
    } catch { setFeedback('Impossible de débloquer ce membre.') }
    finally { setBusy(false) }
  }

  return <section className="cafe-account-setting" aria-label="Préférences du Café du Cœur">
    <h3>Le Café du Cœur</h3>
    {preferences && <>
      <label><input type="checkbox" disabled={busy} checked={preferences.internal}
        onChange={event => void change('internal', event.target.checked)} /> Alertes sur le site</label>
      <label><input type="checkbox" disabled={busy} checked={preferences.push}
        onChange={event => void change('push', event.target.checked)} /> Notifications push du Café : ouverture du jour et conversations suivies</label>
      {preferences.push && <button className="button button-secondary" type="button" disabled={busy}
        onClick={() => void change('push', true)}>Autoriser sur cet appareil</button>}
    </>}
    {blocks.length > 0 && <ul>{blocks.map(item => <li key={item.author}>{item.pseudo}{' '}
      <button type="button" disabled={busy} onClick={() => void unblock(item.author)}>Débloquer</button>
    </li>)}</ul>}
    {feedback && <p role="status">{feedback}</p>}
  </section>
}
