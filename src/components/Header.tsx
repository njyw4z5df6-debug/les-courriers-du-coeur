import { heartChatEnabled } from './HeartChat'
import { christmasCardsPath, isChristmasCardsSeason } from '../lib/christmasCards'
import { Menu, PenLine, UserRound, X, LifeBuoy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { getFreshUserSession, getUserSession } from '../lib/userAuth'
import { subscribeMemberToPush } from '../lib/pushNotifications'
import { cafeMember } from '../lib/cafe'
import type { CafeStatus } from '../lib/cafe'

const links = [
  ['Accueil', 'accueil'],
  ['Lire les courriers', 'tous-les-courriers'],
  ['Les catégories', 'categories'],
  ['Notre histoire', 'histoire'],
]

export function Header() {
  const [open, setOpen] = useState(false)

  function goToSection(id: string) {
    setOpen(false)
    if (window.location.pathname !== '/') {
      window.location.href = '/#' + id
      return
    }
    window.history.replaceState(null, '', '/#' + id)
    const scrollToTarget = () => {
      const target = document.getElementById(id)
      if (!target) return
      const header = document.querySelector('.site-header')
      const offset = (header?.getBoundingClientRect().height || 0) + 16
      const top = Math.max(0, window.scrollY + target.getBoundingClientRect().top - offset)
      window.scrollTo({ top, behavior: 'smooth' })
    }
    window.requestAnimationFrame(scrollToTarget)
  }

  return (
    <>
    <header className={isChristmasCardsSeason() ? "site-header christmas-header" : "site-header"}>
      <a className="brand brand-luxe" href="/#accueil" aria-label="Les Courriers du Cœur, accueil" onClick={(e) => { e.preventDefault(); goToSection('accueil') }}>
        <span className="brand-seal" aria-hidden="true">
          <span className="brand-envelope">⌁</span>
          <span className="brand-wax">♡</span>
        </span>
        <span className="brand-words"><strong>LES COURRIERS</strong><i>du Cœur</i></span>
      </a>
      <button className="menu-button" type="button" aria-label={open ? 'Fermer le menu' : 'Ouvrir le menu'} aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? <X /> : <Menu />}
      </button>
      <nav className={open ? 'main-nav is-open' : 'main-nav'} aria-label="Navigation principale">
        {links.map(([label, id]) => <a href={'/#' + id} key={id} onClick={(e) => { e.preventDefault(); goToSection(id) }}>{label}</a>)}
        <a href="/plumes" onClick={() => setOpen(false)}>La Plume du Jour</a>
        {isChristmasCardsSeason() && <a href={christmasCardsPath} onClick={() => setOpen(false)}>La Petite Douceur de Noël</a>}
        {heartChatEnabled && <a href="/compte?chat=coeur" onClick={() => setOpen(false)}>Le Chat du Cœur</a>}
        <a href="/application" onClick={() => setOpen(false)}>Installer l’application</a>
        <a href="/compte" onClick={() => setOpen(false)}><UserRound size={15} /> Mon compte</a>
        <a className="nav-write" href="/ecrire" onClick={() => setOpen(false)}><PenLine size={16} /> Écrire mon courrier</a>
      </nav>
    </header>
    <MemberNotificationInvitation />
    <a className="help-shortcut" href="/aide"><LifeBuoy size={16} aria-hidden="true" /> Besoin d’aide ? Numéros utiles</a>
    </>
  )
}


// A voluntary, non-blocking invitation. No notification permission is requested
// until the member explicitly chooses the offered alerts.
type NoticeInvitation = { id: string; email: string; cafe: boolean; supported: boolean }
const notificationUrl = import.meta.env.VITE_SUPABASE_URL
const notificationKey = import.meta.env.VITE_SUPABASE_ANON_KEY
const noticeDismissKey = (id: string) => 'cdc-notification-invitation-v1:' + id

async function notificationUser(token: string) {
  const response = await fetch(notificationUrl + '/auth/v1/user', {
    headers: { apikey: notificationKey, Authorization: 'Bearer ' + token },
  })
  if (!response.ok) throw new Error('Impossible de vérifier le compte.')
  return response.json()
}

