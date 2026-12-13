import { useEffect, useState } from 'react'
import { ConsentedAnalytics } from './components/ConsentedAnalytics'
import { HelpPage } from './pages/HelpPage'
import { AudienceMeasurement } from './components/AudienceMeasurement'
import { Footer } from './components/Footer'
import { Header } from './components/Header'
import { ResourcesPage } from './pages/ResourcesPage'
import { HomePage } from './pages/HomePage'
import { ModerationPage } from './pages/ModerationPage'
import { AccountPage } from './pages/AccountPage'
import { SignupConfirmationPage } from './pages/SignupConfirmationPage'
import { clearPendingPaidSignup } from './lib/pendingPaidSignup'
import { ADS_CONFIRMATION_PATH } from './lib/googleAdsPolicy'
import { clearPaidArrival } from './lib/paidSignupAnalytics'
import { WritePage } from './pages/WritePage'
import { ThemePage, themePages } from './pages/ThemePage'
import { EclairagesPage } from './pages/EclairagesPage'
import { SearchArticlePage } from './pages/SearchArticlePage'
import searchArticles from './data/searchArticles.json'
import { SearchGuidePage, searchGuides } from './pages/SearchGuidePage'
import cafePage from './data/cafePage.json'
import { getUserSession } from './lib/userAuth'
import { Cafe } from './components/Cafe'
import { DailyPlume } from './components/DailyPlume'

export default function App() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/'
  const [audienceSettings, setAudienceSettings] = useState(false)
  useEffect(() => { if (path === '/moderation' || path === ADS_CONFIRMATION_PATH) { clearPaidArrival(); clearPendingPaidSignup() } }, [path])
  if (path === ADS_CONFIRMATION_PATH) return <SignupConfirmationPage />
  const openAudienceSettings = () => setAudienceSettings(true)
  return <>
    <Page path={path} onAudienceSettings={openAudienceSettings} />
    {path !== '/moderation' && <>
      <Cafe />
      <ConsentedAnalytics path={path} />
      <AudienceMeasurement path={path} settingsOpen={audienceSettings} onClose={() => setAudienceSettings(false)} />
    </>}
  </>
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
  if (path === '/aide') return <><Header /><HelpPage />{footer}</>
  if (path === '/ressources') return <><Header /><ResourcesPage />{footer}</>
  if (path === '/plumes') return <><Header /><main style={{padding:'36px 16px 80px',minHeight:'65vh'}}><DailyPlume /></main>{footer}</>
  if (path === '/eclairages') return <><Header /><EclairagesPage />{footer}</>
  if (path.startsWith('/eclairages/')) return <><Header /><EclairagesPage slug={path.slice('/eclairages/'.length)} />{footer}</>

  if (path === '/moderation') {
    return (
      <>
        <ModerationPage />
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
