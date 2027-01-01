import { getFreshUserSession } from '../lib/userAuth'
import { DictationField } from './DictationField'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Bell, Coffee, X } from 'lucide-react'
import { avatarSymbol } from '../lib/avatar'
import { cafeMember, cafeTime, watchCafe } from '../lib/cafe'
import type { CafeHistory, CafeMessage, CafeStatus } from '../lib/cafe'
import { getUserSession } from '../lib/userAuth'
import '../styles/cafe.css'

async function cafeConsent(action: 'status' | 'accept' | 'revoke' | 'receipt'): Promise<boolean> {
  const session = await getFreshUserSession()
  if (!session) throw new Error('Reconnectez-vous au Café.')
  const response = await fetch(import.meta.env.VITE_SUPABASE_URL + '/rest/v1/rpc/cdc_cafe_account_consent', {
    method: 'POST', cache: 'no-store',
    headers: { apikey: import.meta.env.VITE_SUPABASE_ANON_KEY, Authorization: 'Bearer ' + session.accessToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_action: action }),
  })
  if (!response.ok) throw new Error('Consentement indisponible. Actualisez le Café ou vérifiez votre compte.')
  return (await response.json()) === true
}

export function Cafe() {
  const [identity, setIdentity] = useState(() => getUserSession()?.email ?? '')
  const [opened, setOpened] = useState(() => new URLSearchParams(location.search).get('cafe') === 'ouvrir')
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLElement>(null)

  useEffect(() => {
    const sync = () => setIdentity(getUserSession()?.email ?? '')
    const open = () => setOpened(true)
    window.addEventListener('cdc-auth-changed', sync)
    window.addEventListener('storage', sync)
    window.addEventListener('cdc-open-cafe', open)
    return () => {
      window.removeEventListener('cdc-auth-changed', sync)
      window.removeEventListener('storage', sync)
      window.removeEventListener('cdc-open-cafe', open)
    }
  }, [])

  useEffect(() => {
    if (opened) panel.current?.focus()
  }, [opened, identity])

  function close() {
    const url = new URL(location.href)
    if (url.searchParams.get('cafe') === 'ouvrir') {
      url.searchParams.delete('cafe')
      history.replaceState(history.state, '', url)
    }
    setOpened(false)
    requestAnimationFrame(() => {
      if (trigger.current?.getClientRects().length) trigger.current.focus()
      else document.querySelector<HTMLElement>('.lcdc-app-nav a[href^="/cafe-du-coeur"]')?.focus()
    })
  }

  return <CafeSession key={identity} signedIn={Boolean(identity)} opened={opened} close={close}
    toggle={() => opened ? close() : setOpened(true)} trigger={trigger} panel={panel} />
}

type Props = {
  signedIn: boolean; opened: boolean; close: () => void; toggle: () => void
  trigger: React.RefObject<HTMLButtonElement | null>; panel: React.RefObject<HTMLElement | null>
}

