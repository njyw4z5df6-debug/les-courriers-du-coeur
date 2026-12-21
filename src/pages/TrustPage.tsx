import { useEffect } from 'react'
import { CONTACT_EMAIL, SITE_URL } from '../config/site'

export function TrustPage({ kind, onAudienceSettings }: { kind: 'privacy' | 'about'; onAudienceSettings: () => void }) {
  const title = kind === 'privacy' ? 'Confidentialité et données personnelles' : 'À propos'
  const path = kind === 'privacy' ? '/confidentialite' : '/a-propos'
  useEffect(() => {
    document.title = title + ' | Les Courriers du Cœur'
    document.querySelector('link[rel="canonical"]')?.setAttribute('href', SITE_URL + path)
    document.querySelector('meta[name="description"]')?.setAttribute('content', kind === 'privacy' ? 'Comprendre les données utilisées, les choix de mesure et vos droits.' : 'Un espace indépendant d’écriture et d’entraide sous pseudonyme.')
  }, [title, path, kind])
  return <main className="cdc-home" style={{maxWidth:820,margin:'32px auto',padding:'28px 20px 60px',lineHeight:1.75,color:'#654b3d'}}>
    <a href="/">← Retour à l’accueil</a>
    <h1 style={{fontFamily:'Georgia, serif',fontWeight:400,fontSize:'clamp(28px, 4vw, 42px)'}}>{title}</h1>
    {kind === 'privacy' ? <>
      <p>Les Courriers du Cœur est un espace indépendant d’écriture et de partage sous pseudonyme. Le pseudonyme n’est pas une garantie d’anonymat : évitez de donner des noms, adresses, coordonnées, lieux précis ou autres détails identifiants, y compris au sujet de tiers.</p>
      <h2>Compte et contenus</h2>
      <p>Le compte utilise une adresse e-mail, un pseudonyme et des identifiants de connexion. L’e-mail n’est pas affiché aux autres membres. Les courriers et réponses publiés peuvent être consultés selon les conditions d’accès du site, avec des extraits visibles sans compte. Les courriers et réponses sont soumis à modération. Le Café du Cœur fonctionne différemment : ne supposez pas que chaque publication y est relue avant diffusion.</p>
      <p>Les témoignages peuvent révéler des informations très personnelles. Vous n’êtes jamais obligé de raconter des éléments sensibles pour participer. Ne publiez pas de données de santé ou d’informations identifiantes concernant autrui.</p>
      <h2>Services techniques et mesure</h2>
      <p>Le site utilise Vercel pour l’hébergement et Supabase pour l’authentification et le stockage des données. Les préférences de notification sont accessibles depuis votre compte.</p>
      <p>Les statistiques facultatives utilisent Google Analytics et Vercel Analytics suivant votre choix. Le site configure la mesure sans transmettre le texte des courriers, les réponses, le pseudonyme ou l’e-mail. Le choix de mesure d’audience est conservé pendant 180 jours. La mesure des inscriptions issues de Google Ads est indépendante et facultative : elle utilise un signal de confirmation d’inscription et un identifiant de clic publicitaire, sans transmettre vos écrits, votre e-mail ni votre pseudonyme. Ces mesures n’équivalent pas à un anonymat garanti.</p>
      <button type="button" className="button button-secondary" onClick={onAudienceSettings}>Modifier mes préférences de mesure</button>
      <h2>Vos droits et demandes</h2>
      <p>Vous pouvez demander l’accès à vos données, leur rectification, leur effacement, la limitation du traitement, ainsi que l’opposition ou la portabilité lorsque ces droits s’appliquent. Vous pouvez retirer votre consentement à la mesure à tout moment. Pour demander la suppression de votre compte ou d’un contenu, ou exercer vos droits, écrivez à <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. Indiquez uniquement les informations nécessaires pour identifier la demande, sans communiquer de mot de passe ni de récit intime.</p>
      <p>Vous pouvez aussi adresser une réclamation à la <a href="https://www.cnil.fr/fr/agir" target="_blank" rel="noopener noreferrer">CNIL</a>.</p>
      <p>Pour comprendre le fonctionnement et la modération, consultez la page <a href="/a-propos">À propos</a>.</p>
    </> : <>
      <p>Les Courriers du Cœur est né de l’envie de proposer un endroit où déposer ses mots, sans être réduit à ce que l’on traverse. Il s’agit d’un projet personnel indépendant, porté par sa fondatrice, Anne-Laure.</p>
      <h2>Un espace d’expression et d’entraide</h2>
      <p>Vous pouvez lire des extraits, créer un compte sous pseudonyme, écrire et échanger avec d’autres membres. Chacun choisit ce qu’il souhaite partager, à son rythme.</p>
      <h2>Bienveillance et modération</h2>
      <p>Les courriers et leurs réponses sont soumis à modération avant publication. Le Café du Cœur n’est pas soumis à cette même validation préalable. Le respect s’applique partout : les insultes, menaces, discriminations et le harcèlement ne sont pas acceptés. Pour signaler un contenu, écrivez à <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> en indiquant le contenu concerné, sans recopier de données intimes.</p>
      <h2>Les limites de cet espace</h2>
      <p>Les échanges entre membres ne sont pas des consultations médicales, psychologiques ou juridiques. Le site ne remplace ni les soins ni les services d’urgence. En cas de danger ou de détresse, consultez directement la page <a href="/aide">Aide et numéros utiles</a> sans attendre une réponse.</p>
      <p>Pour savoir comment vos données et vos choix de mesure sont traités, consultez la page <a href="/confidentialite">Confidentialité</a>.</p>
    </>}
  </main>
}
