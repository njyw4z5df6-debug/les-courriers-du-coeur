import { DictationField } from '../components/DictationField'
import { useEffect, useRef, useState } from 'react'
import { courrierPhotoUploadsEnabled, prepareCourrierPhoto } from '../lib/courrierPhotos'
import type { FormEvent } from 'react'
import { PenLine } from 'lucide-react'
import { categories, categoryStorage } from '../data/categories'
import { getFreshUserSession, getUserSession } from '../lib/userAuth'

export function WritePage() {
  const session = getUserSession()
  const [categorie, setCategorie] = useState(categories[0].name)
  const [message, setMessage] = useState('')
  const [sensitiveConsent, setSensitiveConsent] = useState(false)
  const [status, setStatus] = useState('')
  const [loading, setLoading] = useState(false)
  const [photo, setPhoto] = useState<File | null>(null)
  const [photoPreview, setPhotoPreview] = useState('')
  const [photoError, setPhotoError] = useState('')
  const [preparingPhoto, setPreparingPhoto] = useState(false)
  const photoSelection = useRef(0)
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => () => {
    if (photoPreview) URL.revokeObjectURL(photoPreview)
  }, [photoPreview])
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
    if (!session || loading || preparingPhoto || !message.trim() || !sensitiveConsent) return
    setLoading(true); setStatus('')
    try {
      const fresh = await getFreshUserSession()
      if (!fresh) {
        setStatus('Votre session n’a pas pu être renouvelée. Réessayez ou reconnectez-vous. Copiez votre texte avant de quitter cette page.')
        return
      }
      const consent = await fetch(url + '/rest/v1/rpc/cdc_record_courrier_consent', {
        method: 'POST',
        headers: { apikey: key, Authorization: 'Bearer ' + fresh.accessToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_version: '2026-12-21-v1' }),
      })
      if (!consent.ok) { setStatus('Le consentement n’a pas pu être enregistré. Votre texte est conservé. Réessayez.'); return }
      const response = photo && courrierPhotoUploadsEnabled
        ? await fetch('/api/admin-courriers?feature=courrier-photo', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + fresh.accessToken, 'Content-Type': 'application/json' },
          body: JSON.stringify({ categorie: categoryStorage(categorie), message: message.trim(), photo: await encodePhoto(photo) }),
        })
        : await fetch(url + '/rest/v1/courriers', {
        method: 'POST',
        headers: { apikey: key, Authorization: 'Bearer ' + fresh.accessToken, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({ pseudo: fresh.pseudo, categorie: categoryStorage(categorie), message: message.trim(), avatar: fresh.avatar || 'fleur', statut: 'en_attente', valide: false }),
      })
      if (!response.ok) {
        if (photo) {
          const error = await response.json().catch(() => null)
          setStatus(typeof error?.error === 'string' ? error.error : 'La photo n’a pas pu être envoyée. Votre texte est conservé.')
          return
        }
        throw new Error()
      }
      setPhoto(null)
      setPhotoPreview('')
      setPhotoError('')
      if (inputRef.current) inputRef.current.value = ''
      setMessage('')
      setSensitiveConsent(false)
      setStatus('♡ Merci. Votre courrier a bien été envoyé et sera publié après modération.')
    } catch { setStatus('Votre courrier n’a pas pu être envoyé pour le moment.') }
    finally { setLoading(false) }
  }

  return <main className="account-shell" id="formulaire-courrier"><section className="account-card write-card"><div className="account-icon"><PenLine /></div><p className="script-label">Déposer ses mots</p><h1>Écrire mon courrier</h1><p className="account-copy">Vous publiez sous le pseudonyme <strong>{session.pseudo}</strong>. Choisissez la catégorie qui correspond à votre courrier.</p><form className="account-form" onSubmit={submit}><label><span>Catégorie</span><select value={categorie} onChange={(e)=>{setCategorie(e.target.value); setSensitiveConsent(false)}} required>{categories.map((item)=><option key={item.name} value={item.name}>{item.name}</option>)}</select></label>{categorie === 'Idées noires & détresse psychologique' && <div role="note" style={{padding: '15px 17px', border: '1px solid #e5d6c8', borderRadius: 12, background: '#fff9f2', color: '#624d44', fontSize: 13, lineHeight: 1.65, textAlign: 'left'}}><strong>Vous n’avez pas à traverser cela seul(e).</strong><p style={{margin: '6px 0'}}>Cet espace accueille vos mots avec bienveillance, mais ne remplace pas une aide immédiate.</p><p style={{margin: 0}}>Si vous êtes en détresse ou avez des pensées suicidaires, vous pouvez appeler gratuitement le <a href="tel:3114" style={{fontWeight: 700, color: '#805341'}}>3114</a>, 24 h/24 et 7 j/7. En cas de danger immédiat, appelez le <a href="tel:112" style={{fontWeight: 700, color: '#805341'}}>112</a>.</p></div>}<div role="note" style={{padding: '12px 15px', border: '1px solid #e5d6c8', borderRadius: 12, fontSize: 13, lineHeight: 1.65}}><strong>Avant de publier, protégeons la vie privée de chacun.</strong><p>Votre texte n’est pas une conversation privée : un extrait peut être lu sans compte et le courrier complet par les membres après modération. Vous pouvez choisir de ne pas publier ou demander le retrait. Consultez les <a href="/regles-utilisation" target="_blank" rel="noopener noreferrer">règles d’utilisation</a> et la <a href="/confidentialite" target="_blank" rel="noopener noreferrer">confidentialité</a>.</p><p>Évitez les noms, adresses, établissements scolaires, dates précises et autres détails permettant de reconnaître une personne, notamment un enfant. Exprimez votre vécu et vos émotions sans exposer les informations confidentielles de tiers.</p></div><label htmlFor="courrier-message"><span>Votre courrier</span></label><DictationField id="courrier-message" value={message} onValueChange={value => { setMessage(value); setSensitiveConsent(false) }} rows={10} maxLength={5000} placeholder="Écrivez ici, à votre rythme…" required />
      {!courrierPhotoUploadsEnabled && <p className="account-copy">L’ajout de nouvelles photos est temporairement suspendu pour renforcer la confidentialité. Vous pouvez envoyer votre texte seul.</p>}
      {courrierPhotoUploadsEnabled && <div>
        <label htmlFor="courrier-photo-input">Joindre une photo (facultatif)</label>
        <p id="courrier-photo-help" className="account-copy">JPG, PNG, WebP ou HEIC si votre appareil le permet. Pas de visage reconnaissable ni d’information personnelle. La photo est relue séparément et n’est visible qu’avec le courrier publié, pour les membres connectés.</p>
        <input ref={inputRef} className="courrier-photo-input" id="courrier-photo-input" type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif" aria-describedby="courrier-photo-help" disabled={loading}
          onChange={async (event) => {
            const input = event.currentTarget
            const file = input.files?.[0]
            const selection = ++photoSelection.current
            setSensitiveConsent(false)
            setPhotoError('')
            setPhotoPreview('')
            setPhoto(null)
            setPreparingPhoto(!!file)
            if (!file) return
            try {
              const prepared = await prepareCourrierPhoto(file)
              if (selection !== photoSelection.current) return
              setPhoto(prepared)
              setPhotoPreview(URL.createObjectURL(prepared))
            } catch (error) {
              if (selection !== photoSelection.current) return
              input.value = ''
              setPhotoError(error instanceof Error ? error.message : 'Photo indisponible. Vous pouvez envoyer votre texte seul.')
            } finally {
              if (selection === photoSelection.current) setPreparingPhoto(false)
            }
          }} />
        {preparingPhoto && <p role="status">Préparation de la photo…</p>}
        {photoError && <p role="status">{photoError}</p>}
        {photo && <div className="courrier-photo">
          {photoPreview && <img src={photoPreview} alt="Aperçu de votre photo" />}
          <button type="button" className="button button-secondary" disabled={loading} onClick={() => {
            setSensitiveConsent(false); setPhoto(null); setPhotoPreview(''); if (inputRef.current) inputRef.current.value = ''
          }}>Enlever la photo</button>
        </div>}
      </div>}
      <fieldset style={{textAlign:'left',border:'1px solid #e5d6c8',borderRadius:12,padding:12}}>
        <legend>Consentement explicite pour ce courrier</legend>
        <p>Ne partagez que ce que vous souhaitez vraiment rendre accessible. Vous pouvez lire le site sans envoyer de courrier. N’indiquez pas de données sensibles concernant une autre personne. Vous pouvez renoncer à publier ou demander le retrait de votre texte via la <a href="/confidentialite" target="_blank" rel="noopener noreferrer">politique de confidentialité</a>.</p>
        <label style={{display:'flex',gap:10,alignItems:'flex-start'}}>
          <input type="checkbox" checked={sensitiveConsent} onChange={e=>setSensitiveConsent(e.target.checked)} required disabled={loading} />
          <span>Je consens expressément au traitement, à la modération et, si mon courrier est accepté, à la publication des données sensibles me concernant que je choisis de raconter dans ce courrier, y compris dans un extrait visible publiquement, ainsi que le traitement et la diffusion de ma photo éventuelle aux membres après modération distincte. Je comprends que des lecteurs peuvent recopier mes mots.</span>
        </label>
      </fieldset>
      <button className="button button-primary account-submit" type="submit" disabled={loading || preparingPhoto || !sensitiveConsent}>{loading ? 'Envoi…' : 'Envoyer mon courrier'}</button></form>{status && <p className="account-status">{status}</p>}</section></main>
}

function encodePhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = reject
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result.split(',')[1] : ''
      if (result) resolve(result)
      else reject(new Error('Photo illisible'))
    }
    reader.readAsDataURL(file)
  })
}
