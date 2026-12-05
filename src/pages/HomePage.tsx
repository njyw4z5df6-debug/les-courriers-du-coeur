import { ArrowRight, PenLine, UsersRound } from 'lucide-react'
import { useEffect } from 'react'
import { track } from '@vercel/analytics'
import { categories } from '../data/categories'
import { PublicLetters } from '../components/PublicLetters'
import { DailyPositivePhrase } from '../components/DailyPositivePhrase'

export function HomePage() {
  useEffect(() => {
    const hash = decodeURIComponent(window.location.hash.slice(1))
    if (!hash) return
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
    <main id="accueil" className="cdc-home">
      <section className="cdc-hero">
        <div className="cdc-hero-photo" style={{position:'relative',isolation:'isolate'}}>
          <img src="/hero-site.jpg?v=4" alt="" />
          <div style={{position:'absolute',inset:0,display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',padding:'24px',textAlign:'center',background:'linear-gradient(180deg,rgba(43,29,22,.12),rgba(43,29,22,.48),rgba(43,29,22,.15))'}}>
            <h1 style={{margin:0,color:'#fff8eb',fontFamily:"'Allura', cursive",fontWeight:400,fontSize:'clamp(54px,7vw,112px)',lineHeight:.92,letterSpacing:0,textShadow:'0 2px 12px rgba(35,22,15,.65)'}}><span style={{display:'block',font:'inherit',color:'inherit'}}>Les Courriers</span><span style={{display:'block',font:'inherit',color:'inherit'}}>du Cœur</span></h1>
            <span aria-hidden="true" style={{color:'#fff8eb',fontSize:34,marginTop:12,textShadow:'0 2px 8px #49372b'}}>♡</span>
          </div>
        </div>
        <div className="cdc-hero-copy">
          <p className="cdc-eyebrow">DES MOTS PARTAGÉS<br />AVEC CONFIANCE</p>
          <div className="cdc-mobile-title" aria-hidden="true"><span>Les Courriers</span><em>du Cœur</em></div>
          <p className="cdc-hero-text">Un espace pour écrire, lire, comprendre et échanger. Sous pseudonyme, à votre rythme, sans jugement.</p>
          <div className="cdc-actions">
            <a className="cdc-button cdc-button-primary" href="/ecrire" onClick={() => track("courrier_clic_accueil")}><PenLine size={17} /> Écrire sous un pseudonyme</a>
            <a className="cdc-button cdc-button-secondary" href="/#tous-les-courriers" onClick={(e) => { e.preventDefault(); document.getElementById('tous-les-courriers')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}>Lire les extraits</a>
          </div>
        </div>
      </section>

      <DailyPositivePhrase />

      <nav className="cafe-pillars" aria-label="Les quatre espaces des Courriers du Cœur">
        <a href="/#tous-les-courriers"><strong>Les Courriers du Cœur</strong><small>Témoigner</small></a>
        <a href="/plumes"><strong>La Plume du Jour</strong><small>S’inspirer</small></a>
        <a href="/eclairages"><strong>Les Éclairages du Cœur</strong><small>Comprendre</small></a>
        <a href="/cafe-du-coeur"><strong>Le Café du Cœur</strong><small>Échanger</small></a>
      </nav>

      <section aria-labelledby="guides-home-title" style={{maxWidth:900,margin:'28px auto 22px',padding:'0 18px'}}>
        <h2 id="guides-home-title" style={{fontFamily:'Georgia,serif',fontWeight:400,color:'#654b3d',textAlign:'center'}}>Par où commencer ?</h2>
        <div style={{display:'flex',flexWrap:'wrap',justifyContent:'center',gap:10}}>
          <a href="/guides/solitude-affective-pourquoi-je-me-sens-seul" style={{border:'1px solid #e4d0bc',borderRadius:24,padding:'9px 14px',color:'#76543f'}}>Se sentir seul, même entouré</a>
          <a href="/guides/perdre-un-parent-a-l-age-adulte" style={{border:'1px solid #e4d0bc',borderRadius:24,padding:'9px 14px',color:'#76543f'}}>Perdre un parent à l’âge adulte</a>
          <a href="/guides/epuisement-emotionnel-comment-le-reconnaitre" style={{border:'1px solid #e4d0bc',borderRadius:24,padding:'9px 14px',color:'#76543f'}}>Reconnaître l’épuisement émotionnel</a>
        </div>
      </section>

      <section aria-label="Explorer les thèmes" style={{maxWidth:900,margin:'28px auto 12px',textAlign:'center',padding:'0 16px'}}><p className="cdc-eyebrow">TROUVER LES MOTS QUI VOUS PARLENT</p><h2 style={{fontFamily:'Georgia, serif',fontWeight:400,color:'#654b3d',fontSize:'clamp(25px,4vw,36px)',margin:'8px auto'}}>Explorer les catégories</h2></section>
      <section className="cdc-categories" id="categories">
        {categories.map((category) => (
          <a href={category.themeSlug ? `/themes/${category.themeSlug}` : `/?categorie=${encodeURIComponent(category.name)}#tous-les-courriers`} key={category.name}>
            <span>{category.symbol}</span><strong>{category.name}</strong>
          </a>
        ))}
      </section>




      <PublicLetters />

      <section aria-label="Questions fréquentes" style={{maxWidth:900,margin:'24px auto',padding:'0 18px'}}>
        <h2 style={{fontFamily:'Georgia,serif',fontWeight:400,color:'#654b3d',textAlign:'center'}}>Des questions qui nous touchent</h2>
        <div style={{display:'flex',flexWrap:'wrap',justifyContent:'center',gap:10}}>
          <a href="/guides/comment-vivre-placement-de-son-enfant" style={{border:'1px solid #e4d0bc',borderRadius:24,padding:'9px 14px',color:'#76543f'}}>Vivre le placement de son enfant</a>
          <a href="/guides/pourquoi-je-me-sens-triste-tout-le-temps" style={{border:'1px solid #e4d0bc',borderRadius:24,padding:'9px 14px',color:'#76543f'}}>Pourquoi je suis triste ?</a>
          <a href="/guides/burn-out-peur-de-retourner-au-travail" style={{border:'1px solid #e4d0bc',borderRadius:24,padding:'9px 14px',color:'#76543f'}}>Reprendre après un burn-out</a>
        </div>
      </section>
      <section aria-label="Les rendez-vous du Cœur" style={{maxWidth:900,margin:'28px auto 40px',padding:'0 12px',display:'grid',gap:16}}>
        <article style={{padding:'24px 20px',background:'#fffaf6',border:'1px solid #e9d8c2',borderRadius:18,textAlign:'center'}}>
          <p className="cdc-eyebrow">UN RENDEZ-VOUS CHAQUE JOUR</p>
          <h2 style={{fontFamily:'Georgia, serif',fontWeight:400,fontSize:'clamp(25px,4vw,34px)',margin:'10px 0',color:'#654b3d'}}>La Plume du Jour</h2>
          <p style={{fontSize:16,lineHeight:1.65,color:'#654b3d',maxWidth:640,margin:'0 auto 12px'}}>Quelques mots pour réfléchir, ressentir et partager, à découvrir selon vos envies.</p>
          <a href="/plumes" style={{display:'inline-flex',alignItems:'center',gap:8,color:'#855e45',fontWeight:600,textDecoration:'underline',textUnderlineOffset:4}}>Découvrir les dernières Plumes <ArrowRight size={17}/></a>
        </article>
        <article aria-labelledby="eclairages-home-title" style={{padding:'24px 20px',background:'#faf5ee',border:'1px solid #e9d8c2',borderRadius:18,textAlign:'center'}}>
          <p className="cdc-eyebrow">UN RENDEZ-VOUS CHAQUE DIMANCHE</p>
          <h2 id="eclairages-home-title" style={{fontFamily:'Georgia, serif',fontWeight:400,fontSize:'clamp(25px,4vw,34px)',margin:'10px 0',color:'#654b3d'}}>Les Éclairages du Cœur</h2>
          <p style={{fontSize:16,lineHeight:1.65,color:'#654b3d',maxWidth:640,margin:'0 auto 12px'}}>Des articles documentés pour mieux comprendre ce que nous traversons, sans jugement.</p>
          <a href="/eclairages" style={{display:'inline-flex',alignItems:'center',gap:8,color:'#855e45',fontWeight:600,textDecoration:'underline',textUnderlineOffset:4}}>Découvrir les Éclairages <ArrowRight size={17}/></a>
        </article>
      </section>

      <section id="histoire" aria-labelledby="fondatrice-title" style={{maxWidth:900,margin:'28px auto 38px',padding:'28px 24px',background:'#fffaf6',border:'1px solid #e9d8c2',borderRadius:18,textAlign:'center'}}>
        <p className="cdc-eyebrow">L'HISTOIRE DU SITE</p>
        <h2 id="fondatrice-title" style={{fontFamily:'Georgia, serif',fontWeight:400,fontSize:'clamp(24px,4vw,34px)',lineHeight:1.35,color:'#654b3d',margin:'12px auto 18px'}}>Derrière Les Courriers du Cœur</h2>
        <p style={{fontSize:16,lineHeight:1.8,color:'#654b3d',maxWidth:700,margin:'0 auto 14px'}}>Je suis Anne-Laure, maman de deux enfants, professionnelle des ressources humaines et recruteuse de métier. Par passion pour l’humain et l’envie de mieux le comprendre, j’ai également suivi des formations en psychologie. Mon parcours et les histoires rencontrées m’ont appris combien une écoute sincère peut compter.</p>
        <p style={{fontSize:16,lineHeight:1.8,color:'#654b3d',maxWidth:700,margin:'0 auto'}}>J’ai créé <strong>Les Courriers du Cœur</strong> comme un espace de partage fondé sur <strong>l’anonymat, la bienveillance et l’absence de jugement</strong>. Chacun peut y déposer ses mots, lire d’autres témoignages et trouver du soutien à son rythme. Ici, chaque histoire mérite d’être entendue.</p>
      </section>

      <section className="cdc-community">
        <div><p>Parce que<br /><em>vos mots comptent</em></p><span>♡</span></div>
        <div><blockquote>« Ici, chaque histoire est une lumière<br />pour quelqu’un d’autre. »</blockquote><a className="cdc-community-button" href="/compte"><UsersRound size={18} /> Rejoindre la communauté</a></div>
      </section>
    </main>
  )
}
