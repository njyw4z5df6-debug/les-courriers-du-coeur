import { ContentConsent } from './ContentConsent'
import { recordContentConsent } from '../lib/contentConsent'
import { useEffect, useRef, useState } from 'react'
import { getFreshUserSession } from '../lib/userAuth'
import './HeartChat.css'
import { HeartVoiceRecorder, HeartVoicePlayer } from './HeartVoice'
import { registerHeartPush, currentHeartPushEndpoint } from '../lib/heartChatPush'

export const heartChatPreview = import.meta.env.VITE_HEART_CHAT_PREVIEW === 'true'
export const heartChatEnabled = heartChatPreview || import.meta.env.VITE_HEART_CHAT_LIVE === 'true'
type Message = { id: number; from_founder: boolean; body: string; sent_at: string; voice: boolean; transcript?: string|null }
type History = { messages: Message[]; closed: boolean; older: boolean; thread: string | null }
type Thread = { id: string; pseudo: string; unread: number; closed: boolean; updated_at: string }
type Status = { available: boolean; founder: boolean; thread: string | null; unread: number }

async function call<T>(action: string, data: Record<string, unknown>, adminToken?: string): Promise<T> {
  const token = adminToken ?? (await getFreshUserSession())?.accessToken
  if (!token) throw new Error('Connectez-vous pour accéder au Chat du Cœur.')
  const response = await fetch(import.meta.env.VITE_SUPABASE_URL + '/rest/v1/rpc/heart_chat', {
    method: 'POST', cache: 'no-store',
    headers: { apikey: import.meta.env.VITE_SUPABASE_ANON_KEY, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, data }), signal: AbortSignal.timeout(10000),
  })
  const value = await response.json().catch(() => null)
  if (response.status === 401) throw new Error('Votre session a expiré. Déconnectez-vous puis reconnectez-vous.')
  if (!response.ok) throw new Error(['42501','22023'].includes(value?.code) && typeof value?.message === 'string' ? value.message : 'Le chat est momentanément indisponible. Réessayez.')
  return value as T
}

