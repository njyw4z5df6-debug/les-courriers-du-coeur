import { useState } from 'react'
import { cafeAdmin, cafeTime } from '../lib/cafe'
import type { CafeReport } from '../lib/cafe'

export function AdminCafe({ token }: { token: string }) {
  const [items, setItems] = useState<CafeReport[]>([])
  const [reported, setReported] = useState(true)
  const [loaded, setLoaded] = useState(false)
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')

  async function list(filter: boolean, before?: number) {
    const page = await cafeAdmin<CafeReport[]>(token, 'list', { reported: filter, before })
    setItems(current => before ? [...current, ...page] : page)
    setMore(page.length === 30)
    setReported(filter)
    setLoaded(true)
  }

  async function perform(action: string, filter = reported, id?: number, before?: number) {
    if (busy) return
    setBusy(true)
    setFeedback('')
    try {
      if (action !== 'list') {
        await cafeAdmin(token, action, { id })
        setFeedback('Action enregistrée.')
      }
      await list(filter, before)
    } catch (error) { setFeedback(error instanceof Error ? error.message : 'Action impossible.') }
    finally { setBusy(false) }
  }

  return <section aria-labelledby="admin-cafe-title" className="cafe-admin-item">
    <h2 id="admin-cafe-title">Le Café du Cœur</h2>
    <div className="cafe-admin-actions">
      <button className="button button-secondary" disabled={busy} type="button" onClick={() => void perform('list', true)}>Voir les signalements</button>
      <button className="button button-secondary" disabled={busy} type="button" onClick={() => void perform('list', false)}>Voir tous les messages</button>
    </div>
    {feedback && <p role="status">{feedback}</p>}
    {loaded && !items.length && <p>{reported ? 'Aucun signalement en attente.' : 'Aucun message.'}</p>}
    {items.map(item => <article className="cafe-admin-item" key={item.id}>
      <p><strong>{item.pseudo}</strong> · <time dateTime={item.sent_at}>{cafeTime.format(new Date(item.sent_at))}</time>{item.hidden && ' · Masqué'}</p>
      <p>{item.body}</p>
      {item.reports > 0 && <p>{item.reports} signalement(s) · {item.reasons}</p>}
      <div className="cafe-admin-actions">
        <button className="button button-secondary" disabled={busy} type="button"
          onClick={() => void perform(item.hidden ? 'restore' : 'hide', reported, item.id)}>{item.hidden ? 'Rétablir' : 'Masquer'}</button>
        {item.author && <button className="button button-secondary" disabled={busy} type="button"
          onClick={() => void perform(item.suspended ? 'resume' : 'suspend', reported, item.id)}>{item.suspended ? 'Lever la suspension' : 'Suspendre les publications'}</button>}
        {item.reports > 0 && <button className="button button-secondary" disabled={busy} type="button"
          onClick={() => void perform('resolve', reported, item.id)}>Traiter le signalement</button>}
      </div>
    </article>)}
    {more && <button className="button button-secondary" disabled={busy} type="button"
      onClick={() => void perform('list', reported, undefined, items.at(-1)?.id)}>Messages précédents</button>}
  </section>
}
