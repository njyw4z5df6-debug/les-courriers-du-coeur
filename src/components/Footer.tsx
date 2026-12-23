import { useState } from 'react'
import { isChristmasCardsSeason } from '../lib/christmasCards'
import { CONTACT_EMAIL, SITE_HOST, SITE_URL } from '../config/site'

export function Footer({ onAudienceSettings }: { onAudienceSettings: () => void }) {
  const [info, setInfo] = useState<'bienveillance' | null>(null)

  return (
    <footer className={isChristmasCardsSeason() ? "site-footer christmas-footer" : "site-footer"} id="confidentialite">
      <div className="footer-brand"><span>♡</span><strong>Les Courriers <i>du Cœur</i></strong></div>
      <p>Un espace pour déposer ses mots, à son rythme et sans jugement.</p>
      <div className="footer-links">
        <button type="button" onClick={() => setInfo(info === 'bienveillance' ? null : 'bienveillance')}>Règles de bienveillance</button>
        <a href="/regles-utilisation">Règles d’utilisation</a>
        <a href="/confidentialite">Confidentialité</a>
        <a href="/mentions-legales">Mentions légales</a>
        <a href="/a-propos">À propos</a>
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


      <p className="copyright">© {new Date().getFullYear()} Les Courriers du Cœur · Fait avec douceur</p>
    </footer>
  )
}
