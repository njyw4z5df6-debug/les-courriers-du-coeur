import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Bell, LogOut, UserRound } from 'lucide-react'
import { saveAudiencePreference } from '../lib/audienceMeasurement'
import { saveAdsPreference } from '../lib/googleAdsRelay'
import { CONTACT_EMAIL } from '../config/site'
import { relayConfirmedSignup, rememberAdsSignup, consumeAdsSignup, clearAdsArrival } from '../lib/googleAdsRelay'
import { track } from '../lib/consentedAnalytics'
import { consumePaidSignup, clearPaidArrival, consumePaidArrivalForConfirmation } from '../lib/paidSignupAnalytics'
import { clearPendingPaidSignup, consumeConfirmedPaidSignup, rememberPendingPaidSignup } from '../lib/pendingPaidSignup'
import { letterIdFromHash, letterHomePath, rememberLetterReturn, pendingLetterReturn, clearLetterReturn } from '../lib/letterReturn'
import { clearUserSession, getFreshUserSession, getUserSession, saveUserSession } from '../lib/userAuth'
import { CafeSettings } from '../components/CafeSettings'
import { subscribeMemberToPush, unsubscribeMemberFromPush } from '../lib/pushNotifications'

type Mode = 'login' | 'signup'

export function AccountPage() {
  const params = new URLSearchParams(window.location.search)
  const destination = params.get('retour')
  const [returnLetterId, setReturnLetterId] = useState(() => destination === 'courrier' ? letterIdFromHash(window.location.hash) : !destination ? pendingLetterReturn() : null)
  const returnToWrite = destination === 'ecrire'
  const returnToCafe = destination === 'cafe'
  const returnToCards = destination === 'cartes'
  const returnPath = returnLetterId ? letterHomePath(returnLetterId) : returnToCards ? '/cartes-de-l-avenir' : returnToCafe ? '/cafe-du-coeur?cafe=ouvrir' : returnToWrite ? '/ecrire' : null
  const [mode, setMode] = useState<Mode>(() => params.get('mode') === 'inscription' && (!destination || returnToWrite || returnLetterId) ? 'signup' : 'login')
  const [email, setEmail] = useState('')
  const [pseudo, setPseudo] = useState('')
  const [signupAge, setSignupAge] = useState('')
  const [password, setPassword] = useState('')
  const [status, setStatus] = useState('')
  const [loading, setLoading] = useState(false)
  const [session, setSession] = useState(getUserSession())
  const [avatar, setAvatar] = useState(getUserSession()?.avatar || 'fleur')
  const [newPseudo, setNewPseudo] = useState('')
  const [savingPseudo, setSavingPseudo] = useState(false)
  const [canChangePseudo, setCanChangePseudo] = useState(false)
  const [pseudoStatus, setPseudoStatus] = useState('')
  const [pseudoCheckFailed, setPseudoCheckFailed] = useState(false)
  const [pseudoCheck, setPseudoCheck] = useState(0)
  const [noticePrefs, setNoticePrefs] = useState({ plume: false, courriers: false, email: false, push: false, repliesEmail: false })

  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
  const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY

  useEffect(() => {
    const sync = () => setSession(getUserSession())
    window.addEventListener('cdc-auth-changed', sync)
    return () => window.removeEventListener('cdc-auth-changed', sync)
  }, [])

  useEffect(() => {
    let active = true
    if (!session) { setCanChangePseudo(false); setPseudoCheckFailed(false); setPseudoStatus(''); return }
    setCanChangePseudo(false)
    setPseudoCheckFailed(false)
    getFreshUserSession().then(async fresh => {
      if (!active) return
      if (!fresh) throw new Error('Session expirée')
      const response = await fetch('/api/admin-courriers', { cache: 'no-store', headers: { Authorization: 'Bearer ' + fresh.accessToken, 'x-member-pseudonym': '1' } })
      if (!active || getUserSession()?.accessToken !== fresh.accessToken) return
      if (response.status === 403) return
      if (!response.ok) throw new Error('Vérification indisponible')
      const result = await response.json()
      const current = getUserSession()
      if (!active || !current || current.accessToken !== fresh.accessToken) return
      if (result.allowed !== true) throw new Error('Vérification indisponible')
      setCanChangePseudo(true)
      if (typeof result.pseudo === 'string' && result.pseudo && current.pseudo !== result.pseudo) {
        saveUserSession({ ...current, pseudo: result.pseudo })
      }
    }).catch(() => { if (active) setPseudoCheckFailed(true) })
    return () => { active = false }
  }, [session?.accessToken, pseudoCheck])

  async function changePseudo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!session || !canChangePseudo || savingPseudo) return
    const proposed = newPseudo.trim()
    if (proposed.length < 2 || proposed.length > 40 || /[\r\n<>]/.test(proposed)) { setPseudoStatus('Choisissez un pseudonyme valide de 2 à 40 caractères.'); return }
    setSavingPseudo(true)
    setPseudoStatus('')
    try {
      const fresh = await getFreshUserSession()
      if (!fresh) throw new Error('Reconnectez-vous avant de modifier votre pseudonyme.')
      const response = await fetch('/api/admin-courriers', { method: 'POST', cache: 'no-store', headers: { Authorization: 'Bearer ' + fresh.accessToken, 'Content-Type': 'application/json', 'x-member-pseudonym': '1' }, body: JSON.stringify({ pseudo: proposed }) })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.error || 'Modification impossible.')
      if (result.pseudo !== proposed) throw new Error('Le nouveau pseudonyme n’a pas été confirmé. Réessayez.')
      const current = getUserSession()
      if (!current || current.accessToken !== fresh.accessToken) {
        if (current?.email === fresh.email) setPseudoCheck(value => value + 1)
        return
      }
      saveUserSession({ ...current, pseudo: result.pseudo })
      setNewPseudo('')
      setPseudoStatus('Votre nouveau pseudonyme est enregistré. Il sera utilisé pour vos prochaines publications. Les anciennes signatures restent inchangées.')
    } catch (error) { setPseudoStatus(error instanceof Error ? error.message : 'Modification impossible.') }
    finally { setSavingPseudo(false) }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setStatus('')
    if (mode === 'signup' && !['15_17','18_plus'].includes(signupAge)) { setStatus('Vous devez avoir au moins 15 ans pour créer un compte.'); return }
    if (mode === 'signup' && signupAge !== '18_plus') { saveAudiencePreference('refused'); saveAdsPreference('refused'); window.dispatchEvent(new Event('cdc-audience-changed')); clearPaidArrival(); clearAdsArrival() }
    setLoading(true)
    if (mode === 'signup' && signupAge === '18_plus') track('compte_tentative', { mode, origine: returnToWrite || returnLetterId ? 'courrier' : 'direct' })

    try {
      if (mode === 'signup') {
        clearPendingPaidSignup()
        const startedAt = Date.now()
        const response = await fetch(`${supabaseUrl}/auth/v1/signup`, {
          method: 'POST',
          headers: { apikey: supabaseKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: email.trim(),
            password,
            data: { pseudo: pseudo.trim(), age_band: signupAge },
          }),
        })
        const data = await response.json()
        if (!response.ok) throw new Error(data?.msg || data?.error_description || 'Inscription impossible.')

        if (data.access_token && data.user) {
          saveUserSession({
            accessToken: data.access_token,
            refreshToken: data.refresh_token,
            pseudo: data.user.user_metadata?.pseudo || pseudo.trim(),
            email: data.user.email || email.trim(),
            avatar: data.user.user_metadata?.avatar || 'fleur',
            createdAt: data.user.created_at,
          })
          setSession(getUserSession())
          const paidArrival = consumePaidSignup(!returnPath)
          const createdAt = Date.parse(data.user.created_at || '')
          const claimedNewUser = Number.isFinite(createdAt) && createdAt >= startedAt - 1000 && createdAt <= Date.now() 
          track('compte_inscription_reussie', { origine: paidArrival && claimedNewUser ? 'google_ads' : returnToWrite || returnLetterId ? 'courrier' : 'direct' })
          if (!returnPath && claimedNewUser && await relayConfirmedSignup(data.access_token, startedAt)) return
          if (returnPath) { clearAdsArrival(); clearLetterReturn(); window.location.assign(returnPath); return }
          setStatus('Votre compte est créé et vous êtes connecté·e.')
        } else {
          if (consumePaidArrivalForConfirmation(!returnPath)) {
            await rememberPendingPaidSignup(data.user ?? data, startedAt)
          }
          if (!returnPath) await rememberAdsSignup(data.user ?? data, startedAt)
          track('compte_inscription_confirmation_requise')
          if (returnLetterId) rememberLetterReturn(returnLetterId)
          setStatus(returnLetterId ? 'Inscription enregistrée. Si un e-mail de confirmation vous est envoyé, confirmez votre compte puis connectez-vous ici pour retrouver le courrier.' : 'Inscription enregistrée. Si vous recevez un e-mail de confirmation, confirmez votre adresse puis reconnectez-vous ici.')
          setMode('login')
        }
      } else {
        const response = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
          method: 'POST',
          headers: { apikey: supabaseKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: email.trim(), password }),
        })
        const data = await response.json()
        if (!response.ok || !data.access_token) throw new Error('E-mail ou mot de passe incorrect.')

        const savedPseudo = data.user?.user_metadata?.pseudo
        if (!savedPseudo) throw new Error('Aucun pseudonyme n’est associé à ce compte.')

        saveUserSession({
          accessToken: data.access_token,
          refreshToken: data.refresh_token,
          pseudo: savedPseudo,
          email: data.user?.email || email.trim(),
          avatar: data.user?.user_metadata?.avatar || 'fleur',
          createdAt: data.user?.created_at,
        })
        setSession(getUserSession())
        clearPaidArrival()
        const adult = await getDeclaredAge(data.access_token) === '18_plus'
        if (!adult) { saveAudiencePreference('refused'); saveAdsPreference('refused'); window.dispatchEvent(new Event('cdc-audience-changed')); clearPendingPaidSignup(); clearAdsArrival() }
        if (returnPath || !adult) clearPendingPaidSignup()
        else if (await consumeConfirmedPaidSignup(data.user)) {
          track('compte_inscription_reussie', { origine: 'google_ads' })
        }
        if (!returnPath && adult) {
          const adsStarted = await consumeAdsSignup(data.user)
          if (adsStarted && await relayConfirmedSignup(data.access_token, adsStarted)) return
        } else clearAdsArrival()
        if (adult) track('compte_connexion_reussie', { origine: returnToWrite || returnLetterId ? 'courrier' : 'direct' })
        if (returnPath) { clearLetterReturn(); window.location.assign(returnPath); return }
        setStatus('Connexion réussie.')
      }

      setPassword('')
    } catch (error) {
      if (mode === 'signup' && signupAge === '18_plus') track('compte_echec', { mode })
      setStatus(error instanceof Error ? error.message : 'Une erreur est survenue.')
    } finally {
      setLoading(false)
    }
  }

  const avatars = [
    ['fleur','❀'],['soleil','☼'],['lune','☾'],['plume','✦'],
    ['coeur','♡'],['olivier','❧'],['papillon','𓆩♡𓆪'],['lettre','✉'],
    ['etoile','✧'],['marguerite','✿'],['branche','⌇'],['constellation','⋆']
  ]

  async function chooseAvatar(nextAvatar: string) {
    if (!session) return
    setAvatar(nextAvatar)
    const nextSession = { ...session, avatar: nextAvatar }
    saveUserSession(nextSession)
    setSession(nextSession)
    try {
      await fetch(`${supabaseUrl}/auth/v1/user`, {
        method: 'PUT',
        headers: { apikey: supabaseKey, Authorization: 'Bearer ' + session.accessToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: { avatar: nextAvatar } }),
      })
      setStatus('Votre avatar a bien été enregistré.')
    } catch {
      setStatus('Avatar enregistré sur cet appareil.')
    }
  }

  useEffect(() => {
    if (!session) return
    let active = true
    const refresh = () => { void getFreshUserSession().then(fresh => fresh ? fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: supabaseKey, Authorization: 'Bearer ' + fresh.accessToken },
    }) : null).then(r => r?.ok ? r.json() : null).then(user => {
      const saved = user?.user_metadata?.notifications
      if (active && saved) setNoticePrefs({
        plume: saved.plume === true, courriers: saved.courriers === true, email: saved.email === true, push: saved.push === true, repliesEmail: saved.repliesEmail === true,
      })
    }).catch(() => {}) }
    refresh()
    window.addEventListener('cdc-notification-preferences-changed', refresh)
    return () => { active = false; window.removeEventListener('cdc-notification-preferences-changed', refresh) }
  }, [session?.accessToken, supabaseUrl, supabaseKey])

  async function activatePush() {
    try {
      await subscribeMemberToPush()
      setStatus('Cet appareil est inscrit aux notifications push.')
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Impossible d’activer les notifications push.')
    }
  }

  async function updateNoticePref(key: 'plume' | 'courriers' | 'email' | 'push' | 'repliesEmail', enabled: boolean) {
    if (!session) return
    const next = { ...noticePrefs, [key]: enabled }
    setNoticePrefs(next)
    try {
      if (key === 'push' && !enabled) await unsubscribeMemberFromPush()
      const fresh = await getFreshUserSession()
      if (!fresh) throw new Error('Session expirée')
      const response = await fetch(`${supabaseUrl}/auth/v1/user`, {
        method: 'PUT',
        headers: { apikey: supabaseKey, Authorization: 'Bearer ' + fresh.accessToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: { notifications: next } }),
      })
      if (!response.ok) throw new Error('Enregistrement impossible')
      setStatus('Vos préférences ont été enregistrées.')
    } catch {
      setNoticePrefs(noticePrefs)
      setStatus('Impossible de sauvegarder vos préférences. Réessayez.')
    }
  }

  function logout() {
    clearLetterReturn()
    clearUserSession()
    setSession(null)
    setStatus('Vous êtes déconnecté·e.')
  }

  if (session) {
    return (
      <main className="account-shell">
        <section className="account-card account-connected">
          <div className="account-icon"><span>{avatars.find(([name]) => name === avatar)?.[1] || '❀'}</span> </div>
          <p className="script-label">Votre espace</p>
          <h1>Bonjour {session.pseudo}</h1>
          <p>Votre pseudonyme actuel sera utilisé pour vos prochaines publications et réponses personnelles. Vos anciennes signatures restent inchangées.</p>
          {canChangePseudo && <form className="account-form" onSubmit={changePseudo} style={{maxWidth:520, margin:"20px auto"}}><label><span>Changer mon pseudonyme d’abonnée</span><input value={newPseudo} onChange={e => setNewPseudo(e.target.value)} minLength={2} maxLength={40} placeholder="Votre nouveau pseudonyme" required /><small>Réservé à votre profil personnel. Les réponses officielles des Courriers du Cœur ne changent pas.</small></label><button className="button button-secondary" type="submit" disabled={savingPseudo || newPseudo.trim().length < 2}>{savingPseudo ? "Enregistrement…" : "Enregistrer mon pseudonyme"}</button>{pseudoStatus && <p className="account-status" role="status" aria-live="polite">{pseudoStatus}</p>}</form>}
          {pseudoCheckFailed && <p className="account-status" role="status">Impossible de vérifier le changement de pseudonyme. <button type="button" className="button button-secondary" onClick={() => setPseudoCheck(value => value + 1)}>Réessayer</button></p>}
          <div className="avatar-picker">
            <div className="avatar-picker-title"><span>Votre avatar</span><small>Choisissez votre petite signature visuelle</small></div>
            <div className="avatar-options">
              {avatars.map(([name, symbol]) => (
                <button key={name} type="button" className={avatar === name ? 'avatar-option is-selected' : 'avatar-option'} onClick={() => chooseAvatar(name)} aria-label={'Choisir l’avatar ' + name}>
                  <span>{symbol}</span>
                </button>
              ))}
            </div>
            {status && <p className="account-status">{status}</p>}
          </div>
          <div id="notifications" style={{scrollMarginTop:100, maxWidth: 620, width: '100%', margin: '22px auto', padding: '22px', borderRadius: 16, background: '#fffaf4', border: '1px solid #e9d8c2', textAlign: 'left'}}>
            <h2 style={{display: 'flex', alignItems: 'center', gap: 9, fontSize: 22, margin: '0 0 8px'}}><Bell size={20} /> Mes notifications</h2>
            <p style={{fontSize: 13, lineHeight: 1.6, marginBottom: 16}}>Choisissez les nouvelles qui vous intéressent et votre mode de réception.</p>
            {([
              ['plume', 'La plume du jour'],
              ['courriers', 'Nouveaux courriers publiés'],
              ['push', 'Recevoir des notifications push sur mon appareil'],
              ['email', 'Recevoir ces nouvelles par e-mail'],
              ['repliesEmail', 'Recevoir un e-mail lorsqu’une réponse à mon courrier est publiée'],
            ] as const).map(([key, label]) => (
              <label key={key} style={{display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', cursor: 'pointer', fontSize: 14}}>
                <input type="checkbox" checked={noticePrefs[key]} onChange={event => updateNoticePref(key, event.target.checked)} style={{width: 18, height: 18}} />
                <span>{label}</span>
              </label>
            ))}
            {noticePrefs.push && <button type="button" className="button button-secondary" onClick={activatePush}>Autoriser les notifications sur cet appareil</button>}
            <p style={{fontSize: 12, lineHeight: 1.6, margin: '12px 0 0'}}>Vous pouvez choisir les deux modes. Sur iPhone, les notifications push nécessitent l’ajout du site à l’écran d’accueil et votre autorisation. Les e-mails de réponse sont facultatifs et ne contiennent pas votre témoignage.</p>
            <CafeSettings key={session.email} />
          </div>
          <section aria-labelledby="account-privacy-title" style={{maxWidth:620,width:'100%',margin:'22px auto',padding:'18px',borderRadius:16,background:'#fffaf4',border:'1px solid #e9d8c2',textAlign:'left'}}>
            <h2 id="account-privacy-title" style={{fontSize:21,margin:'0 0 8px'}}>Mes données et ma confidentialité</h2>
            <MemberAgeDeclaration key={session.email} />
            <p style={{fontSize:14,lineHeight:1.6}}>Vous pouvez demander une copie de vos données, leur rectification, le retrait d’un contenu ou la suppression de votre compte. Une demande ouvre votre messagerie et ne supprime rien automatiquement. Ne joignez ni mot de passe ni récit intime.</p>
            <div style={{display:'flex',flexWrap:'wrap',gap:10}}>
              <a className="button button-secondary" href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('Exercice de mes droits – LCDC')}`}>Exercer mes droits</a>
              <a className="button button-secondary" href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('Demande de suppression de compte – LCDC')}`}>Demander la suppression de mon compte</a>
              <a href="/confidentialite">Politique de confidentialité et préférences de mesure</a>
            </div>
          </section>
          <div className="account-actions">
            <a className="button button-primary" href={returnPath || "/"} onClick={clearLetterReturn}>{returnLetterId ? "Revenir au courrier" : "Accéder au site"}</a>
            <button className="button button-secondary" type="button" onClick={logout}><LogOut size={16} /> Se déconnecter</button>
          </div>
        </section>
      </main>
    )
  }

  return (
    <main className="account-shell">
      <section className="account-card">
        <div className="account-icon"><UserRound /></div>
        <p className="script-label">{mode === 'signup' ? 'Créer votre espace' : 'Retrouver votre espace'}</p>
        <h1>{mode === 'signup' ? 'Créer mon compte' : 'Se connecter'}</h1>
        <p className="account-copy">
          Votre e-mail reste privé. Les autres membres voient votre pseudonyme, mais vos écrits peuvent contenir des éléments identifiants. Les courriers sont publiés après modération. Consultez la <a href="/confidentialite" target="_blank" rel="noopener noreferrer">confidentialité et vos droits</a> (nouvel onglet). L’accès est actuellement gratuit. Consultez les <a href="/regles-utilisation" target="_blank" rel="noopener noreferrer">règles d’utilisation</a>.
        </p>

        {returnLetterId && <p role="note" className="account-copy">Après connexion ou inscription, vous retrouverez directement le courrier que vous étiez en train de lire. <button type="button" className="button button-secondary" onClick={() => { clearLetterReturn(); setReturnLetterId(null); window.history.replaceState(null, "", "/compte") }}>Annuler la reprise de lecture</button></p>}

        <div className="account-switch">
          <button type="button" className={mode === 'login' ? 'is-active' : ''} onClick={() => { setMode('login'); setStatus('') }}>Connexion</button>
          <button type="button" className={mode === 'signup' ? 'is-active' : ''} onClick={() => { setMode('signup'); setStatus('') }}>Inscription</button>
        </div>

        <form className="account-form" onSubmit={submit}>
          {mode === 'signup' && <label><span>Votre tranche d’âge</span><select value={signupAge} onChange={event => setSignupAge(event.target.value)} required><option value="">Sélectionnez votre tranche d’âge</option><option value="under_15">Moins de 15 ans</option><option value="15_17">15 à 17 ans</option><option value="18_plus">18 ans ou plus</option></select><small>Les comptes sont réservés aux 15 ans et plus. Le Café et le Chat du Cœur sont réservés aux majeurs. Votre tranche d’âge n’est pas publique.</small>{signupAge === 'under_15' && <p role="alert">Vous pouvez lire les pages publiques, mais ne pouvez pas créer de compte pour le moment.</p>}</label>}
          {mode === 'signup' && (
            <label>
              <span>Votre pseudonyme</span>
              <input value={pseudo} onChange={(e) => setPseudo(e.target.value)} placeholder="Ex. Fleur de lune" maxLength={40} required />
              <small>Il sera repris automatiquement à chacune de vos connexions.</small>
            </label>
          )}
          <label>
            <span>Adresse e-mail</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          </label>
          <label>
            <span>Mot de passe</span>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} minLength={mode === 'signup' ? 12 : 6} required />
          </label>

          {mode === 'signup' && <small>Choisissez au moins 12 caractères, idéalement une phrase de passe unique. Évitez les mots de passe déjà utilisés ailleurs.</small>}
          <button className="button button-primary account-submit" type="submit" disabled={loading || (mode === 'signup' && !['15_17','18_plus'].includes(signupAge))}>
            {loading ? 'Un instant…' : mode === 'signup' ? 'Créer mon compte' : 'Se connecter'}
          </button>
        </form>

        {status && <p className="account-status">{status}</p>}
      </section>
    </main>
  )
}

