import { christmasCardsPath, isChristmasCardsSeason } from '../lib/christmasCards'
import { ArrowRight, MessageCircle, PenLine, UsersRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { track } from '../lib/consentedAnalytics'
import { getFreshUserSession, getUserSession } from '../lib/userAuth'
import { categories } from '../data/categories'
import { PublicLetters } from '../components/PublicLetters'
import { heartChatEnabled } from '../components/HeartChat'
import { DailyPositivePhrase } from '../components/DailyPositivePhrase'

// January 2027 only, with the site's Paris calendar (CET at both boundaries).
const newYearStart = Date.parse('2027-01-01T00:00:00+01:00')
const newYearEnd = Date.parse('2027-02-01T00:00:00+01:00')

function NewYearWelcome() {
  // Keep the static HTML date-independent; decide on the actual visit.
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    let timer: number | undefined
    const refresh = () => {
      window.clearTimeout(timer)
      const now = Date.now()
      setVisible(now >= newYearStart && now < newYearEnd)
      const next = now < newYearStart ? newYearStart : newYearEnd
      if (now < next) timer = window.setTimeout(refresh, Math.min(next - now, 86400000))
    }
    refresh()
    window.addEventListener('focus', refresh)
    window.addEventListener('pageshow', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pageshow', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])

  if (!visible) return null
  return (
    <div style={{margin:'0 auto 15px',padding:'11px 16px',maxWidth:420,width:'100%',boxSizing:'border-box',border:'1px solid #d6bd89',borderRadius:14,background:'#fbf3e7',textAlign:'center',color:'#654b3d'}}>
      <p style={{font:'400 clamp(29px, 5vw, 40px)/1.15 Allura, Georgia, serif',margin:'0 0 4px',color:'#805341'}}>Bonne année 2027 ! <span aria-hidden="true">✨</span></p>
      <p style={{margin:0,fontSize:14,lineHeight:1.55}}>Que cette nouvelle année vous apporte douceur, sérénité et de précieux moments de bonheur.</p>
    </div>
  )
}

function MemberWelcome() {
  const [pseudo, setPseudo] = useState('')
  useEffect(() => {
    let generation = 0
    const refresh = async () => {
      const current = ++generation
      setPseudo('')
      try {
        const session = await getFreshUserSession()
        if (!session || current !== generation) return
        const url = import.meta.env.VITE_SUPABASE_URL
        const key = import.meta.env.VITE_SUPABASE_ANON_KEY
        if (!url || !key) return
        const response = await fetch(url + '/auth/v1/user', {
          cache: 'no-store',
          headers: { apikey: key, Authorization: 'Bearer ' + session.accessToken },
        })
        if (!response.ok) return
        const user = await response.json()
        if (current !== generation || getUserSession()?.accessToken !== session.accessToken) return
        if (!user?.id || user.role !== 'authenticated' || user.is_anonymous === true) return
        const name = user.user_metadata?.pseudo
        if (typeof name === 'string' && name.trim()) setPseudo(name.trim())
      } catch { /* Leave the public welcome unchanged if the session cannot be verified. */ }
    }
    const storageChanged = (event: StorageEvent) => {
      if (event.key === 'cdc_user_session' || event.key === null) void refresh()
    }
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) void refresh()
    }
    window.addEventListener('cdc-auth-changed', refresh)
    window.addEventListener('storage', storageChanged)
    window.addEventListener('pageshow', onPageShow)
    void refresh()
    return () => {
      generation++
      window.removeEventListener('cdc-auth-changed', refresh)
      window.removeEventListener('storage', storageChanged)
      window.removeEventListener('pageshow', onPageShow)
    }
  }, [])

  return pseudo ? <p className="cdc-member-welcome">Bienvenue, <strong>{pseudo}</strong> !</p> : null
}

