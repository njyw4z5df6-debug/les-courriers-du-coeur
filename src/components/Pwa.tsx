import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Coffee, Download, Feather, Home, Mail, MessageCircle, Smartphone, UserRound } from 'lucide-react'
import './Pwa.css'

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{outcome: 'accepted' | 'dismissed'}> }
const displayMode = '(display-mode: standalone)'
const isInstalled = () => window.matchMedia(displayMode).matches || (navigator as Navigator & {standalone?: boolean}).standalone === true

export function PwaFrame({ path, chatEnabled, children }: {path: string; chatEnabled: boolean; children: ReactNode}) {
  const [installed, setInstalled] = useState(isInstalled)
  const [hash, setHash] = useState(window.location.hash)
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null)
  useEffect(() => {
    const media = window.matchMedia(displayMode)
    const sync = () => setInstalled(isInstalled())
    const onPrompt = (event: Event) => { event.preventDefault(); setPrompt(event as InstallPrompt) }
    const onInstalled = () => { setPrompt(null); sync() }
    const onHash = () => setHash(window.location.hash)
    media.addEventListener('change', sync)
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    window.addEventListener('hashchange', onHash)
    if ('serviceWorker' in navigator && window.isSecureContext) {
      void navigator.serviceWorker.register('/sw.js', {scope: '/'}).catch(() => { /* The website still works. */ })
    }
    return () => {
      media.removeEventListener('change', sync)
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
      window.removeEventListener('hashchange', onHash)
    }
  }, [])

  const chat = path === '/compte' && new URLSearchParams(location.search).get('chat') === 'coeur'
  const tabs = [
    {label:'Accueil', href:'/', icon:Home, active:path === '/' && hash !== '#tous-les-courriers'},
    {label:'Courriers',href:'/#tous-les-courriers',icon:Mail,active:path === '/' && hash === '#tous-les-courriers' || path === '/ecrire' || path.startsWith('/themes/')},
    {label:'Plumes',href:'/plumes',icon:Feather,active:path === '/plumes'},
    {label:'Café',href:'/cafe-du-coeur?cafe=ouvrir',icon:Coffee,active:path === '/cafe-du-coeur'},
    ...(chatEnabled ? [{label:'Chat privé',href:'/compte?chat=coeur',icon:MessageCircle,active:chat}] : [{label:'Compte',href:'/compte',icon:UserRound,active:path === '/compte'}]),
  ]
  const nativeNav = installed && path !== '/moderation'
  return <div className={nativeNav ? 'lcdc-installed' : undefined}>
    {path === '/application' ? <InstallPage installed={installed} prompt={prompt} onUsed={()=>setPrompt(null)}>{children}</InstallPage> : children}
    {nativeNav && <nav className="lcdc-app-nav" aria-label="Navigation de l’application">
      {tabs.map(({label,href,icon:Icon,active})=><a href={href} key={label} aria-current={active?'page':undefined} onClick={label === 'Café' && path === '/cafe-du-coeur' ? (e)=>{e.preventDefault();window.dispatchEvent(new Event('cdc-open-cafe'))}:undefined}><Icon size={22} strokeWidth={active?2.4:1.75} aria-hidden="true"/><span>{label}</span></a>)}
    </nav>}
  </div>
}

function InstallPage({ installed, prompt, onUsed, children }: {installed:boolean;prompt:InstallPrompt|null;onUsed:()=>void;children:ReactNode}) {
  const [status,setStatus] = useState('')
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1
  async function install() {
    if (!prompt) return
    try {
      await prompt.prompt()
      const choice = await prompt.userChoice
      setStatus(choice.outcome === 'accepted' ? 'Installation demandée. Retrouvez l’application sur votre appareil.' : 'Installation annulée. Vous pouvez réessayer depuis le menu de votre navigateur.')
    } catch {setStatus('Utilisez le menu de votre navigateur pour ajouter l’application.')}
    finally {onUsed()}
  }
  return <>{children}<main className="lcdc-install-page">
    <img src="/app-icons/icon-192.png" width="92" height="92" alt="" />
    <h1>Les Courriers du Cœur</h1>
    <p>Retrouvez le site comme une application sur votre téléphone, avec vos comptes et vos contenus habituels. Une connexion Internet reste nécessaire.</p>
    {installed ? <p role="status">L’application est déjà installée.</p> : <>
      {prompt && <button className="button button-primary" type="button" onClick={()=>void install()}><Download size={18}/> Installer l’application</button>}
      <section><h2><Smartphone size={20}/> {apple?'Sur iPhone ou iPad':'Installer sur votre téléphone'}</h2>
      {apple ? <ol><li>Ouvrez ce site dans Safari.</li><li>Utilisez le bouton Partager.</li><li>Choisissez « Sur l’écran d’accueil ».</li><li>Activez « Ouvrir comme app web » si proposé, puis touchez Ajouter.</li></ol> : <ol><li>Ouvrez le site dans Chrome ou votre navigateur habituel.</li><li>Ouvrez le menu du navigateur.</li><li>Choisissez « Installer l’application » ou « Ajouter à l’écran d’accueil », si proposé.</li></ol>}
      <p>Connectez-vous ensuite avec votre compte habituel. Aucun nouveau compte ni achat n’est nécessaire pour l’installation.</p></section>
    </>}
    {status && <p role="status">{status}</p>}
    <a className="button button-secondary" href="/">Retour à l’accueil</a>
  </main></>
}