async function getDeclaredAge(token: string): Promise<string | null> {
  try {
    const response = await fetch(import.meta.env.VITE_SUPABASE_URL + '/rest/v1/member_age_declarations?select=age_band&limit=1', {
      headers: { apikey: import.meta.env.VITE_SUPABASE_ANON_KEY, Authorization: 'Bearer ' + token }, cache: 'no-store'
    })
    if (!response.ok) return null
    const rows = await response.json()
    return rows?.[0]?.age_band ?? null
  } catch { return null }
}
function MemberAgeDeclaration() {
  const [current, setCurrent] = useState<string | null | undefined>(undefined)
  const [choice, setChoice] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  useEffect(() => {
    let alive = true
    void getFreshUserSession().then(async session => { const age = session ? await getDeclaredAge(session.accessToken) : null; if(alive)setCurrent(age) })
    return () => { alive=false }
  }, [])
  async function save() {
    if (busy || !['15_17','18_plus'].includes(choice)) return
    setBusy(true);setMessage('')
    try {
      const session=await getFreshUserSession()
      if(!session)throw new Error()
      const response=await fetch(import.meta.env.VITE_SUPABASE_URL + '/rest/v1/member_age_declarations',{
        method:'POST',headers:{apikey:import.meta.env.VITE_SUPABASE_ANON_KEY,Authorization:'Bearer '+session.accessToken,'Content-Type':'application/json',Prefer:'return=minimal'}, body:JSON.stringify({age_band:choice})
      })
      const age=await getDeclaredAge(session.accessToken)
      if(!age || (!response.ok && response.status!==409))throw new Error()
      setCurrent(age)
      if(age!=='18_plus'){saveAudiencePreference('refused');saveAdsPreference('refused');window.dispatchEvent(new Event('cdc-audience-changed'))}
      setMessage('Tranche d’âge enregistrée. Si vous êtes majeur, rechargez la page pour accéder au Café ou au Chat.')
    }catch{setMessage('Enregistrement impossible pour le moment. Réessayez ou contactez-nous.')}
    finally{setBusy(false)}
  }
  return <section style={{margin:'12px 0',padding:12,border:'1px solid #e9d8c2',borderRadius:10}}>
    <h3 style={{fontSize:16}}>Protection des jeunes membres</h3>
    {current === undefined ? <p>Vérification de votre déclaration…</p> : current ? <p>Tranche d’âge enregistrée : {current === '18_plus' ? '18 ans ou plus' : '15 à 17 ans'}. Pour rectifier votre déclaration ou signaler votre passage à la majorité, <a href={'mailto:'+CONTACT_EMAIL}>contactez-nous</a>.</p> : <>
      <p>Renseignez votre tranche d’âge. Le Café et le Chat sont réservés aux majeurs. Nous ne demandons pas votre date de naissance exacte.</p>
      <label>Votre tranche d’âge <select value={choice} onChange={event=>setChoice(event.target.value)}><option value="">Choisir</option><option value="15_17">15 à 17 ans</option><option value="18_plus">18 ans ou plus</option></select></label>
      <button className="button button-secondary" type="button" disabled={busy || !choice} onClick={()=>void save()}>Enregistrer ma déclaration</button>
      <p>Moins de 15 ans ? Ne faites pas de fausse déclaration. <a href={'mailto:'+CONTACT_EMAIL}>Contactez-nous</a> pour vos droits et la gestion du compte existant.</p>
    </>}
    {message && <p role="status">{message}</p>}
  </section>
}