export function HomePage() {
  useEffect(() => {
    const hash = decodeURIComponent(window.location.hash.slice(1))
    if (!hash || /^courrier-[0-9]+$/.test(hash)) return
    const align = () => {
      if (window.location.hash.slice(1) !== hash) return
      const target = document.getElementById(hash)
      if (!target) return
      const headerHeight = document.querySelector('.site-header')?.getBoundingClientRect().height || 0
      const top = Math.max(0, window.scrollY + target.getBoundingClientRect().top - headerHeight - 18)
      window.scrollTo({ top, behavior: 'instant' })
    }
    const frame = window.requestAnimationFrame(align)
    const delays = [250, 850, 1800].map((ms) => window.setTimeout(align, ms))
    return () => { window.cancelAnimationFrame(frame); delays.forEach(window.clearTimeout) }
  }, [])
  return (
    <main id="accueil" className={isChristmasCardsSeason() ? "cdc-home christmas-home" : "cdc-home"}>
      <section className="cdc-hero">
        <div className="cdc-hero-photo" aria-hidden="true">
          <img src="/hero-site.jpg?v=4" alt="" />
        </div>
        <div className="cdc-hero-copy">
          <NewYearWelcome />
          <MemberWelcome />
          <h1 className="solar-title">Les Courriers du Cœur</h1>
          <p className="solar-tagline">S’exprimer. Comprendre. Avancer.</p>
          <div className="cdc-actions">
            <a className="cdc-button cdc-button-primary" href="/ecrire" onClick={() => track("courrier_clic_accueil")}><PenLine size={17} /> Écrire sous un pseudonyme</a>
            <a className="cdc-button cdc-button-secondary" href="/#tous-les-courriers" onClick={(e) => { e.preventDefault(); document.getElementById('tous-les-courriers')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}>Lire les extraits</a>
            {heartChatEnabled && <a className="cdc-button" href="/compte?chat=coeur" style={{background:'linear-gradient(135deg,#315e50,#234a3e)',color:'#fffcf5',border:'1px solid #b89a5c',borderRadius:8,minHeight:58,padding:'10px 14px',gap:12,boxSizing:'border-box',boxShadow:'0 4px 12px rgba(35,74,62,.18)',textAlign:'left'}}>
              <MessageCircle size={25} strokeWidth={1.8} aria-hidden="true" style={{color:'#f4d28b',flexShrink:0}} />
              <span style={{minWidth:0}}><strong style={{display:'block',fontSize:16,lineHeight:1.35,fontWeight:700}}>Le Chat du Cœur</strong><span style={{display:'block',fontSize:12,lineHeight:1.4,color:'#f9e9c9'}}>Échange privé avec Anne-Laure</span></span>
              <ArrowRight size={19} aria-hidden="true" style={{color:'#f4d28b',flexShrink:0}} />
            </a>}
          </div>
          {!getUserSession() && <a href="/compte?mode=inscription" style={{display:'inline-block',marginTop:12,color:'#654b3d',textDecoration:'underline',textUnderlineOffset:3}}>Créer mon compte</a>}
          {isChristmasCardsSeason() && <a href={christmasCardsPath} style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,maxWidth:420,width:'100%',boxSizing:'border-box',margin:'16px auto 0',padding:'12px 16px',border:'1px solid #d6bd89',borderRadius:14,background:'#f8edda',color:'#34594a',textDecoration:'none',textAlign:'left'}}>
            <span aria-hidden="true" style={{fontSize:27,flexShrink:0}}>🎄</span>
            <span style={{flex:1,minWidth:0}}><span style={{display:'block',fontSize:11,fontWeight:700,letterSpacing:'.06em',color:'#8a4c37'}}>SPÉCIAL DÉCEMBRE · GRATUIT</span><strong style={{display:'block',fontSize:17,lineHeight:1.3,margin:'3px 0'}}>La Petite Douceur de Noël</strong><span style={{display:'block',fontSize:13,lineHeight:1.4}}>Choisissez votre carte du jour.</span></span>
            <ArrowRight size={20} aria-hidden="true" style={{flexShrink:0}}/>
          </a>}
        </div>
      </section>

      <DailyPositivePhrase />

      <nav className="cafe-pillars" aria-label="Les espaces des Courriers du Cœur">
        <a href="/#tous-les-courriers"><strong>Les Courriers du Cœur</strong><small>Témoigner</small></a>
        <a href="/plumes"><strong>La Plume du Jour</strong><small>S’inspirer</small></a>
        <a href="/cafe-du-coeur"><strong>Le Café du Cœur</strong><small>Échanger entre membres</small></a>
        {heartChatEnabled && <a href="/compte?chat=coeur"><strong>Le Chat du Cœur</strong><small>Échanger en privé avec Anne-Laure</small></a>}
        <a href="/ressources"><strong>Les Ressources du Cœur</strong><small>Avancer</small></a>
      </nav>

      <section aria-label="Explorer les thèmes" style={{maxWidth:900,margin:'28px auto 12px',textAlign:'center',padding:'0 16px'}}><p className="cdc-eyebrow">TROUVER LES MOTS QUI VOUS PARLENT</p><h2 style={{fontFamily:'Georgia, serif',fontWeight:400,color:'#654b3d',fontSize:'clamp(25px,4vw,36px)',margin:'8px auto'}}>Explorer les catégories</h2></section>
      <section className="cdc-categories" id="categories">
        {categories.map((category) => (
          <a href={category.themeSlug ? `/themes/${category.themeSlug}` : `/?categorie=${encodeURIComponent(category.name)}#tous-les-courriers`} key={category.name}>
            <span>{category.symbol}</span><strong>{category.name}</strong>
          </a>
        ))}
      </section>




      <PublicLetters />

      <section aria-labelledby="guides-accueil-title" style={{maxWidth:900,margin:'28px auto 24px',padding:'0 16px',textAlign:'center'}}>
        <h2 id="guides-accueil-title" style={{fontFamily:'Georgia, serif',fontWeight:400,color:'#654b3d',fontSize:'clamp(23px,4vw,30px)',margin:'8px auto 12px'}}>Des questions qui nous touchent</h2>
        <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,240px),1fr))',gap:10}}>
          <a href="/guides/solitude-affective-pourquoi-je-me-sens-seul" style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:10,padding:'12px 14px',background:'#fffaf6',border:'1px solid #e9d8c2',borderRadius:10,color:'#654b3d',textAlign:'left'}}>Se sentir seul, même entouré <ArrowRight size={17} aria-hidden="true" style={{flexShrink:0}} /></a>
          <a href="/guides/perdre-un-parent-a-l-age-adulte" style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:10,padding:'12px 14px',background:'#fffaf6',border:'1px solid #e9d8c2',borderRadius:10,color:'#654b3d',textAlign:'left'}}>Perdre un parent à l’âge adulte <ArrowRight size={17} aria-hidden="true" style={{flexShrink:0}} /></a>
          <a href="/guides/epuisement-emotionnel-comment-le-reconnaitre" style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:10,padding:'12px 14px',background:'#fffaf6',border:'1px solid #e9d8c2',borderRadius:10,color:'#654b3d',textAlign:'left'}}>Reconnaître l’épuisement émotionnel <ArrowRight size={17} aria-hidden="true" style={{flexShrink:0}} /></a>
        </div>
      </section>

      <section aria-label="Les rendez-vous du Cœur" style={{maxWidth:900,margin:'28px auto 40px',padding:'0 12px',display:'grid',gap:16}}>
        <article style={{padding:'24px 20px',background:'#fffaf6',border:'1px solid #e9d8c2',borderRadius:18,textAlign:'center'}}>
          <p className="cdc-eyebrow">UN RENDEZ-VOUS CHAQUE JOUR</p>
          <h2 style={{fontFamily:'Georgia, serif',fontWeight:400,fontSize:'clamp(25px,4vw,34px)',margin:'10px 0',color:'#654b3d'}}>La Plume du Jour</h2>
          <p style={{fontSize:16,lineHeight:1.65,color:'#654b3d',maxWidth:640,margin:'0 auto 12px'}}>Quelques mots pour réfléchir, ressentir et partager, à découvrir selon vos envies.</p>
          <a href="/plumes" style={{display:'inline-flex',alignItems:'center',gap:8,color:'#855e45',fontWeight:600,textDecoration:'underline',textUnderlineOffset:4}}>Découvrir les dernières Plumes <ArrowRight size={17}/></a>
        </article>
      </section>

      <section id="histoire" aria-labelledby="fondatrice-title" style={{maxWidth:900,margin:'28px auto 38px',padding:'28px 24px',background:'#fffaf6',border:'1px solid #e9d8c2',borderRadius:18,textAlign:'center'}}>
        <p className="cdc-eyebrow">L'HISTOIRE DU SITE</p>
        <h2 id="fondatrice-title" style={{fontFamily:'Georgia, serif',fontWeight:400,fontSize:'clamp(24px,4vw,34px)',lineHeight:1.35,color:'#654b3d',margin:'12px auto 18px'}}>Derrière Les Courriers du Cœur</h2>
        <p style={{fontSize:16,lineHeight:1.8,color:'#654b3d',maxWidth:700,margin:'0 auto 14px'}}>Je suis Anne-Laure, maman de deux enfants, professionnelle des ressources humaines et recruteuse de métier. Par passion pour l’humain et l’envie de mieux le comprendre, j’ai également suivi des formations en psychologie. Mon parcours et les histoires rencontrées m’ont appris combien une écoute sincère peut compter.</p>
        <p style={{fontSize:16,lineHeight:1.8,color:'#654b3d',maxWidth:700,margin:'0 auto'}}>J’ai créé <strong>Les Courriers du Cœur</strong> comme un espace de partage fondé sur <strong>le pseudonymat, la bienveillance et l’absence de jugement</strong>. Chacun peut y déposer ses mots, lire d’autres témoignages et trouver du soutien à son rythme. Ici, chaque histoire mérite d’être entendue.</p>
        <div style={{borderTop:'1px solid #e9d8c2',marginTop:20,paddingTop:16,fontSize:14,lineHeight:1.7}}>
          <strong>Nos engagements</strong>
          <p style={{margin:'6px auto',maxWidth:700}}>Courriers et réponses modérés avant publication, pseudonyme à la place du nom, adresse e-mail non affichée.</p>
          <p style={{margin:'6px auto'}}>Ce site d’entraide ne remplace ni un suivi thérapeutique ni les secours. <a href="/aide" style={{textDecoration:'underline'}}>Trouver une aide spécialisée</a>.</p>
        </div>
      </section>

      <section className="cdc-community">
        <div><p>De la vie.<br /><em>De la joie. De l’amour.</em></p></div>
        <div><blockquote>« Ici, chaque histoire est une lumière<br />pour quelqu’un d’autre. »</blockquote><a className="cdc-community-button" href="/compte"><UsersRound size={18} /> Rejoindre la communauté</a></div>
      </section>
    </main>
  )
}
