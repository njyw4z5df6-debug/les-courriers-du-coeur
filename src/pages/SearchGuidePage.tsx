import { ReadAloud } from '../components/ReadAloud'
import searchArticles from '../data/searchArticles.json'
import themeGuides from '../data/themeGuides.json'
import { categories } from '../data/categories'
export const searchGuides = searchArticles
export function SearchGuidePage({ slug }: { slug: string }) {
 const guide = searchGuides.find(item => item.slug === slug)
 if (!guide) return null
 const linkedThemes = categories.filter(({ themeSlug }) => {
   if (!themeSlug) return false
   const theme = themeGuides[themeSlug as keyof typeof themeGuides]
   return theme && 'relatedGuides' in theme && theme.relatedGuides.includes(slug)
 })
 const primaryTheme = categories.find(({ themeSlug }) => themeSlug && themeSlug === guide.category)?.themeSlug
   ?? (linkedThemes.length === 1 ? linkedThemes[0].themeSlug : undefined)
 const otherThemes = linkedThemes.filter(({ themeSlug }) => themeSlug !== primaryTheme)
 return <main style={{maxWidth:820,margin:'40px auto 70px',padding:'0 20px',color:'#654b3d',lineHeight:1.8}}>
 <p style={{fontSize:13,letterSpacing:2,color:'#ad805f'}}>LES COURRIERS DU CŒUR · COMPRENDRE ET PARTAGER</p>
 <h1 style={{fontFamily:'Georgia,serif',fontSize:'clamp(29px,5vw,42px)',lineHeight:1.2}}>{guide.title}</h1>
 <ReadAloud text={[guide.title, guide.description, ...guide.sections.flat()].join("\n\n")} subject="ce guide" />
 <p style={{fontSize:18}}>{guide.description}</p>
 {guide.sections.map(([heading,body])=><section key={heading} style={{marginTop:28}}><h2 style={{fontFamily:'Georgia,serif',fontSize:24}}>{heading}</h2><p>{body}</p></section>)}
 <p style={{marginTop:34,padding:18,background:'#fff8f0',borderRadius:14}}>Vous souhaitez découvrir d’autres expériences ? {primaryTheme ? <a href={'/themes/' + primaryTheme}>Explorer les témoignages sur ce thème</a> : <a href="/#categories">Explorer les thèmes</a>}. {slug === 'solitude-apres-divorce'
   ? <><a href="/ecrire">Mettre des mots sur l’après-divorce</a>. Vous pouvez écrire sous un pseudonyme, après avoir créé un compte.</>
   : <>Vous pouvez aussi <a href="/ecrire">{slug === 'perdre-un-parent-a-l-age-adulte' ? 'écrire sous un pseudonyme' : 'partager votre histoire'}</a> à votre rythme.</>}</p>
 <nav aria-label="Poursuivre la lecture">
   <ul>
     {otherThemes.map(theme => <li key={theme.themeSlug}><a href={'/themes/' + theme.themeSlug}>{theme.name}</a></li>)}
     <li><a href="/ressources">Découvrir les Ressources du Cœur</a></li>
   </ul>
 </nav>
 <nav aria-label="Autres sujets" style={{marginTop:24}}><h2>À découvrir aussi</h2>{searchGuides.filter(item=>item.slug!==slug).map(item=><p key={item.slug}><a href={'/guides/'+item.slug}>{item.title}</a></p>)}</nav>
 </main>
}
