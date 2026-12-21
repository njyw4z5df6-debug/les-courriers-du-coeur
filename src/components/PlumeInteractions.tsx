import { ContentConsent } from './ContentConsent'
import { recordContentConsent } from '../lib/contentConsent'
import { DictationField } from './DictationField'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Heart, MessageCircle, Send } from 'lucide-react'
import { getFreshUserSession, getUserSession } from '../lib/userAuth'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY

type Comment = { id: number; pseudo: string; message: string; created_at: string }
export function PlumeInteractions({ plumeId }: { plumeId: number }) {
  const [session, setSession] = useState(getUserSession())
  const [hearts, setHearts] = useState(0)
  const [liked, setLiked] = useState(false)
  const [comments, setComments] = useState<Comment[]>([])
  const [message, setMessage] = useState('')
  const [consent, setConsent] = useState(false)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const sync = () => setSession(getUserSession())
    window.addEventListener('cdc-auth-changed', sync)
    return () => window.removeEventListener('cdc-auth-changed', sync)
  }, [])
  useEffect(() => {
    let active = true
    const token = getUserSession()?.accessToken
    fetch(url + '/rest/v1/rpc/cdc_plume_read', { method:'POST', cache:'no-store', headers:{apikey:key,Authorization:'Bearer '+(token || key),'Content-Type':'application/json'},body:JSON.stringify({p_plume_id:plumeId}) })
      .then(async r => { if (!r.ok) throw new Error(); return r.json() })
      .then(data => { if (!active) return; setHearts(data.hearts); setLiked(data.liked); setComments(data.comments); setReady(true) })
      .catch(() => { if (active) setReady(false) })
    return () => { active = false }
  }, [plumeId, session?.accessToken])
  async function send(action: 'heart' | 'comment', text?: string) {
    if (!session) { window.location.assign('/compte'); return }
    if (busy || (action === 'comment' && !consent)) return
    setBusy(true); setStatus('')
    const previousLiked = liked
    if (action === 'heart') { setLiked(!liked); setHearts(n => Math.max(0, n + (liked ? -1 : 1))) }
    try {
      const fresh = await getFreshUserSession()
      if (!fresh) throw new Error('Reconnectez-vous avant d’envoyer votre message.')
      if (action === 'comment') await recordContentConsent('plume', fresh.accessToken)
      const r = await fetch(url + '/rest/v1/rpc/cdc_plume_write', {
        method: 'POST', headers: { apikey:key, 'Content-Type': 'application/json', Authorization: 'Bearer ' + fresh.accessToken },
        body: JSON.stringify({ p_plume_id:plumeId, p_action:action, p_message:text ?? null }),
      })
      if (!r.ok) {
        if (r.status === 401) throw new Error('Votre connexion a expiré. Déconnectez-vous puis reconnectez-vous depuis « Mon compte ».')
        const data = await r.json().catch(() => ({}))
        throw new Error(data.message || 'Impossible d’enregistrer la réaction.')
      }
      if (action === 'heart') { /* Mise à jour immédiate déjà effectuée. */ }
      else { setMessage(''); setConsent(false); setStatus('Merci pour vos mots 💗 Votre commentaire sera visible après validation.') }
    } catch (error) {
      if (action === 'heart') { setLiked(previousLiked); setHearts(n => Math.max(0, n + (previousLiked ? 1 : -1))) }
      setStatus(error instanceof Error ? error.message : 'Impossible d’enregistrer votre réaction pour le moment.')
    }
    finally { setBusy(false) }
  }
  function submit(e: FormEvent<HTMLFormElement>) { e.preventDefault(); if (message.trim()) void send('comment', message.trim()) }
  if (!ready) return null
  return <div style={{marginTop: 22, paddingTop: 17, borderTop: '1px solid #eddfd3'}}>
    <div style={{display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap'}}>
      <button type="button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); void send('heart') }} disabled={busy} aria-label={liked ? 'Retirer mon cœur' : 'Laisser un cœur'} aria-pressed={liked}
        style={{display: 'inline-flex', alignItems: 'center', gap: 7, border: '1px solid #e9d6ce', background: liked ? '#fce8e6' : '#fffaf4', borderRadius: 24, padding: '8px 14px', cursor: 'pointer', color: '#99594f'}}>
        <Heart size={17} fill={liked ? 'currentColor' : 'none'}/> {busy ? 'Un instant…' : `${hearts} cœur${hearts > 1 ? 's' : ''}`}
      </button>
      <span style={{display: 'inline-flex', alignItems: 'center', gap: 7, color: '#82675e', fontSize: 13}}><MessageCircle size={16}/> {comments.length} commentaire{comments.length > 1 ? 's' : ''}</span>
    </div>
    {comments.length > 0 && <div style={{display: 'grid', gap: 10, marginTop: 16}}>{comments.map(c => <div key={c.id} style={{background: '#fff', borderRadius: 12, padding: 13, border: '1px solid #efe5dc'}}>
      <strong style={{fontSize: 13, color: '#835e53'}}>{c.pseudo}</strong> <time style={{fontSize: 11, color: '#8b7c74'}}>{new Date(c.created_at).toLocaleDateString('fr-FR')}</time>
      <p style={{whiteSpace: 'pre-wrap', fontSize: 14, margin: '7px 0 0'}}>{c.message}</p>
    </div>)}</div>}
    <form onSubmit={submit} style={{marginTop: 17, display: 'grid', gap: 9}}>
      <label htmlFor={'plume-comment-' + plumeId} style={{fontSize: 14, fontWeight: 600, color: '#6f5148'}}>Un mot en retour ?</label>
      {session ? <>
        <DictationField id={'plume-comment-' + plumeId} value={message} onValueChange={value=>{setMessage(value);setConsent(false)}} maxLength={2000} rows={3} placeholder="Partagez ce que cette plume vous inspire…" required style={{width: '100%', padding: 12, border: '1px solid #e6d8cc', borderRadius: 10, background: '#fff'}}/>
        <ContentConsent scope="plume" checked={consent} onChange={setConsent} disabled={busy}/>
        <button type="submit" disabled={busy || !message.trim() || !consent} className="button button-secondary" style={{justifySelf: 'start'}}><Send size={15}/> Envoyer mon commentaire</button>
        <small style={{color: '#8b746a'}}>Les commentaires sont publiés après modération.</small>
      </> : <a href="/compte" style={{fontSize: 13, color: '#87594e'}}>Connectez-vous pour laisser un cœur ou un commentaire.</a>}
      {status && <p role="status" style={{fontSize: 13, color: '#87594e'}}>{status}</p>}
    </form>
  </div>
}