function MemberNotificationInvitation() {
  const [invitation, setInvitation] = useState<NoticeInvitation | null>(null)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')
  useEffect(() => {
    const path = window.location.pathname.replace(/\/+$/, '') || '/'
    if (!['/', '/plumes', '/compte', '/ecrire', '/cafe-du-coeur'].includes(path) || new URLSearchParams(location.search).has('chat')) return
    let generation = 0
    const refresh = async () => {
      const current = ++generation
      setInvitation(null)
      setFeedback('')
      const session = await getFreshUserSession()
      if (!session || current !== generation) return
      const user = await notificationUser(session.accessToken)
      if (current !== generation || !user?.id || user.is_anonymous || getUserSession()?.email !== session.email) return
      try { if (Number(localStorage.getItem(noticeDismissKey(user.id))) > Date.now()) return } catch { /* Storage may be unavailable. */ }
      const cafeStatus = await cafeMember<CafeStatus>('status').catch(() => null)
      if (current !== generation || getUserSession()?.email !== session.email) return
      const cafe = !!cafeStatus && !cafeStatus.suspended
      const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
      const prefs = user.user_metadata?.notifications
      if (supported && prefs?.push === true && prefs?.plume === true && prefs?.courriers === true && (!cafe || cafeStatus?.push === true)) {
        const registration = await navigator.serviceWorker.getRegistration('/sw.js')
        const device = await registration?.pushManager.getSubscription()
        if (device && Notification.permission === 'granted') {
          const registered = await fetch(notificationUrl + '/rest/v1/member_push_subscriptions?select=id&endpoint=eq.' + encodeURIComponent(device.endpoint) + '&user_id=eq.' + encodeURIComponent(user.id), {
            headers: { apikey: notificationKey, Authorization: 'Bearer ' + session.accessToken },
          })
          if (registered.ok && (await registered.json()).length > 0) return
        }
      }
      if (current === generation && getUserSession()?.email === session.email) setInvitation({ id: user.id, email: session.email, cafe, supported })
    }
    const sync = () => { void refresh().catch(() => {}) }
    window.addEventListener('cdc-auth-changed', sync)
    sync()
    return () => { generation++; window.removeEventListener('cdc-auth-changed', sync) }
  }, [])

  function dismiss() {
    if (!invitation) return
    try { localStorage.setItem(noticeDismissKey(invitation.id), String(Date.now() + 7 * 86400_000)) } catch { /* Dismiss for this view. */ }
    setInvitation(null)
  }

  async function activate() {
    if (!invitation || busy) return
    const requested = invitation
    setBusy(true)
    setFeedback('')
    try {
      if (getUserSession()?.email !== requested.email) throw new Error('Reconnectez-vous à votre compte.')
      await subscribeMemberToPush()
      const fresh = await getFreshUserSession()
      if (!fresh || fresh.email !== requested.email) throw new Error('Reconnectez-vous à votre compte.')
      const user = await notificationUser(fresh.accessToken)
      if (user.id !== requested.id) throw new Error('Reconnectez-vous à votre compte.')
      const previous = user.user_metadata?.notifications
      const response = await fetch(notificationUrl + '/auth/v1/user', {
        method: 'PUT',
        headers: { apikey: notificationKey, Authorization: 'Bearer ' + fresh.accessToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: { notifications: { ...(previous && typeof previous === 'object' ? previous : {}), plume: true, courriers: true, push: true } } }),
      })
      if (!response.ok) throw new Error('Impossible d’enregistrer les alertes. Réessayez.')
      if (requested.cafe && getUserSession()?.email === requested.email) {
        try { await cafeMember('settings', { push: true }) }
        catch { setFeedback('Les alertes de publications sont activées. Pour le Café, réessayez depuis Mon compte.'); return }
      }
      setInvitation(null)
      window.dispatchEvent(new Event('cdc-notification-preferences-changed'))
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Activation impossible. Réessayez.')
    } finally { setBusy(false) }
  }

  if (!invitation) return null
  return <aside aria-label="Notifications des Courriers du Cœur" style={{ boxSizing: 'border-box', maxWidth: 820, margin: '14px auto', padding: '16px 18px', background: '#fffaf4', border: '1px solid #e9d8c2', borderRadius: 16, color: '#503d39', width: 'calc(100% - 32px)' }}>
    <strong>🔔 Ne manquez plus les nouveautés du Cœur</strong>
    <p style={{ margin: '8px 0 12px', fontSize: 14, lineHeight: 1.5 }}>Recevez une alerte pour la nouvelle Plume du Jour, les nouveaux courriers publiés{invitation.cafe ? ' et l’ouverture quotidienne du Café du Cœur, puis les échanges que vous choisissez de suivre' : ''}. Vous pourrez modifier vos choix à tout moment dans Mon compte.</p>
    {!invitation.supported && <p style={{ fontSize: 13 }}>Sur iPhone, ajoutez le site à votre écran d’accueil, puis ouvrez-le depuis son icône pour autoriser les notifications. <a href="/application">Comment installer l’application ?</a></p>}
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
      {invitation.supported && <button className="button button-primary" type="button" disabled={busy} onClick={() => void activate()}>{busy ? 'Activation…' : 'Activer ces notifications'}</button>}
      <a href="/compte#notifications" className="button button-secondary">Mes préférences</a>
      <button className="button button-secondary" type="button" disabled={busy} onClick={dismiss}>Pas maintenant</button>
    </div>
    {feedback && <p role="status" style={{ fontSize: 13, marginTop: 10 }}>{feedback}</p>}
  </aside>
}
