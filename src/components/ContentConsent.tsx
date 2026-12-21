import type { ContentConsentScope } from '../lib/contentConsent'
const recipients: Record<ContentConsentScope, string> = {
  reply: 'la modération puis, si elle est validée, la diffusion de ma réponse aux membres',
  plume: 'la modération puis, si elle est validée, la diffusion de mon commentaire aux lecteurs de la Plume',
  cafe: 'la diffusion immédiate de mon message aux membres du Café et sa modération éventuelle',
  chat: 'la transmission privée de mon message à l’administration habilitée du Chat et sa conservation pour cet échange',
  voice: 'l’enregistrement de ma voix, sa transcription facultative, la transmission privée de mon vocal et de son éventuel texte à l’administration habilitée du Chat et leur conservation pour cet échange',
}
export function ContentConsent({ scope, checked, onChange, disabled = false }: { scope: ContentConsentScope; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return <div style={{gridColumn:'1 / -1',fontSize:13,padding:'10px',border:'1px solid #e6d8cc',borderRadius:10,textAlign:'left'}}>
    <label style={{display:'flex',gap:8,alignItems:'flex-start'}}>
      <input type="checkbox" checked={checked} onChange={e=>onChange(e.target.checked)} disabled={disabled} />
      <span>Je consens expressément au traitement des données sensibles me concernant que je choisis de partager, pour {recipients[scope]}.</span>
    </label>
    <p style={{margin:'6px 0 0'}}>Vous pouvez renoncer à l’envoi ou demander le retrait de votre consentement. Ne partagez pas de données sensibles concernant autrui. <a href="/confidentialite" target="_blank" rel="noopener noreferrer">Confidentialité et retrait.</a></p>
  </div>
}
