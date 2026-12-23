import { lazy, Suspense, useEffect, useState } from 'react'
import { ConsentedAnalytics } from './components/ConsentedAnalytics'
import { TrustPage } from './pages/TrustPage'
import { HelpPage } from './pages/HelpPage'
import { AudienceMeasurement } from './components/AudienceMeasurement'
import { Footer } from './components/Footer'
import { Header } from './components/Header'
import { HomePage } from './pages/HomePage'
import { AccountPage } from './pages/AccountPage'
import { WritePage } from './pages/WritePage'
import { ThemePage, themePages } from './pages/ThemePage'
import { SearchArticlePage } from './pages/SearchArticlePage'
import searchArticles from './data/searchArticles.json'
import { SearchGuidePage, searchGuides } from './pages/SearchGuidePage'
import cafePage from './data/cafePage.json'
import { clearUserSession, getFreshUserSession, getUserSession } from './lib/userAuth'
import { Cafe } from './components/Cafe'
import { HeartChat, heartChatEnabled, heartChatPreview } from './components/HeartChat'
import { PwaFrame } from './components/Pwa'
import { DailyPlume } from './components/DailyPlume'
import { clearPaidArrival } from './lib/paidSignupAnalytics'
import { syncAdsArrival } from './lib/googleAdsRelay'
import { clearPendingPaidSignup } from './lib/pendingPaidSignup'

const ModerationPage = lazy(() => import('./pages/ModerationPage').then(module => ({ default: module.ModerationPage })))
const ResourcesPage = lazy(() => import('./pages/ResourcesPage').then(module => ({ default: module.ResourcesPage })))
const routeLoading = <main role="status" style={{padding:'36px 16px',textAlign:'center'}}>Chargement…</main>

export default function App() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/'
  const [audienceSettings, setAudienceSettings] = useState(false)
  useEffect(() => {
    syncAdsArrival()
    if (path === '/moderation') { clearPaidArrival(); clearPendingPaidSignup() }
  }, [path])
  const openAudienceSettings = () => setAudienceSettings(true)
  if (heartChatEnabled && path === '/compte' && new URLSearchParams(window.location.search).get('chat') === 'coeur') {
    return <PwaFrame path={path} chatEnabled={heartChatEnabled}><Header /><HeartChatPage /></PwaFrame>
  }
  return <PwaFrame path={path} chatEnabled={heartChatEnabled}>
    <Page path={path} onAudienceSettings={openAudienceSettings} />
    {path !== '/moderation' && <>
      <Cafe />
      <ConsentedAnalytics path={path} />
      <AudienceMeasurement path={path} settingsOpen={audienceSettings} onClose={() => setAudienceSettings(false)} />
    </>}
  </PwaFrame>
}

function HeartChatPage() {
  const [session, setSession] = useState(getUserSession())
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let alive = true
    const sync = () => {
      if (!alive) return
      setSession(getUserSession())
      setReady(true)
    }
    window.addEventListener('cdc-auth-changed', sync)
    void getFreshUserSession().then(fresh => {
      if (alive) { setSession(fresh); setReady(true) }
    })
    return () => { alive = false; window.removeEventListener('cdc-auth-changed', sync) }
  }, [])
  if (!ready) return <main><p>Vérification de la connexion…</p></main>
  // Le serveur identifie le rôle du compte connecté, sans paramètre d’URL.
  return <div>
    {heartChatPreview ? <p style={{textAlign:'center'}}>Aperçu de test — n’utilisez que des données fictives.</p> : !session && <p style={{textAlign:'center'}}>Le Chat du Cœur est pour le moment réservé aux membres déjà inscrits. Connectez-vous avec votre compte habituel.</p>}
    {!session ? <AccountPage /> : <>
      <div style={{textAlign:'center',padding:'8px 16px'}}>
        <p>Compte connecté : <strong>{session.pseudo}</strong></p>
        <button className="button button-secondary" type="button" onClick={() => clearUserSession()}>Changer de compte</button>
      </div>
      <HeartChat key={session.email} autoRole />
    </>}
    <p style={{textAlign:'center'}}><a href="/compte">Retour à mon compte</a></p>{!heartChatPreview && <Footer onAudienceSettings={()=>{window.location.href="/#confidentialite"}} />}
  </div>
}

function Page({ path, onAudienceSettings }: { path: string; onAudienceSettings: () => void }) {
  const footer = <Footer onAudienceSettings={onAudienceSettings} />

  if (path.startsWith('/comprendre/')) { const slug = path.slice('/comprendre/'.length); if (searchArticles.some(article => article.slug === slug)) return <><Header /><SearchArticlePage slug={slug} />{footer}</> }
  if (path.startsWith('/themes/')) {
    const slug = path.slice('/themes/'.length)
    if (themePages.some((theme) => theme.slug === slug)) return <><Header /><ThemePage slug={slug} />{footer}</>
  }

  if (path.startsWith('/guides/')) { const slug = path.slice('/guides/'.length); if (searchGuides.some(g => g.slug === slug)) return <><Header /><SearchGuidePage slug={slug} />{footer}</> }
  if (path === cafePage.path) return <><Header /><main className="cafe-landing">
    <h1>{cafePage.heading}</h1>
    {cafePage.body.split('\n\n').map(paragraph => <p key={paragraph}>{paragraph}</p>)}
    <a className="cafe-join" href="/compte?retour=cafe" onClick={event => {
      if (getUserSession()) {
        event.preventDefault()
        window.dispatchEvent(new Event('cdc-open-cafe'))
      }
    }}>{cafePage.cta}</a>
  </main>{footer}</>
  if (path === '/eclairages' || path.startsWith('/eclairages/')) return <><Header /><main style={{padding:'40px 24px',textAlign:'center'}}><h1>Cette page n’est plus disponible.</h1><a href="/">Retour à l’accueil</a></main>{footer}</>
  if (path === '/application') return <Header />
  if (path === '/mentions-legales' || path === '/confidentialite' || path === '/a-propos' || path === '/regles-utilisation') return <><Header /><TrustPage kind={path === '/mentions-legales' ? 'legal' : path === '/confidentialite' ? 'privacy' : path === '/regles-utilisation' ? 'rules' : 'about'} onAudienceSettings={onAudienceSettings} />{footer}</>
  if (path === '/aide') return <><Header /><HelpPage />{footer}</>
  if (path === '/ressources') return <><Header /><Suspense fallback={routeLoading}><ResourcesPage /></Suspense>{footer}</>
  if (path === '/plumes') return <><Header /><main style={{padding:'36px 16px 80px',minHeight:'65vh'}}><DailyPlume /></main>{footer}</>

  if (path === '/moderation') {
    return (
      <>
        <Suspense fallback={routeLoading}><ModerationPage /></Suspense>
      </>
    )
  }

  if (path === '/ecrire') {
    return (
      <>
        <Header />
        <WritePage />
        {footer}
      </>
    )
  }

  if (path === '/compte') {
    return (
      <>
        <Header />
        <AccountPage />
        {footer}
      </>
    )
  }

  return (
    <>
      <Header />
      <HomePage />
      {footer}
    </>
  )
}


