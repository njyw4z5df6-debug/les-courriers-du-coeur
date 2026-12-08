import { useCallback, useEffect, useRef, useState } from 'react'
import { Coffee, RefreshCw, MoreVertical } from 'lucide-react'
import { cafeAdmin, cafeTime } from '../lib/cafe'
import type { CafeReport, CafeSubmission } from '../lib/cafe'
import '../styles/cafe.css'

type View = 'pending' | 'reports' | 'published' | 'suspended' | 'history'
type Item = CafeReport | CafeSubmission
type Counts = Record<View, number>
type Suspended = { author: string; pseudo: string; suspended_until: string | null }
type History = { id: number; action: string; target_id: number | null; created_at: string; pseudo?: string; body?: string }
type Row = Item | Suspended | History
const labels: Record<View, string> = { pending: 'À valider', reports: 'Signalés', published: 'Messages', suspended: 'Suspendus', history: 'Historique' }
const actions: Record<string, string> = { approve: 'Validation', reject: 'Refus', hide: 'Masquage', restore: 'Rétablissement', suspend: 'Suspension', resume: 'Levée de suspension', resolve: 'Signalement traité', reply: 'Réponse officielle' }
function fetchItems(token: string, view: View, before?: number) {
  const action = { pending: 'list_pending', reports: 'list', published: 'list', suspended: 'list_suspended', history: 'list_history' }[view]
  return cafeAdmin<Row[]>(token, action, { before, reported: view === 'reports' })
}
export function AdminCafe({ token }: { token: string }) {
  const [view, setView] = useState<View>('pending')
  const [items, setItems] = useState<Row[]>([])
  const [counts, setCounts] = useState<Counts>()
  const [busy, setBusy] = useState(false)
  const [updated, setUpdated] = useState<Date>()
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')
  const [more, setMore] = useState(false)
  const [menu, setMenu] = useState<number>()
  const [duration, setDuration] = useState('7')
  const [suspend, setSuspend] = useState<number>()
  const [reply, setReply] = useState<number>()
  const [body, setBody] = useState('')
  const lock = useRef(false)
  const pageSize = useRef(30)
  const refresh = useCallback(async (target: View, before?: number, action?: string, data?: Record<string, unknown>, quiet = false) => {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    if (!quiet) setError('')
    if (action) setFeedback('')
    try {
      if (action) {
        await cafeAdmin(token, action, data)
        setFeedback(actions[action] + ' : action enregistrée.')
        setMenu(undefined); setSuspend(undefined); setReply(undefined); setBody('')
      }
      const [first, totals] = await Promise.all([fetchItems(token, target, before), cafeAdmin<Counts>(token, 'counts')])
      let next = first
      if (quiet && target !== 'suspended') {
        while (next.length < pageSize.current && next.length && next.length % 30 === 0) {
          const last = next.at(-1)
          if (!last || !('id' in last)) break
          const extra = await fetchItems(token, target, last.id)
          if (!extra.length) break
          next = [...next, ...extra]
        }
      }
      setItems(old => before ? [...old, ...next] : next)
      setCounts(totals)
      setMore(target !== 'suspended' && next.length >= 30 && next.length % 30 === 0)
      setUpdated(new Date())
      setError('')
      setView(target)
      if (before) pageSize.current += next.length
      else if (!quiet) pageSize.current = 30
    } catch (e) { setError(e instanceof Error ? e.message : 'Action impossible.') }
    finally { lock.current = false; setBusy(false) }
  }, [token])
  useEffect(() => { const timer = window.setTimeout(() => void refresh('pending'), 0); return () => window.clearTimeout(timer) }, [refresh])
  useEffect(() => {
    const run = () => { if (!document.hidden) void refresh(view, undefined, undefined, undefined, true) }
    const timer = window.setInterval(run, 15000)
    window.addEventListener('focus', run); document.addEventListener('visibilitychange', run)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', run); document.removeEventListener('visibilitychange', run) }
  }, [refresh, view])
  const perform = (action: string, data: Record<string, unknown>) => void refresh(view, undefined, action, data)
  return <section className="cafe-admin" aria-labelledby="admin-cafe-title">
    <header className="cafe-admin-heading"><h2 id="admin-cafe-title"><Coffee size={21}/> Le Café du Cœur</h2><button type="button" className="cafe-admin-small" disabled={busy} onClick={() => void refresh(view)} aria-label="Actualiser"><RefreshCw size={18}/></button></header>
    <p className="cafe-admin-muted" role="status">{updated ? 'Actualisé à '+updated.toLocaleTimeString('fr-FR') : 'Chargement…'}</p>
    <div className="cafe-admin-tabs">{(Object.keys(labels) as View[]).map(v => <button key={v} disabled={busy} type="button" aria-pressed={view===v} onClick={() => {setMenu(undefined);setSuspend(undefined);setReply(undefined);setBody('');void refresh(v)}}><strong>{counts?.[v] ?? '–'}</strong>{labels[v]}</button>)}</div>
    {error && <p role="alert" className="cafe-admin-error">{error}</p>}
    {feedback && <p role="status">{feedback}</p>}
    {updated && !items.length && !error && <p>Aucun élément dans cette rubrique.</p>}
    {items.map(item => {
      if ('action' in item) return <article className="cafe-admin-card" key={item.id}><strong>{actions[item.action] ?? item.action}</strong><p className="cafe-admin-muted">{cafeTime.format(new Date(item.created_at))}{item.target_id && ' · Message '+item.target_id}</p>{item.pseudo && <strong>{item.pseudo}</strong>}{item.body && <p>{item.body}</p>}</article>
      if (!('id' in item)) return <article className="cafe-admin-card" key={item.author}><strong>{item.pseudo}</strong><p>{item.suspended_until ? 'Jusqu’au '+cafeTime.format(new Date(item.suspended_until)) : 'Durée indéterminée'}</p><button className="cafe-admin-small" disabled={busy} onClick={() => perform('resume',{author:item.author})}>Lever la suspension</button></article>
      return <article className="cafe-admin-card" key={item.id}>
        <div className="cafe-admin-meta"><strong>{item.pseudo}</strong><span className="cafe-admin-badge">{'hidden' in item ? item.hidden ? 'Masqué' : 'Publié' : 'À valider'}</span></div>
        <time className="cafe-admin-muted" dateTime={item.sent_at}>{cafeTime.format(new Date(item.sent_at))}</time>
        <p>{item.body}</p>
        {'reports' in item ? <>
          {item.reports > 0 && <p>{item.reports} signalement(s) · {item.reasons}</p>}
          {item.suspended && <p className="cafe-admin-muted">Membre suspendu</p>}
          <div className="cafe-admin-actions"><button className="cafe-admin-small" disabled={busy || item.hidden} onClick={() => {setReply(item.id);setSuspend(undefined);setBody('')}}>Répondre</button><button className="cafe-admin-small" aria-expanded={menu===item.id} aria-label="Autres actions" onClick={() => setMenu(menu===item.id ? undefined : item.id)}><MoreVertical size={18}/></button></div>
          {menu===item.id && <div className="cafe-admin-actions"><button className="cafe-admin-small" disabled={busy} onClick={() => perform(item.hidden?'restore':'hide',{id:item.id})}>{item.hidden?'Rétablir':'Masquer'}</button>{item.author && <button className="cafe-admin-small" disabled={busy} onClick={() => item.suspended ? perform('resume',{id:item.id}) : (setSuspend(item.id),setReply(undefined))}>{item.suspended?'Lever la suspension':'Suspendre'}</button>}{item.reports>0 && <button className="cafe-admin-small" disabled={busy} onClick={() => perform('resolve',{id:item.id})}>Traiter</button>}</div>}
          {suspend===item.id && <div className="cafe-admin-form"><label>Durée de suspension <select value={duration} onChange={e=>setDuration(e.target.value)}><option value="1">24 heures</option><option value="7">7 jours</option><option value="30">30 jours</option><option value="0">Indéterminée</option></select></label><div className="cafe-admin-actions"><button disabled={busy} className="cafe-admin-small" onClick={()=>perform('suspend',{id:item.id,duration:Number(duration)})}>Confirmer</button><button className="cafe-admin-small" onClick={()=>setSuspend(undefined)}>Annuler</button></div></div>}
          {reply===item.id && !item.hidden && <form className="cafe-admin-form" onSubmit={e=>{e.preventDefault();perform('reply',{id:item.id,body})}}><label>Réponse officielle – Les Courriers du Cœur<textarea value={body} onChange={e=>setBody(e.target.value)} maxLength={1500} required /></label><div className="cafe-admin-actions"><button className="cafe-admin-small" disabled={busy||!body.trim()} type="submit">Publier la réponse</button><button type="button" className="cafe-admin-small" onClick={()=>setReply(undefined)}>Annuler</button></div></form>}
        </> : <div className="cafe-admin-actions"><button className="cafe-admin-small cafe-admin-approve" disabled={busy} onClick={()=>perform('approve',{id:item.id})}>Valider</button><button className="cafe-admin-small" disabled={busy} onClick={()=>perform('reject',{id:item.id})}>Refuser</button></div>}
      </article>
    })}
    {more && <button className="cafe-admin-small" disabled={busy} onClick={()=>{const last=items.at(-1); if(last && 'id' in last) void refresh(view,last.id)}}>Messages précédents</button>}
  </section>
}