function CafeSession({ signedIn, opened, close, toggle, trigger, panel }: Props) {
  const [status, setStatus] = useState<CafeStatus>()
  const [history, setHistory] = useState<CafeHistory>()
  const [marker, setMarker] = useState<number | null>(null)
  const [draft, setDraft] = useState('')
  const [consentSaved, setConsentSaved] = useState(false)
  const [consentReady, setConsentReady] = useState(false)
  const [consent, setConsent] = useState(false)
  useEffect(() => {
    if (!signedIn || !opened) return
    let active = true
    setConsentReady(false)
    setConsent(false)
    void cafeConsent('status').then(saved => {
      if (active) { setConsentSaved(saved); setConsentReady(true) }
    }).catch(() => { if (active) setProblem('Impossible de vérifier le consentement. Fermez puis rouvrez le Café.') })
    return () => { active = false }
  }, [signedIn, opened])
  const [reply, setReply] = useState<CafeMessage>()
  const [report, setReport] = useState<number>()
  const [feedback, setFeedback] = useState('')
  const [problem, setProblem] = useState('')
  const [sending, setSending] = useState(false)
  const [paging, setPaging] = useState(false)
  const [followingBusy, setFollowingBusy] = useState(false)
  const stream = useRef<HTMLDivElement>(null)
  const request = useRef('')
  const loading = useRef(false)
  const dirty = useRef(false)
  const current = useRef<CafeHistory | undefined>(undefined)
  const readUpTo = useRef(0)
  const scrollTarget = useRef<'start' | 'end' | { id: number; offset: number } | null>(null)
  const generation = useRef(0)
  const lastAlert = useRef<number | null>(null)
  const lastOpeningAlert = useRef<number | null>(null)

  function storeHistory(value: CafeHistory) {
    current.current = value
    setHistory(value)
  }

  const refresh = useCallback(async () => {
    if (!signedIn) return
    if (loading.current) { dirty.current = true; return }
    loading.current = true
    const revision = generation.current
    try {
      do {
        dirty.current = false
        const info = await cafeMember<CafeStatus>('status')
        if (revision !== generation.current) return
        if (lastAlert.current !== null && !opened && info.internal) {
          if (info.opening_unread_id && info.opening_unread_id !== lastOpeningAlert.current) {
            setFeedback('Le Café du Cœur s’anime ! Venez rejoindre la conversation.')
          } else if (info.following && info.unread > lastAlert.current) {
            setFeedback('De nouveaux messages vous attendent au Café du Cœur.')
          }
        }
        lastOpeningAlert.current = info.opening_unread_id ?? null
        lastAlert.current = info.unread
        setStatus(info)
        readUpTo.current = Math.max(readUpTo.current, info.last_read)
        if (opened) {
          const previous = current.current
          const first = previous?.messages[0]?.id
          const last = previous?.messages.at(-1)?.id
          const old = stream.current
          const pinned = old && old.scrollHeight - old.clientHeight - old.scrollTop < 45
          if (first === undefined || last === undefined) {
            const initial = await cafeMember<CafeHistory>('history')
            if (revision !== generation.current) return
            if (!previous) {
              setMarker(initial.first_unread)
              scrollTarget.current = initial.first_unread ? 'start' : 'end'
            }
            storeHistory(initial)
          } else {
            const updated = await cafeMember<CafeHistory>('history', { after: first - 1, through: last })
            if (revision !== generation.current) return
            const tail = !previous?.newer && updated.newer
              ? await cafeMember<CafeHistory>('history', { after: last }) : undefined
            if (revision !== generation.current) return
            const items = [...updated.messages, ...(tail?.messages ?? [])]
            if (pinned && tail) scrollTarget.current = 'end'
            storeHistory({
              ...updated,
              older: updated.older || items.length > 160,
              newer: tail?.newer ?? updated.newer,
              messages: items.slice(-160),
            })
          }
        }
        setProblem('')
      } while (dirty.current && revision === generation.current)
    } catch (error) {
      if (revision === generation.current) setProblem(error instanceof Error ? error.message : 'Impossible de charger le Café.')
    } finally {
      if (revision === generation.current) {
        loading.current = false
      }
    }
  }, [signedIn, opened])

  useEffect(() => {
    if (!signedIn) return
    const revision = ++generation.current
    const run = () => { if (!document.hidden && revision === generation.current) void refresh() }
    const initial = window.setTimeout(run, 0)
    const stop = watchCafe(run)
    const interval = window.setInterval(run, 15_000)
    window.addEventListener('focus', run)
    document.addEventListener('visibilitychange', run)
    return () => {
      generation.current = revision + 1
      current.current = undefined
      loading.current = false
      dirty.current = false
      stop()
      window.clearTimeout(initial)
      window.clearInterval(interval)
      window.removeEventListener('focus', run)
      document.removeEventListener('visibilitychange', run)
    }
  }, [refresh, signedIn])

  const markRead = useCallback(() => {
    const list = stream.current
    if (!list || !opened || document.hidden || !document.hasFocus()) return
    const bottom = list.getBoundingClientRect().bottom
    const messages = Array.from(list.querySelectorAll<HTMLElement>('[data-cafe-id]'))
    const newest = messages.reverse().find(row => row.getBoundingClientRect().top < bottom - 10)
    const id = Number(newest?.dataset.cafeId)
    if (!(id > readUpTo.current) || paging) return
    readUpTo.current = id
    void cafeMember('read', { id }).then(() => refresh()).catch(() => { readUpTo.current = 0 })
  }, [opened, paging, refresh])

  useLayoutEffect(() => {
    const list = stream.current
    if (!list || !history) return
    const target = scrollTarget.current
    scrollTarget.current = null
    if (target === 'end') list.scrollTop = list.scrollHeight
    if (target === 'start' && marker !== null) {
      const row = list.querySelector<HTMLElement>('[data-cafe-id="' + marker + '"]')
      if (row) list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top - 28
    }
    if (typeof target === 'object' && target) {
      const row = list.querySelector<HTMLElement>('[data-cafe-id="' + target.id + '"]')
      if (row) list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top - target.offset
    }
    const frame = requestAnimationFrame(markRead)
    return () => cancelAnimationFrame(frame)
  }, [history, marker, markRead])

  useEffect(() => {
    if (opened || !feedback) return
    const timer = window.setTimeout(() => setFeedback(''), 5500)
    return () => window.clearTimeout(timer)
  }, [feedback, opened])

  async function page(direction: 'older' | 'newer') {
    const list = stream.current
    const snapshot = current.current
    if (!snapshot || !list || loading.current || paging) return
    const anchor = Array.from(list.querySelectorAll<HTMLElement>('[data-cafe-id]'))
      .find(row => row.getBoundingClientRect().bottom > list.getBoundingClientRect().top)
    if (anchor) scrollTarget.current = { id: Number(anchor.dataset.cafeId), offset: anchor.getBoundingClientRect().top - list.getBoundingClientRect().top }
    const revision = generation.current
    setPaging(true)
    loading.current = true
    try {
      const older = direction === 'older'
      const cursor = older ? snapshot.messages[0]?.id : snapshot.messages.at(-1)?.id
      if (cursor === undefined) return
      const result = await cafeMember<CafeHistory>('history', older ? { before: cursor } : { after: cursor })
      if (revision !== generation.current || !stream.current) return
      const items = older ? [...result.messages, ...snapshot.messages] : [...snapshot.messages, ...result.messages]
      storeHistory({
        ...result,
        older: older ? result.older : snapshot.older || items.length > 160,
        newer: older ? snapshot.newer || items.length > 160 : result.newer,
        messages: older ? items.slice(0, 160) : items.slice(-160),
      })
      setProblem('')
    } catch { setProblem('Impossible de charger ces messages. Réessayez.') }
    finally {
      setPaging(false)
      if (revision === generation.current) {
        loading.current = false
        if (dirty.current) void refresh()
      }
    }
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft.trim() || sending || !consentReady || !(consentSaved || consent)) return
    setSending(true)
    request.current ||= crypto.randomUUID()
    try {
      if (!consentSaved) {
        if (!await cafeConsent('accept')) throw new Error('Consentement non enregistré.')
        setConsentSaved(true)
        setConsent(false)
      }
      try { await cafeConsent('receipt') }
      catch (error) {
        setConsentSaved(await cafeConsent('status').catch(() => false))
        throw error
      }
      const result = await cafeMember<{ status?: 'pending' | 'published' | 'rejected' }>(
        'send', { body: draft, reply_to: reply?.id, request_id: request.current },
      )
      request.current = ''
      setDraft('')
      setReply(undefined)
      setFeedback(result.status === 'pending' ? 'Message transmis à la modération.'
        : result.status === 'rejected' ? 'Ce message a été refusé par la modération.' : 'Message publié.')
      await refresh()
    } catch (error) { setProblem(error instanceof Error ? error.message : 'Impossible d’envoyer le message.') }
    finally { setSending(false) }
  }

  async function followToday() {
    if (!status || followingBusy || !status.push || status.suspended) return
    const enabled = !status.following
    setFollowingBusy(true)
    try {
      await cafeMember('follow', { enabled })
      setStatus(previous => previous ? { ...previous, following: enabled } : previous)
      setFeedback(enabled ? 'Vous suivez la conversation jusqu’à minuit.' : 'Suivi mis en pause pour aujourd’hui.')
      await refresh()
    } catch (error) { setProblem(error instanceof Error ? error.message : 'Impossible de modifier le suivi.') }
    finally { setFollowingBusy(false) }
  }

  async function reactTo(message: CafeMessage, action: 'report' | 'block', reason?: string) {
    try {
      await cafeMember(action, { id: message.id, author: message.author, reason })
      setReport(undefined)
      setFeedback(action === 'block' ? 'Membre bloqué. Vous pouvez le débloquer dans votre compte.' : 'Merci. Votre signalement a été transmis.')
      if (action === 'block') {
        if (reply?.author === message.author) setReply(undefined)
        const previous = current.current
        if (previous) storeHistory({ ...previous, messages: previous.messages.filter(item => item.author !== message.author) })
      }
      await refresh()
    } catch { setProblem('Impossible de terminer cette action. Réessayez.') }
  }

  const unread = status?.unread ?? 0
  return <div className="cafe">
    {!opened && <span className="cafe-announcement" role="status">{feedback}</span>}
    {opened && <section className="cafe-panel" id="cafe-panel" role="dialog" aria-labelledby="cafe-title"
      ref={panel} tabIndex={-1} onKeyDown={event => { if (event.key === 'Escape') close() }}>
      <header className="cafe-header"><h2 id="cafe-title"><Coffee size={19} /> Le Café du Cœur</h2>
        <button className="cafe-icon" type="button" aria-label="Fermer le Café du Cœur" onClick={close}><X size={21} /></button>
      </header>
      {!signedIn ? <div className="cafe-intro">
        <p>Un espace pour échanger librement sous votre pseudonyme avec les autres membres.</p>
        <a href="/compte?retour=cafe">Se connecter ou créer un compte</a>
      </div> : <>
        <details className="cafe-rules"><summary>Bienveillance et aide</summary>
          <p>Respectez les autres membres. Gardez les noms, coordonnées et captures d’écran privés. Signalez les messages qui vous mettent mal à l’aise.</p>
          <p>En France, en cas de détresse ou de pensées suicidaires, le <a href="tel:3114?oai_link_source=model_response_hotline">3114</a> est gratuit et disponible 24 h/24. En cas de danger immédiat, appelez le <a href="tel:112">112</a>.</p>
        </details>
        {status && !status.suspended && <div style={{ padding: '7px 12px', borderBottom: '1px solid #e6d9cd', fontSize: 13 }}>
          {status.push ? <>
            <button type="button" disabled={followingBusy} aria-pressed={Boolean(status.following)} onClick={() => void followToday()} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Bell size={15} /> {status.following ? 'Mettre le suivi en pause' : 'Suivre la conversation aujourd’hui'}
            </button>
            <p style={{ margin: '5px 0 0' }}>{status.following ? 'Vous recevrez les nouveaux messages non lus jusqu’à minuit.' : 'En écrivant, vous rejoignez automatiquement le suivi du jour, sauf si vous l’avez mis en pause.'}</p>
          </> : <a href="/compte#notifications">Activer les alertes du Café dans Mon compte</a>}
        </div>}
        <div className="cafe-stream" ref={stream} onScroll={markRead} tabIndex={0} aria-label="Messages du Café du Cœur">
          {history?.older && <button type="button" disabled={paging} onClick={() => void page('older')}>Messages précédents</button>}
          {!history && !problem && <p>Chargement des échanges…</p>}
          {history && !history.messages.length && <p>Les échanges apparaîtront ici. Vous pouvez commencer la conversation.</p>}
          {history?.messages.map(message => <article data-cafe-id={message.id} key={message.id} className={message.mine ? 'cafe-message cafe-own' : 'cafe-message'}>
            {marker === message.id && <p className="cafe-marker">Nouveaux messages</p>}
            <div className="cafe-message-meta"><span aria-hidden="true">{avatarSymbol(message.avatar ?? '', '◦')}</span>
              <strong>{message.pseudo}</strong><time dateTime={message.sent_at}>{cafeTime.format(new Date(message.sent_at))}</time>
            </div>
            {message.reply_to && <blockquote><strong>{message.reply_to.pseudo}</strong> {message.reply_to.body}</blockquote>}
            <p>{message.body}</p>
            <div className="cafe-message-actions">
              <button type="button" onClick={() => { request.current = ''; setReply(message) }}>Répondre</button>
              {!message.mine && <details><summary>Options</summary>
                <button type="button" onClick={() => setReport(message.id)}>Signaler</button>
                {message.author && <button type="button" onClick={() => void reactTo(message, 'block')}>Bloquer {message.pseudo}</button>}
              </details>}
            </div>
            {report === message.id && <form className="cafe-report" onSubmit={event => {
              event.preventDefault()
              const reason = String(new FormData(event.currentTarget).get('reason'))
              void reactTo(message, 'report', reason)
            }}>
              <label>Motif<select name="reason"><option value="confidentialite">Confidentialité</option><option value="comportement">Comportement</option><option value="spam">Spam</option><option value="autre">Autre</option></select></label>
              <button type="submit">Confirmer</button><button type="button" onClick={() => setReport(undefined)}>Annuler</button>
            </form>}
          </article>)}
          {history?.newer && <button type="button" disabled={paging} onClick={() => void page('newer')}>Messages suivants</button>}
        </div>
        {Boolean(status?.pending) && <p className="cafe-feedback">Messages en attente de validation · {status?.pending}</p>}
        {feedback && <p className="cafe-feedback" role="status">{feedback}</p>}
        {problem && <p className="cafe-feedback" role="alert">{problem} <a href="/compte">Mon compte / tranche d’âge</a> <button type="button" onClick={() => void refresh()}>Réessayer</button></p>}
        {status?.suspended ? <p className="cafe-feedback">Les publications sont suspendues pour votre compte.</p> : <form className="cafe-compose" onSubmit={send}>
          {reply && <div className="cafe-reply">En réponse à {reply.pseudo} <button type="button" onClick={() => { request.current = ''; setReply(undefined) }}>Annuler</button></div>}
          <DictationField aria-label="Votre message" placeholder="Votre message…" value={draft} maxLength={1500} rows={2} disabled={sending}
            onValueChange={value => { request.current = ''; setDraft(value) }} />
          {!consentReady ? <p>Vérification du consentement…</p> : !consentSaved ? <div style={{gridColumn:'1 / -1',fontSize:13,padding:'10px',border:'1px solid #e6d8cc',borderRadius:10,textAlign:'left'}}>
            <label style={{display:'flex',gap:8,alignItems:'flex-start'}}>
              <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} disabled={sending}/>
              <span>Je consens expressément au traitement des données sensibles me concernant que je choisis de partager dans mes messages au Café du Cœur, pour leur diffusion immédiate aux membres du Café et leur modération éventuelle. Cet accord s’applique aussi à mes prochains messages au Café depuis mon compte, sur mes appareils, jusqu’à son retrait.</span>
            </label>
            <p style={{margin:'6px 0 0'}}>Vous pouvez retirer votre accord à tout moment. Ne partagez pas de données sensibles concernant autrui. <a href="/confidentialite" target="_blank" rel="noopener noreferrer">Confidentialité et retrait.</a></p>
          </div> : <div style={{gridColumn:'1 / -1',fontSize:12,display:'flex',flexWrap:'wrap',alignItems:'center',gap:8}}>
            <span>Consentement enregistré</span>
            <button type="button" disabled={sending} onClick={async () => {
              setSending(true)
              try {
                await cafeConsent('revoke')
                setConsentSaved(false)
                setConsent(false)
              } catch (error) { setProblem(error instanceof Error ? error.message : 'Retrait impossible.') }
              finally { setSending(false) }
            }} style={{background:'none',color:'inherit',fontSize:12,padding:0,border:0,textDecoration:'underline'}}>Retirer mon accord</button>
            <a href="/confidentialite" target="_blank" rel="noopener noreferrer">Confidentialité</a>
          </div>}
          <button type="submit" disabled={!status || !consentReady || sending || !draft.trim() || !(consentSaved || consent)}>{sending ? 'Envoi…' : 'Envoyer'}</button>
        </form>}
      </>}
    </section>}
    <button className="cafe-toggle" ref={trigger} type="button" onClick={() => { setFeedback(''); toggle() }}
      aria-controls={opened ? 'cafe-panel' : undefined} aria-expanded={opened}
      aria-label={'Le Café du Cœur' + (unread ? ', ' + (unread >= 100 ? '99+' : unread) + ' messages non lus' : '')}>
      <span className="cafe-toggle-label">Le Café du Cœur</span>
      <span className="cafe-bubble"><Coffee size={28} />{!!unread && <span className="cafe-count" aria-hidden="true">{unread >= 100 ? '99+' : unread}</span>}</span>
    </button>
  </div>
}
