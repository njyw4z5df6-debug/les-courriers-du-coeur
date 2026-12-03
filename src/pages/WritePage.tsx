import { DictationField } from '../components/DictationField'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { PenLine } from 'lucide-react'
import { track } from '@vercel/analytics'
import { categories, categoryStorage } from '../data/categories'
import { getFreshUserSession, getUserSession } from '../lib/userAuth'

export function WritePage() {
  const session = getUserSession()
  const [categorie, setCategorie] = useState(categories[0].name)
  const [message, setMessage] = useState('')
  const [status, setStatus] = useState('')
  const [loading, setLoading] = useState(false)
  const url = import.meta.env.VITE_SUPABASE_URL
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY

  if (!session) return (
    <main className="account-shell">
      <section className="account-card">
        <div className="account-icon"><PenLine /></div>
        <p className="script-label">Votre courrier</p>
        <h1>Écrire mon courrier</h1>
        <p className="account-copy">Quelques lignes suffisent pour commencer. Votre adresse e-mail reste privée. Seul votre pseudonyme s’affiche et votre courrier est relu avant d’être publié.</p>
        <div className="account-actions">
          <a className="button button-primary" href="/compte?retour=ecrire&amp;mode=inscription">Créer mon compte pour écrire</a>
        </div>
        <p className="account-copy">Déjà membre ? <a href="/compte?retour=ecrire">Me connecter pour écrire</a>.</p>
      </section>
    </main>
  )

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!session || loading || !message.trim()) return
    track('courrier_envoi_tentative')
    setLoading(true); setStatus('')
    try {
      const fresh = await getFreshUserSession()
      if (!fresh) {
        track('courrier_envoi_echec')
        setStatus('Votre session n’a pas pu être renouvelée. Réessayez ou reconnectez-vous. Copiez votre texte avant de quitter cette page.')
        return
      }
      const response = await fetch(url + '/rest/v1/courriers', {
        method: 'POST',
        headers: { apikey: key, Authorization: 'Bearer ' + fresh.accessToken, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({ pseudo: fresh.pseudo, categorie: categoryStorage(categorie), message: message.trim(), avatar: fresh.avatar || 'fleur', statut: 'en_attente', valide: false }),
      })
      if (!response.ok) throw new Error()
      track('courrier_envoi_reussi')
      setMessage('')
      setStatus('♡ Merci. Votre courrier a bien été envoyé et sera publié après modération.')
    } catch { track('courrier_envoi_echec'); setStatus('Votre courrier n’a pas pu être envoyé pour le moment.') }
    finally { setLoading(false) }
  }

  return <main className="account-shell" id="formulaire-courrier"><section className="account-card write-card"><div className="account-icon"><PenLine /></div><p className="script-label">Déposer ses mots</p><h1>Écrire mon courrier</h1><p className="account-copy">Vous publiez sous le pseudonyme <strong>{session.pseudo}</strong>. Choisissez la catégorie qui correspond à votre courrier.</p><form className="account-form" onSubmit={submit}><label><span>Catégorie</span><select value={categorie} onChange={(e)=>setCategorie(e.target.value)} required>{categories.map((item)=><option key={item.name} value={item.name}>{item.name}</option>)}</select></label>{categorie === 'Idées noires & détresse psychologique' && <div role="note" style={{padding: '15px 17px', border: '1px solid #e5d6c8', borderRadius: 12, background: '#fff9f2', color: '#624d44', fontSize: 13, lineHeight: 1.65, textAlign: 'left'}}><strong>Vous n’avez pas à traverser cela seul(e).</strong><p style={{margin: '6px 0'}}>Cet espace accueille vos mots avec bienveillance, mais ne remplace pas une aide immédiate.</p><p style={{margin: 0}}>Si vous êtes en détresse ou avez des pensées suicidaires, vous pouvez appeler gratuitement le <a href="tel:3114" style={{fontWeight: 700, color: '#805341'}}>3114</a>, 24 h/24 et 7 j/7. En cas de danger immédiat, appelez le <a href="tel:112" style={{fontWeight: 700, color: '#805341'}}>112</a>.</p></div>}<div role="note" style={{padding: '12px 15px', border: '1px solid #e5d6c8', borderRadius: 12, fontSize: 13, lineHeight: 1.65}}><strong>Protégeons la vie privée de chacun.</strong><p>Évitez les noms, adresses, établissements scolaires, dates précises et autres détails permettant de reconnaître une personne, notamment un enfant. Exprimez votre vécu et vos émotions sans exposer les informations confidentielles de tiers.</p></div><label htmlFor="courrier-message"><span>Votre courrier</span></label><DictationField id="courrier-message" value={message} onValueChange={setMessage} rows={10} maxLength={5000} placeholder="Écrivez ici, à votre rythme…" required /><button className="button button-primary account-submit" type="submit" disabled={loading}>{loading ? 'Envoi…' : 'Envoyer mon courrier'}</button></form>{status && <p className="account-status">{status}</p>}</section></main>
}
