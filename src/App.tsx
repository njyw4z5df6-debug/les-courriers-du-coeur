import { useState } from 'react'
import { Analytics } from '@vercel/analytics/react'
import { AudienceMeasurement } from './components/AudienceMeasurement'
import { Footer } from './components/Footer'
import { Header } from './components/Header'
import { JournalPage } from './pages/JournalPage'
import { ResourcesPage } from './pages/ResourcesPage'
import { HomePage } from './pages/HomePage'
import { ModerationPage } from './pages/ModerationPage'
import { AccountPage } from './pages/AccountPage'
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
  const openAudienceSettings = () => setAudienceSettings(true)
  if (path === '/carnet') return <JournalPage />
  return <>
    <Page path={path} onAudienceSettings={openAudienceSettings} />
    {path !== '/moderation' && <>
      <Cafe />
      <AudienceMeasurement path={path} settingsOpen={audienceSettings} onClose={() => setAudienceSettings(false)} />
    </>}
  </>
}

function Page({ path, onAudienceSettings }: { path: string; onAudienceSettings: () => void }) {
  const footer = <Footer onAudienceSettings={onAudienceSettings} />

  if (path.startsWith('/comprendre/')) { const slug = path.slice('/comprendre/'.length); if (searchArticles.some(article => article.slug === slug)) return <><Header /><SearchArticlePage slug={slug} />{footer}<Analytics /></> }

  if (path.startsWith('/themes/')) {
    const slug = path.slice('/themes/'.length)
    if (themePages.some((theme) => theme.slug === slug)) return <><Header /><ThemePage slug={slug} />{footer}<Analytics /></>
  }

  if (path.startsWith('/guides/')) { const slug = path.slice('/guides/'.length); if (searchGuides.some(g => g.slug === slug)) return <><Header /><SearchGuidePage slug={slug} />{footer}<Analytics /></> }

  if (path === cafePage.path) return <><Header /><main className="cafe-landing">
    <h1>{cafePage.heading}</h1>
    {cafePage.body.split('\n\n').map(paragraph => <p key={paragraph}>{paragraph}</p>)}
    <a className="cafe-join" href="/compte?retour=cafe" onClick={event => {
      if (getUserSession()) {
        event.preventDefault()
        window.dispatchEvent(new Event('cdc-open-cafe'))
      }
    }}>{cafePage.cta}</a>
  </main>{footer}<Analytics /></>

  if (path === '/ressources') return <><Header /><ResourcesPage />{footer}<Analytics /></>

  if (path === '/plumes') return <><Header /><main style={{padding:'36px 16px 80px',minHeight:'65vh'}}><DailyPlume /></main>{footer}<Analytics /></>

  if (path === '/eclairages') return <><Header /><EclairagesPage />{footer}<Analytics /></>
  if (path.startsWith('/eclairages/')) return <><Header /><EclairagesPage slug={path.slice('/eclairages/'.length)} />{footer}<Analytics /></>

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
        <Analytics />
      </>
    )
  }

  if (path === '/compte') {
    return (
      <>
        <Header />
        <AccountPage />
        {footer}
        <Analytics />
      </>
    )
  }

  return (
    <>
      <Header />
      <HomePage />
      {footer}
      <Analytics />
    </>
  )
}
