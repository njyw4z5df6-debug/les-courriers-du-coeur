import { moderationFetch } from '../lib/moderationFetch'
import { HeartChat, heartChatEnabled } from '../components/HeartChat'
import { courrierPhotosEnabled } from '../lib/courrierPhotos'
import { CourrierPhoto } from '../components/CourrierPhoto'
import { AdminCafe } from '../components/AdminCafe'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Check, LogOut, MessageCircle, Send, ShieldCheck, X } from 'lucide-react'
import { AdminStats } from '../components/AdminStats'
import { AdminPlumes } from '../components/AdminPlumes'

type Courrier = {
  id: number
  created_at: string
  pseudo: string
  categorie: string
  message: string
  valide: boolean
  photo_jointe?: boolean
  consent_review?: boolean
  statut: 'en_attente' | 'valide' | 'refuse'
}

type Reponse = {
  id: number
  courrier_id: number
  created_at: string
  pseudo: string
  message: string
  est_admin: boolean
  statut: 'en_attente' | 'valide' | 'refuse'
}

// UI routing only: the API and database still validate the signed JWT and admin role.
function adminTokenStage(token: string): 'login' | 'verified' {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const claims = JSON.parse(atob(part))
    if (typeof claims.exp !== 'number' || claims.exp * 1000 <= Date.now()) return 'login'
    if (claims.role !== 'authenticated' || claims.is_anonymous === true) return 'login'
    if (claims.aal === 'aal2') return 'verified'
    if (claims.aal === 'aal1' && claims.sub === '639e02e6-b227-4219-bee9-80fef0418b2a') return 'verified'
  } catch { /* Malformed or expired caches are not sessions. */ }
  return 'login'
}

