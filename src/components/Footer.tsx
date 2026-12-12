import { useState } from 'react'
import { isChristmasCardsSeason } from '../lib/christmasCards'
import { CONTACT_EMAIL, SITE_HOST, SITE_URL } from '../config/site'
import { adsMeasurementEnabled } from '../lib/googleAdsMeasurement'

export function Footer({ onAudienceSettings }: { onAudienceSettings: () => void }) {
  const [info, setInfo] = useState<'bienveillance' | 'confidentialite' | null>(null)

  return (
    <footer className={isChristmasCardsSeason() ? "site-footer christmas-footer" : "site-footer"} id="confidentialite">
      <div className="footer-brand"><span>♡</span><strong>Les Courriers <i>du Cœur</i></strong></div>
      <p>Un espace pour déposer ses mots, à son rythme et sans jugement.</p>
      <div className="footer-links">
        <button type="button" onClick={() => setInfo(info === 'bienveillance' ? null : 'bienveillance')}>Règles de bienveillance</button>
        <button type="button" onClick={() => setInfo(info === 'confidentialite' ? null : 'confidentialite')}>Confidentialité</button>
        <button type="button" onClick={onAudienceSettings}>Préférences de mesure</button>
        <a href="/aide">Aide et numéros utiles</a>
        <a href={`mailto:${CONTACT_EMAIL}`}>Nous écrire</a>
        <a href={SITE_URL} rel="home">{SITE_HOST}</a>
        <a href="https://www.instagram.com/lescourriersducoeur.fr/" target="_blank" rel="noopener noreferrer" style={{display:'inline-flex',alignItems:'center',gap:7}}><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="0.8" fill="currentColor" stroke="none" /></svg> Retrouvez-nous sur Instagram</a>
      </div>

      {info === 'bienveillance' && (
        <div className="footer-info">
          <strong>♡ Ici, on échange avec bienveillance.</strong>
          <p>Respect, écoute et absence de jugement sont essentiels. Les insultes, propos haineux, discriminatoires, humiliants, menaçants ou le harcèlement ne sont pas acceptés. Pour préserver chacun, les courriers et réponses sont modérés avant publication. Pour signaler un contenu préoccupant, utilisez le lien « Nous écrire » en indiquant le courrier concerné, sans recopier d'informations sensibles.</p>
        </div>
      )}

      {info === 'confidentialite' && (
        <div className="footer-info">
          <strong>♡ Votre histoire vous appartient.</strong>
          <p>Votre adresse e-mail n’est pas affichée publiquement : seul votre pseudonyme apparaît sur le site. Évitez de partager dans vos courriers des informations permettant de vous identifier ou d’identifier une autre personne. Les contenus publiés restent accessibles aux membres selon les conditions d’accès du site.</p>
          <p>Si vous l’acceptez, Google Analytics et Vercel Analytics mesurent la provenance des visites, les rubriques publiques consultées et des statistiques d’inscription. Aucun texte de courrier, réponse, pseudonyme ou adresse e-mail n’est envoyé à ces outils par le site. Retrouvez votre choix dans « Préférences de mesure ».</p>
          {adsMeasurementEnabled && <p>Avec votre autorisation distincte, Google Ads peut mesurer une inscription issue d’une annonce, sans publicité personnalisée ni transmission d’écrits, de coordonnées ou de pseudonymes. Cette mesure est limitée au parcours direct d’inscription et peut être désactivée dans vos préférences.</p>}
        </div>
      )}

      <p className="copyright">© {new Date().getFullYear()} Les Courriers du Cœur · Fait avec douceur</p>
    </footer>
  )
}