export function HeartChat({ adminToken, autoRole = false }: { adminToken?: string; autoRole?: boolean }) {
  const expectedAdmin = Boolean(adminToken)
  const [status, setStatus] = useState<Status | null>(null)
  const admin = autoRole ? status?.founder === true : expectedAdmin
  const [threads, setThreads] = useState<Thread[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [history, setHistory] = useState<History | null>(null)
  const [draft, setDraft] = useState('')
  const [consent, setConsent] = useState(false)
  const [voiceConsent, setVoiceConsent] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [pushActive, setPushActive] = useState(false)
  const [ready, setReady] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [older, setOlder] = useState<Message[]>([])
  const [moreOlder, setMoreOlder] = useState<boolean | null>(null)
  const request = useRef<{ body: string; id: string } | null>(null)
  const pending = useRef(false)
  const scope = useRef(0)
  const target = selected
  useEffect(() => {
    let alive = true
    let running = false
    const generation = ++scope.current
    async function load() {
      if (running) return
      running = true
      try {
        const s = await call<Status>('status', {}, adminToken)
        if (!alive || scope.current !== generation) return
        if (!autoRole && s.founder !== expectedAdmin) throw new Error(expectedAdmin ? 'Ce compte ne correspond pas au compte fondatrice autorisé. Déconnectez-vous puis reconnectez-vous avec votre compte administrateur.' : 'Ouvrez le chat depuis votre espace habituel.')
        const list = s.founder ? await call<Thread[]>('list', {}, adminToken) : []
        const h = !s.founder || target ? await call<History>('history', { thread: target }, adminToken) : null
        if (!alive || scope.current !== generation) return
        setStatus(s); setThreads(list); setHistory(h); setError(''); setReady(true)
      } catch (e) {
        if (alive && scope.current === generation) {
          setStatus(null); setThreads([]); setHistory(null); setOlder([]); setMoreOlder(null); setDraft(''); setReady(false)
          setError(e instanceof Error ? e.message : 'Connexion indisponible.')
        }
      } finally { running = false }
    }
    void load()
    const timer = window.setInterval(() => { if (!document.hidden) void load() }, 5000)
    const resetAuth = () => { scope.current++; setStatus(null); setHistory(null); setThreads([]); setOlder([]); setMoreOlder(null); setDraft(''); setReady(false); setRefresh(n => n+1) }
    if (!expectedAdmin) window.addEventListener('cdc-auth-changed', resetAuth)
    return () => { alive = false; window.clearInterval(timer); window.removeEventListener('cdc-auth-changed', resetAuth) }
  }, [autoRole, expectedAdmin, adminToken, target, refresh])

  useEffect(() => {
    let alive = true
    if (ready) void currentHeartPushEndpoint().then(endpoint => endpoint ? call<{active:boolean}>('push_status', {endpoint}, adminToken) : {active:false}).then(value => {if(alive)setPushActive(value.active)}).catch(()=>{if(alive)setPushActive(false)})
    return ()=>{alive=false}
  }, [ready, adminToken, refresh])
  const newest = history?.messages.at(-1)?.id
  async function act(action: string, data: Record<string, unknown> = {}) {
    if (pending.current || (!admin && ((action === 'send' && !consent) || (action === 'send_voice' && !voiceConsent)))) return false
    pending.current = true
    setBusy(true); setError('')
    const generation = scope.current
    try {
      if (!admin && (action === 'send' || action === 'send_voice')) await recordContentConsent(action === 'send_voice' ? 'voice' : 'chat')
      await call(action, { ...data, thread: target }, adminToken)
      if (scope.current !== generation) return false
      setRefresh(n => n+1)
      return true
    } catch (e) { if (scope.current === generation) setError(e instanceof Error ? e.message : 'Action impossible.'); return false }
    finally { pending.current = false; setBusy(false) }
  }

  async function send() {
    const body = draft.trim()
    if (!body || pending.current || !ready || history?.closed) return
    const r = request.current?.body === body ? request.current : { body, id: crypto.randomUUID() }
    request.current = r
    if (await act('send', { body, request_id: r.id })) { setDraft(''); setConsent(false); request.current = null }
  }

  async function togglePush() {
    if(pending.current)return
    pending.current=true;setBusy(true);setError('')
    const generation=scope.current
    try {
      if(pushActive){
        const endpoint=await currentHeartPushEndpoint()
        if(endpoint)await call('push_off',{endpoint},adminToken)
      } else {
        const registration=await registerHeartPush(adminToken)
        if(scope.current!==generation)return
        await call('push_on',registration,adminToken)
      }
      if(scope.current===generation)setPushActive(!pushActive)
    } catch(e){if(scope.current===generation)setError(e instanceof Error?e.message:'Notifications indisponibles.')}
    finally{pending.current=false;setBusy(false)}
  }
  async function loadOlder() {
    if (pending.current) return
    const before = older[0]?.id ?? history?.messages[0]?.id
    if (!before) return
    pending.current = true; setBusy(true)
    const generation = scope.current
    try {
      const h = await call<History>('history', { thread: target, before }, adminToken)
      if (scope.current === generation) { setOlder(prev => [...h.messages, ...prev]); setMoreOlder(h.older) }
    } catch { setError('Impossible de charger les messages précédents.') }
    finally { pending.current = false; setBusy(false) }
  }

  const messages = [...new Map([...older, ...(history?.messages ?? [])].map(m => [m.id,m])).values()].sort((a,b) => a.id-b.id)
  return <section className="heart-chat" aria-label="Le Chat du Cœur">
    <div className="heart-chat-heading"><h1>Le Chat du Cœur</h1>{status && <span className="heart-chat-availability">{status.available ? 'Disponible' : 'Pas disponible actuellement'}</span>}</div>
    {!admin && (!autoRole || ready) && <><p>Un échange privé avec Anne-Laure. Écrivez à votre rythme ; les réponses ne sont pas immédiates.</p><p className="heart-chat-note">Ce chat n’est ni une consultation ni un service d’urgence. <a href="/aide">Besoin d’aide rapidement ?</a></p><details className="heart-chat-note"><summary>Confidentialité des échanges</summary><p>Vos messages et vocaux ne sont pas publics. Seuls votre compte et le compte de la fondatrice accèdent à la conversation dans le site. Les données sont conservées dans la base privée, sans chiffrement de bout en bout ; un accès technique privilégié reste possible. La transcription automatique s’effectue sur votre appareil. Vous pouvez envoyer le vocal seul. Pour demander un export ou une suppression de vos messages, contactez-nous via le lien Nous écrire. Évitez les informations identifiantes concernant des tiers.</p></details></>}
    {error && <p role="alert" className="heart-chat-error">{error} {!admin && !status && <a href="/compte">Mon compte</a>}</p>}
    {!ready && !error && <p role="status">Connexion…</p>}
    {ready && (heartChatPreview || admin) && <button type="button" disabled={busy} onClick={()=>void togglePush()}>{pushActive?'Désactiver les notifications du chat':'Activer les notifications du chat'}</button>}
    {admin && <div className="heart-chat-admin-tools">
      <button type="button" disabled={busy} onClick={() => setRefresh(n => n+1)}>↻ Actualiser</button>
      {ready && <button type="button" disabled={busy} onClick={() => void act('availability', { available: !status?.available })}>{status?.available ? 'Me rendre indisponible' : 'Me rendre disponible'}</button>}
    </div>}
    {ready && admin && <div className="heart-chat-admin-inbox">
      <h2>Boîte de réception</h2>
      <p role="status">{threads.reduce((total,t)=>total+t.unread,0)} nouveau(x) message(s) · {threads.length} conversation(s)</p>
      {threads.length === 0 ? <div className="heart-chat-empty"><strong>Aucun membre ne vous a encore écrit.</strong><p>Les conversations apparaîtront ici dès leur premier message. Les membres peuvent vous écrire même lorsque vous êtes indisponible.</p></div> : <>
        <ul className="heart-chat-inbox">{threads.map(t => <li key={t.id}><button type="button" aria-pressed={selected === t.id} disabled={busy} onClick={() => {
          if (selected === t.id) return
          scope.current++; setHistory(null); setOlder([]); setMoreOlder(null); setDraft(''); request.current=null; setSelected(t.id)
        }}><strong>{t.pseudo}</strong>{t.unread > 0 && <span className="heart-chat-unread">{t.unread} non lu{t.unread > 1 ? 's' : ''}</span>}{t.closed && ' · Clôturé'}<small>{new Date(t.updated_at).toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'})}</small></button></li>)}</ul>
        {!selected && <p>Choisissez une conversation pour lire les messages et répondre.</p>}
        {selected && <div className="heart-chat-thread-title"><h2>{threads.find(t => t.id === selected)?.pseudo ?? 'Conversation'}</h2>{!history && <p role="status">Chargement de la conversation…</p>}</div>}
      </>}
    </div>}
    {ready && history && (!admin || selected) && <>
      {(moreOlder ?? history.older) && <button type="button" disabled={busy} onClick={() => void loadOlder()}>Messages précédents</button>}
      <div className="heart-chat-messages" role="log" aria-live="polite">
        {messages.length === 0 && <p>Votre conversation commence ici.</p>}
        {messages.map(m => <article key={m.id} className={m.from_founder === admin ? 'heart-chat-mine' : 'heart-chat-other'}><small>{m.from_founder ? 'Anne-Laure' : admin ? 'Membre' : 'Vous'} · {new Date(m.sent_at).toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'})}</small>{m.voice ? <HeartVoicePlayer transcript={m.transcript} load={()=>call<{encoded:string;mime:string}>('voice',{thread:target,message:m.id},adminToken)}/> : <p>{m.body}</p>}</article>)}
      </div>
      {newest && ((!admin && (status?.unread ?? 0) > 0) || (admin && threads.some(t => t.id === selected && t.unread > 0))) && <button type="button" disabled={busy} onClick={() => void act('read', { seen: newest })}>Marquer comme lu</button>}
      {history.closed ? <button disabled={busy} onClick={() => void act('reopen')}>Rouvrir la conversation</button> : <form onSubmit={e => { e.preventDefault(); void send() }}>
        <label htmlFor="heart-chat-compose">Votre message</label>
        <textarea id="heart-chat-compose" rows={3} maxLength={2000} value={draft} disabled={busy} onChange={e => {setDraft(e.target.value); setConsent(false)}} />
        {!admin && <ContentConsent scope="chat" checked={consent} onChange={setConsent} disabled={busy}/>}
        <div className="heart-chat-actions"><button type="submit" disabled={busy || !draft.trim() || (!admin && !consent)}>Envoyer</button>{history.thread && <button disabled={busy} type="button" onClick={() => void act('close')}>Clôturer</button>}</div>
      </form>}
      {!history.closed && <>{!admin && <ContentConsent scope="voice" checked={voiceConsent} onChange={setVoiceConsent} disabled={busy}/>}{(admin || voiceConsent) && <HeartVoiceRecorder disabled={busy} onSend={async voice=>{const ok=await act('send_voice',voice); if(ok)setVoiceConsent(false); return ok}}/>}</>}
    </>}
  </section>
}