export function ModerationPage() {
  const chatMode = heartChatEnabled && new URLSearchParams(window.location.search).get('section') === 'chat'
  const [pushStatus, setPushStatus] = useState('')
  const [pushEnabled, setPushEnabled] = useState(false)
  const [pushBusy, setPushBusy] = useState(false)
  const [plumeCount, setPlumeCount] = useState<number | null>(null)
  const [plumeRefresh, setPlumeRefresh] = useState(0)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [storedToken] = useState(() => localStorage.getItem('cdc_admin_token') || '')
  const [token, setToken] = useState(() => adminTokenStage(storedToken) === 'verified' ? storedToken : '')
  const [courriers, setCourriers] = useState<Courrier[]>([])
  const [heldCourriers, setHeldCourriers] = useState<Courrier[]>([])
  const [publishedCourriers, setPublishedCourriers] = useState<Courrier[]>([])
  const [reponses, setReponses] = useState<Reponse[]>([])
  const [answeredIds, setAnsweredIds] = useState<number[]>([])
  const [officialReplies, setOfficialReplies] = useState<Reponse[]>([])
  const [replyFilter, setReplyFilter] = useState<'all' | 'unanswered' | 'answered'>('all')
  const [adminReplyTo, setAdminReplyTo] = useState<number | null>(null)
  const [adminReply, setAdminReply] = useState('')
  const [status, setStatus] = useState('')
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
  const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY

  useEffect(() => {
    if (!token || chatMode) return

    void loadModeration(token)
    const refresh = window.setInterval(() => void loadModeration(token, true), 30000)

    return () => window.clearInterval(refresh)
  }, [token, chatMode])

  useEffect(() => {
    let current = true
    if (token && 'serviceWorker' in navigator && 'Notification' in window && Notification.permission === 'granted') {
      void (async () => {
        const registration = await navigator.serviceWorker.getRegistration('/')
        const subscription = await registration?.pushManager?.getSubscription()
        if (!subscription) return
        const response = await fetch('/api/push-subscribe', {
          method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...subscription.toJSON(), action: 'status' }),
        })
        if (response.ok && current) {
          const state = await response.json()
          setPushEnabled(Boolean(state.active))
          if (state.expired) setPushStatus('L’inscription de ce téléphone a expiré. Réactive les notifications.')
        }
      })().catch(() => {})
    }
    return () => { current = false }
  }, [token])

  async function enablePush() {
    if (!token || pushBusy) return
    setPushBusy(true)
    setPushStatus('')
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        throw new Error('Notifications non disponibles : ouvre l’administration depuis son icône sur l’écran d’accueil de ton iPhone.')
      }
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') throw new Error('Autorise les notifications dans les réglages de ton iPhone.')
      await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      const ready = await navigator.serviceWorker.ready
      const keyResponse = await fetch('/api/push-config', { headers: { Authorization: 'Bearer ' + token } })
      if (!keyResponse.ok) { const detail = await keyResponse.text().catch(() => ''); throw new Error('Configuration des notifications : erreur HTTP ' + keyResponse.status + (detail ? ' — ' + detail.slice(0, 140) : '') + '. Si erreur 401, déconnecte-toi puis reconnecte-toi.') }
      const { publicKey } = await keyResponse.json()
      if (!publicKey) throw new Error('Clé de notifications manquante.')
      const bytes = Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(publicKey.length / 4) * 4, '=')), c => c.charCodeAt(0))
      let subscription = await ready.pushManager.getSubscription()
      if (subscription) {
        const check = await fetch('/api/push-subscribe', {
          method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...subscription.toJSON(), action: 'status' }),
        })
        if (!check.ok) throw new Error('Vérification des notifications indisponible.')
        const state = await check.json()
        if (state.expired) {
          if (!window.confirm('Renouveler les notifications de cet appareil ? Si tu utilises aussi les alertes du Café ou du Chat, réactive-les ensuite depuis ces espaces.')) return
          if (!await subscription.unsubscribe()) throw new Error('Impossible de renouveler les notifications.')
          subscription = null
        }
      }
      subscription ??= await ready.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes })
      const save = await fetch('/api/push-subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify(subscription.toJSON()),
      })
      if (!save.ok) { const detail = await save.json().catch(() => null) as { error?: string; message?: string } | null; throw new Error('Enregistrement iPhone : erreur HTTP ' + save.status + (detail?.error ? ' — ' + detail.error : '') + '.') }
      setPushEnabled(true)
      setPushStatus('Notifications activées sur cet iPhone 💌')

    } catch (error) {
      setPushStatus(error instanceof Error ? error.message : 'Activation impossible.')
    } finally { setPushBusy(false) }
  }

  const pendingCount = courriers.length + reponses.length + (plumeCount ?? 0)
  const unansweredCount = publishedCourriers.filter(item => !answeredIds.includes(item.id)).length
  const priorityCount = pendingCount + unansweredCount
  function jumpTo(id: string) { document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }

  useEffect(() => {
    document.title = pendingCount > 0
      ? `(${pendingCount}) Modération — Les Courriers du Cœur`
      : 'Modération — Les Courriers du Cœur'

    return () => {
      document.title = 'Les Courriers du Cœur'
    }
  }, [pendingCount])

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setStatus('')
    setLoading(true)
    try {
      const response = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: { apikey: supabaseKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      })
      const data = await response.json()
      if (!response.ok || !data.access_token) throw new Error('Identifiants incorrects ou compte non autorisé.')
      setPassword('')
      const stage = adminTokenStage(data.access_token)
      if (stage === 'login') throw new Error('Session non valide. Reconnecte-toi.')
      acceptSession(data.access_token)
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Connexion impossible.')
    } finally {
      setLoading(false)
    }
  }

  async function loadModeration(accessToken: string, silent = false) {
    if (!silent) {
      setLoading(true)
      setStatus('')
    }
    setLoadError(false)
    try {
      const headers = { apikey: supabaseKey, Authorization: `Bearer ${accessToken}` }

      const courriersResponse = await moderationFetch(accessToken,'letters')
      if (!courriersResponse.ok) {
        const detail = await courriersResponse.text()
        throw new Error(`Courriers : ${courriersResponse.status} ${detail}`)
      }
      const { courriers: allCourriers } = await courriersResponse.json()
      if (!Array.isArray(allCourriers)) throw new Error('Liste des courriers indisponible.')
      const waiting = allCourriers.filter((item: Courrier) => item.statut === 'en_attente' && item.valide !== true)
      setCourriers(waiting.filter((item: Courrier) => !item.consent_review))
      setHeldCourriers(waiting.filter((item: Courrier) => item.consent_review))
      setPublishedCourriers(allCourriers.filter((item: Courrier) => item.statut === 'valide' || item.valide === true).sort((a: Courrier, b: Courrier) => b.created_at.localeCompare(a.created_at)))

      const reponsesResponse = await fetch(
        `${supabaseUrl}/rest/v1/reponses?select=id,courrier_id,created_at,pseudo,message,est_admin,statut&statut=eq.en_attente&order=created_at.asc`,
        { headers },
      )
      if (!reponsesResponse.ok) throw new Error(`Réponses : ${reponsesResponse.status}`)
      setReponses(await reponsesResponse.json())

      const officialRepliesResponse = await fetch(
        `${supabaseUrl}/rest/v1/reponses?select=id,courrier_id,created_at,pseudo,message,est_admin,statut&est_admin=eq.true&statut=eq.valide&order=created_at.asc&limit=1000`,
        { headers },
      )
      if (!officialRepliesResponse.ok) throw new Error('Impossible de vérifier les réponses officielles.')
      const officialReplies: Array<{ courrier_id: number }> = await officialRepliesResponse.json()
      setOfficialReplies(officialReplies as Reponse[])
      setAnsweredIds([...new Set(officialReplies.map((reply) => reply.courrier_id))])
      setLastUpdated(new Date())
    } catch (error) {
      setLoadError(true)
      setCourriers([])
      setHeldCourriers([])
      setPublishedCourriers([])
      setAnsweredIds([])
      setOfficialReplies([])
      setReponses([])
      const message = error instanceof Error ? error.message : 'Erreur de chargement.'
      if (/401|JWT|token|unauthorized/i.test(message)) {
        localStorage.removeItem('cdc_admin_token')
        setToken('')
        setStatus('Votre session administrateur a expiré. Reconnectez-vous.')
      } else {
        setStatus('Impossible de charger la modération. Vérifiez la connexion et réessayez.')
      }
    } finally {
      if (!silent) setLoading(false)
    }
  }

  async function moderateCourrier(id: number, action: 'valide' | 'refuse') {
    if (!token) return
    setLoading(true)
    setStatus('')
    try {
      const response = await moderationFetch(token,'letter_decision',{id,action})
      if (!response.ok) {
        const detail = await response.json().catch(() => null) as { error?: string; message?: string } | null
        throw new Error(detail?.message || detail?.error || 'La modification a été refusée. Réessaie après actualisation.')
      }
      setCourriers((items) => items.filter((item) => item.id !== id))
      if (action === 'valide') {
        setPublishedCourriers((items) => {
          const item = courriers.find((letter) => letter.id === id)
          return item ? [{ ...item, valide: true, statut: 'valide' }, ...items] : items
        })
      }
      setStatus(action === 'valide' ? 'Courrier validé.' : 'Courrier refusé.')
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Erreur pendant la modération.')
    } finally {
      setLoading(false)
    }
  }

  async function moderateReponse(id: number, action: 'valide' | 'refuse') {
    if (!token) return
    setLoading(true)
    setStatus('')
    try {
      const response = await fetch(`${supabaseUrl}/rest/v1/reponses?id=eq.${id}`, {
        method: 'PATCH',
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        },
        body: JSON.stringify({ statut: action }),
      })
      if (!response.ok) throw new Error('La modification a été refusée.')
      setReponses((items) => items.filter((item) => item.id !== id))
      setStatus(action === 'valide' ? 'Réponse validée.' : 'Réponse refusée.')
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Erreur pendant la modération.')
    } finally {
      setLoading(false)
    }
  }

  async function sendAdminReply(event: FormEvent<HTMLFormElement>, courrierId: number) {
    event.preventDefault()
    if (!token || !adminReply.trim()) return
    setLoading(true)
    setStatus('')
    try {
      const response = await fetch(`${supabaseUrl}/rest/v1/reponses`, {
        method: 'POST',
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        },
        body: JSON.stringify({
          courrier_id: courrierId,
          pseudo: 'Les Courriers du Cœur',
          message: adminReply.trim(),
          statut: 'valide',
          est_admin: true,
        }),
      })
      if (!response.ok) throw new Error('Votre réponse n’a pas pu être publiée.')
      setAdminReply('')
      setAdminReplyTo(null)
      setAnsweredIds((ids) => ids.includes(courrierId) ? ids : [...ids, courrierId])
      setStatus('Votre réponse a été publiée avec la signature Les Courriers du Cœur.')
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Erreur pendant la publication.')
    } finally {
      setLoading(false)
    }
  }

  async function removeOfficialReply(reply: Reponse) {
    if (!token || !window.confirm('Supprimer cette réponse ?')) return
    setLoading(true)
    try {
      const response = await fetch('/api/admin-delete-reply?id=' + reply.id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + token } })
      if (!response.ok) throw new Error('Suppression impossible')
      const remaining = officialReplies.filter((item) => item.id !== reply.id)
      setOfficialReplies(remaining)
      setAnsweredIds([...new Set(remaining.map((item) => item.courrier_id))])
      setStatus('Réponse supprimée.')
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Erreur.')
    } finally {
      setLoading(false)
    }
  }

  function logout() {
    localStorage.removeItem('cdc_admin_token')
    setToken('')
    setCourriers([])
    setHeldCourriers([])
    setPublishedCourriers([])
    setAnsweredIds([])
    setReponses([])
    setStatus('')
  }

  function acceptSession(next: string) {
    if (adminTokenStage(next) !== 'verified') return
    localStorage.setItem('cdc_admin_token', next)
    setToken(next)
  }

  if (!token) {
    return (
      <main className="moderation-shell">
        <section className="moderation-login">
          <div className="moderation-icon"><ShieldCheck /></div>
          <p className="script-label">Espace privé</p>
          <h1>Modération</h1>
          <p className="moderation-copy">Connexion réservée à l’administration des Courriers du Cœur.</p>
          <form onSubmit={login} className="moderation-form">
            <label><span>Adresse e-mail</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required /></label>
            <label><span>Mot de passe</span><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></label>
            <button className="button button-primary moderation-submit" type="submit" disabled={loading}>{loading ? 'Connexion…' : 'Se connecter'}</button>
          </form>
          {status && <p className="form-status form-error">{status}</p>}
        </section>
      </main>
    )
  }

  if (chatMode) {
    return (
      <main className="moderation-shell">
        <section className="moderation-panel">
          <div className="heart-chat-admin-nav">
            <a className="button button-secondary" href="/moderation">← Modération</a>
            <button className="button button-secondary" type="button" onClick={logout}><LogOut size={17} /> Déconnexion</button>
          </div>
          <HeartChat key={token} adminToken={token} />
        </section>
      </main>
    )
  }

  return (
    <main className="moderation-shell">
      <section className="moderation-panel">
        <div className="moderation-topbar">
          <div><p className="script-label">Espace privé</p><h1>Modération</h1></div>
          <button className="button button-secondary" type="button" onClick={logout}><LogOut size={17} /> Déconnexion</button>
        </div>

        {status && <p className="form-status form-success">{status}</p>}
        {heartChatEnabled && <a className="heart-chat-admin-entry" href="/moderation?section=chat">
          <MessageCircle size={28} aria-hidden="true" />
          <span><strong>Le Chat du Cœur</strong><small>Lire les messages privés et y répondre</small></span>
          <span aria-hidden="true">→</span>
        </a>}

        <section aria-label="À traiter en priorité" style={{margin:'14px 0 24px',padding:'clamp(18px,4vw,28px)',border:'1px solid #e8d5c7',borderRadius:18,background:'#fffaf5'}}>
          <p className="script-label" style={{marginBottom:8}}>Ton coup d'œil du jour</p>
          <h2 style={{fontSize:'clamp(24px,5vw,34px)',lineHeight:1.2,margin:'0 0 12px',color:'#69483d'}}>{loadError ? 'Chargement impossible' : !lastUpdated ? 'Vérification en cours…' : plumeCount === null ? 'Vérification des Plumes…' : priorityCount === 0 ? 'Tout est à jour 💗' : priorityCount + ' action' + (priorityCount > 1 ? 's' : '') + ' à faire 💌'}</h2>
          {!loadError && lastUpdated && <p style={{fontSize:14,margin:'0 0 16px',color:'#765e54'}}>{unansweredCount} courrier(s) à répondre · {courriers.length} courrier(s) à valider · {reponses.length} réponse(s) à valider · {plumeCount === null ? 'Commentaires des Plumes à vérifier' : `${plumeCount} commentaire(s) de Plume à valider`}</p>}
          {!loadError && heldCourriers.length > 0 && <p style={{fontSize:14,margin:'0 0 16px',color:'#765e54'}}>{heldCourriers.length} ancien(s) courrier(s) conservé(s) hors publication, non compté(s) dans les actions à faire.</p>}
          {loadError && <p>Impossible de vérifier les demandes pour le moment. Réessaie avec « Actualiser ».</p>}
          <div style={{display:'flex',gap:9,flexWrap:'wrap'}}>
            {unansweredCount > 0 && <button className="button button-primary" type="button" onClick={() => { setReplyFilter('unanswered'); jumpTo('admin-courriers-a-repondre') }}>💌 Répondre ({unansweredCount})</button>}
            {courriers.length > 0 && <button className="button button-secondary" type="button" onClick={() => jumpTo('admin-courriers-a-valider')}>Valider les courriers ({courriers.length})</button>}
            {reponses.length > 0 && <button className="button button-secondary" type="button" onClick={() => jumpTo('admin-reponses-a-valider')}>Valider les réponses ({reponses.length})</button>}
            {(plumeCount ?? 0) > 0 && <button className="button button-secondary" type="button" onClick={() => jumpTo('admin-plume-comments')}>Valider les commentaires ({plumeCount})</button>}
            <button className="button button-secondary" type="button" disabled={loading} onClick={() => { void loadModeration(token); setPlumeRefresh(n => n+1) }}>{loading ? 'Actualisation…' : '↻ Actualiser'}</button>
          </div>
        </section>


        <AdminCafe key={token} token={token} />

        <section aria-label="Notifications administrateur" style={{margin:'0 0 24px',padding:20,border:'1px solid #e8d5c7',borderRadius:18}}>
          <h2 style={{fontSize:22,margin:'0 0 8px'}}>🔔 Alertes de modération</h2>
          <p className="moderation-copy">Reçois une alerte pour les courriers, leurs réponses, les commentaires des Plumes et les messages du Café à valider.</p>
          <button className="button button-secondary" type="button" onClick={() => void enablePush()} disabled={pushBusy}>{pushEnabled ? '✓ Réenregistrer les notifications' : 'Activer les notifications sur cet iPhone'}</button>
          {pushEnabled && <button className="button button-secondary" type="button" onClick={async () => {
            try {
              const worker = await navigator.serviceWorker.ready
              await worker.showNotification('Les Courriers du Cœur', {body: 'Essai de notification sur cet appareil.', tag: 'test-local'})
              setPushStatus('Notification de test demandée sur cet appareil.')
            } catch { setPushStatus('Cet appareil a refusé la notification de test.') }
          }}>Tester l’affichage sur cet appareil</button>}
          {pushStatus && <p role="status" style={{marginTop:10}}>{pushStatus}</p>}
        </section>

        <AdminStats token={token} />

        <AdminPlumes token={token} onCount={setPlumeCount} refreshKey={plumeRefresh} />


        <div id="admin-courriers-a-valider" className="moderation-section-heading">
          <h2>Courriers en attente</h2>
          <span>{courriers.length}</span>
        </div>

        {!loadError && courriers.length === 0 ? (
          <div className="moderation-empty"><ShieldCheck size={30} /><strong>Aucun courrier en attente.</strong><span>Tout est à jour.</span></div>
        ) : (
          <div className="moderation-list">
            {courriers.map((courrier) => (
              <article className="moderation-card" key={courrier.id}>
                <div className="moderation-meta"><span>{courrier.pseudo}</span><span>{courrier.categorie}</span><time>{new Date(courrier.created_at).toLocaleString('fr-FR')}</time></div>
                <p className="moderation-message">{courrier.message}</p>
                {courrierPhotosEnabled && courrier.photo_jointe && <CourrierPhoto key={token} id={courrier.id} token={token} admin />}
                <div className="moderation-actions">
                  <button className="button moderation-approve" type="button" onClick={() => moderateCourrier(courrier.id, 'valide')} disabled={loading || courrier.consent_review}><Check size={17} /> Valider</button>
                  <button className="button moderation-reject" type="button" onClick={() => moderateCourrier(courrier.id, 'refuse')} disabled={loading || courrier.consent_review}><X size={17} /> Refuser</button>
                </div>
              </article>
            ))}
          </div>
        )}

        {heldCourriers.length > 0 && !loadError && (
          <details style={{margin:'24px 0',padding:20,border:'1px solid #e8d5c7',borderRadius:18,background:'#fffaf5'}}>
            <summary style={{cursor:'pointer',fontSize:18,fontWeight:600}}>Anciens courriers conservés hors publication ({heldCourriers.length})</summary>
            <p className="moderation-copy" style={{marginTop:12}}>Ces courriers ne sont pas de nouvelles demandes. Ils restent conservés, mais ne peuvent pas être publiés tant que le consentement de leur auteur n’a pas été vérifié.</p>
            <div className="moderation-list">
              {heldCourriers.map(courrier => (
                <article className="moderation-card" key={courrier.id}>
                  <div className="moderation-meta"><span>{courrier.pseudo}</span><span>{courrier.categorie}</span><time>{new Date(courrier.created_at).toLocaleString('fr-FR')}</time></div>
                  <p className="moderation-message">{courrier.message}</p>
                  <p role="note">Publication suspendue — consentement à vérifier.</p>
                </article>
              ))}
            </div>
          </details>
        )}

        <div id="admin-reponses-a-valider" className="moderation-section-heading moderation-replies-heading">
          <h2>Réponses en attente</h2>
          <span>{reponses.length}</span>
        </div>

        {!loadError && reponses.length === 0 ? (
          <div className="moderation-empty moderation-empty-small"><MessageCircle size={28} /><strong>Aucune réponse en attente.</strong></div>
        ) : (
          <div className="moderation-list">
            {reponses.map((reponse) => (
              <article className="moderation-card" key={reponse.id}>
                <div className="moderation-meta"><span>{reponse.pseudo}</span><span>Réponse au courrier n°{reponse.courrier_id}</span><time>{new Date(reponse.created_at).toLocaleString('fr-FR')}</time></div>
                <p className="moderation-message">{reponse.message}</p>
                <div className="moderation-actions">
                  <button className="button moderation-approve" type="button" onClick={() => moderateReponse(reponse.id, 'valide')} disabled={loading}><Check size={17} /> Valider</button>
                  <button className="button moderation-reject" type="button" onClick={() => moderateReponse(reponse.id, 'refuse')} disabled={loading}><X size={17} /> Refuser</button>
                </div>
              </article>
            ))}
          </div>
        )}

        <div className="moderation-section-heading moderation-replies-heading">
          <h2>Tous les courriers publiés</h2>
          <span>{publishedCourriers.length}</span>
        </div>
        <p className="moderation-copy">Retrouve ici tous les courriers, même les anciens. Réponds directement au nom des Courriers du Cœur, sans utiliser ton profil personnel ni chercher de numéro.</p>

        <div id="admin-courriers-a-repondre" className="moderation-actions" style={{marginBottom: 18, flexWrap: 'wrap',scrollMarginTop:100}}>
          <button type="button" className={replyFilter === 'all' ? 'button button-primary' : 'button button-secondary'} onClick={() => setReplyFilter('all')}>Tous ({publishedCourriers.length})</button>
          <button type="button" className={replyFilter === 'unanswered' ? 'button button-primary' : 'button button-secondary'} onClick={() => setReplyFilter('unanswered')}>À répondre ({publishedCourriers.filter((letter) => !answeredIds.includes(letter.id)).length})</button>
          <button type="button" className={replyFilter === 'answered' ? 'button button-primary' : 'button button-secondary'} onClick={() => setReplyFilter('answered')}>Déjà répondus ({publishedCourriers.filter((letter) => answeredIds.includes(letter.id)).length})</button>
        </div>

        {loadError ? (
          <p className="moderation-copy">Impossible de charger les courriers publiés pour le moment.</p>
        ) : publishedCourriers.length === 0 ? (
          <div className="moderation-empty moderation-empty-small"><MessageCircle size={28} /><strong>Aucun courrier publié pour le moment.</strong></div>
        ) : (
          <div className="moderation-list">
            {publishedCourriers.filter((courrier) => replyFilter === 'all' || (replyFilter === 'answered' ? answeredIds.includes(courrier.id) : !answeredIds.includes(courrier.id))).map((courrier) => (
              <article className="moderation-card" key={courrier.id}>
                <div className="moderation-meta">
                  <span>{courrier.pseudo}</span>
                  <span>{courrier.categorie}</span>
                  <strong style={{color: answeredIds.includes(courrier.id) ? '#47785b' : '#aa6949'}}>{answeredIds.includes(courrier.id) ? '✓ Réponse officielle publiée' : '● En attente de ta réponse'}</strong>
                  <time>{new Date(courrier.created_at).toLocaleDateString('fr-FR')}</time>
                </div>
                <p className="moderation-message">{courrier.message}</p>
                {courrierPhotosEnabled && courrier.photo_jointe && <CourrierPhoto key={token} id={courrier.id} token={token} admin />}
                {officialReplies.filter((reply) => reply.courrier_id === courrier.id).map((reply) => (
                  <div key={reply.id}>
                    <strong>Les Courriers du Cœur — {new Date(reply.created_at).toLocaleDateString('fr-FR')}</strong>
                    <p>{reply.message}</p>
                    <button type="button" disabled={loading} onClick={() => removeOfficialReply(reply)}>Supprimer cette réponse</button>
                  </div>
                ))}
                <div className="moderation-actions">
                  <button
                    className="button button-primary"
                    type="button"
                    disabled={loading}
                    aria-expanded={adminReplyTo === courrier.id}
                    onClick={() => {
                      setAdminReplyTo(adminReplyTo === courrier.id ? null : courrier.id)
                      setAdminReply('')
                      setStatus('')
                    }}
                  >
                    <MessageCircle size={17} /> {adminReplyTo === courrier.id ? 'Fermer la réponse' : 'Répondre à ce courrier'}
                  </button>
                </div>
                {adminReplyTo === courrier.id && (
                  <form className="moderation-admin-replies" onSubmit={(event) => sendAdminReply(event, courrier.id)}>
                    <label>
                      <span>Ta réponse à {courrier.pseudo}</span>
                      <textarea
                        rows={5}
                        value={adminReply}
                        onChange={(event) => setAdminReply(event.target.value)}
                        placeholder="Écris ta réponse…"
                        maxLength={20000}
                        required
                      />
                    </label>
                    <button className="button button-primary" type="submit" disabled={loading || !adminReply.trim()}>
                      <Send size={16} /> {loading ? 'Publication…' : 'Publier ma réponse'}
                    </button>
                  </form>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  )
}
