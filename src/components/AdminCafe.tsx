import { useEffect, useState } from 'react'
import { cafeAdmin, cafeTime } from '../lib/cafe'
import type { CafeReport, CafeSubmission } from '../lib/cafe'

type View = 'pending' | 'reports' | 'published'
type Item = CafeReport | CafeSubmission
type Action = 'list' | 'approve' | 'reject' | 'hide' | 'restore' | 'suspend' | 'resume' | 'resolve'

function fetchItems(token: string, view: View, before?: number) {
  return cafeAdmin<Item[]>(token, view === 'pending' ? 'list_pending' : 'list', {
    before,
    reported: view === 'reports',
  })
}

export function AdminCafe({ token }: { token: string }) {
  const [items, setItems] = useState<Item[]>([])
  const [view, setView] = useState<View>('pending')
  const [loaded, setLoaded] = useState(false)
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(true)
  const [feedback, setFeedback] = useState('')

  useEffect(() => {
    let active = true
    void fetchItems(token, 'pending').then(page => {
      if (!active) return
      setItems(page)
      setMore(page.length === 30)
      setLoaded(true)
    }).catch(error => {
      if (active) setFeedback(error instanceof Error ? error.message : 'Action impossible.')
    }).finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [token])

  async function perform(action: Action, targetView = view, id?: number, before?: number) {
    if (busy) return
    setBusy(true)
    setFeedback('')
    try {
      if (action !== 'list') {
        await cafeAdmin(token, action, { id })
        setFeedback(action === 'approve' ? 'Message validé et publié.'
          : action === 'reject' ? 'Message refusé.' : 'Action enregistrée.')
      }
      const page = await fetchItems(token, targetView, before)
      setItems(current => before ? [...current, ...page] : page)
      setMore(page.length === 30)
      setView(targetView)
      setLoaded(true)
    } catch (error) { setFeedback(error instanceof Error ? error.message : 'Action impossible.') }
    finally { setBusy(false) }
  }

  return <section aria-labelledby="admin-cafe-title" className="cafe-admin-item">
    <h2 id="admin-cafe-title">Le Café du Cœur</h2>
    <div className="cafe-admin-actions">
      <button className="button button-secondary" disabled={busy} type="button" aria-pressed={view === 'pending'} onClick={() => void perform('list', 'pending')}>Messages à valider</button>
      <button className="button button-secondary" disabled={busy} type="button" aria-pressed={view === 'reports'} onClick={() => void perform('list', 'reports')}>Voir les signalements</button>
      <button className="button button-secondary" disabled={busy} type="button" aria-pressed={view === 'published'} onClick={() => void perform('list', 'published')}>Voir tous les messages</button>
    </div>
    {feedback && <p role="status">{feedback}</p>}
    {loaded && !items.length && <p>{view === 'pending' ? 'Aucun message à valider.'
      : view === 'reports' ? 'Aucun signalement en attente.' : 'Aucun message.'}</p>}
    {items.map(item => <article className="cafe-admin-item" key={item.id}>
      <p><strong>{item.pseudo}</strong> · <time dateTime={item.sent_at}>{cafeTime.format(new Date(item.sent_at))}</time>{'hidden' in item && item.hidden && ' · Masqué'}</p>
      <p>{item.body}</p>
      {'reports' in item && item.reports > 0 && <p>{item.reports} signalement(s) · {item.reasons}</p>}
      {'reports' in item ? <div className="cafe-admin-actions">
        <button className="button button-secondary" disabled={busy} type="button"
          onClick={() => void perform(item.hidden ? 'restore' : 'hide', view, item.id)}>{item.hidden ? 'Rétablir' : 'Masquer'}</button>
        {item.author && <button className="button button-secondary" disabled={busy} type="button"
          onClick={() => void perform(item.suspended ? 'resume' : 'suspend', view, item.id)}>{item.suspended ? 'Lever la suspension' : 'Suspendre les publications'}</button>}
        {item.reports > 0 && <button className="button button-secondary" disabled={busy} type="button"
          onClick={() => void perform('resolve', view, item.id)}>Traiter le signalement</button>}
      </div> : <div className="cafe-admin-actions">
        <button className="button button-primary" disabled={busy} type="button"
          onClick={() => void perform('approve', view, item.id)}>Valider et publier</button>
        <button className="button button-secondary" disabled={busy} type="button"
          onClick={() => void perform('reject', view, item.id)}>Refuser</button>
      </div>}
    </article>)}
    {more && <button className="button button-secondary" disabled={busy} type="button"
      onClick={() => void perform('list', view, undefined, items.at(-1)?.id)}>Messages précédents</button>}
  </section>
}
