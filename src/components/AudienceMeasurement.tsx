import { useEffect, useState } from 'react'
import {
  audiencePage, readAudiencePreference, saveAudiencePreference, updateAudienceMeasurement,
  type AudiencePreference,
} from '../lib/audienceMeasurement'
import { updatePaidArrival, clearPaidArrival } from '../lib/paidSignupAnalytics'
import { clearPendingPaidSignup, syncPendingPaidSignupContext } from '../lib/pendingPaidSignup'
import { adsRelayEnabled, adsPreference, saveAdsPreference, syncAdsArrival, clearAdsArrival } from '../lib/googleAdsRelay'
import { isNeutralAdLanding } from '../lib/googleAdsPolicy'
import './audienceMeasurement.css'

export function AudienceMeasurement({ path, settingsOpen, onClose }: {
  path: string
  settingsOpen: boolean
  onClose: () => void
}) {
  const [preference, setPreference] = useState(readAudiencePreference)
  const [ads, setAds] = useState(adsPreference)
  const [adult, setAdult] = useState(false)
  const showAds = adsRelayEnabled && (settingsOpen || (!ads && isNeutralAdLanding(new URL(location.href))))

  useEffect(() => {
    updateAudienceMeasurement(preference, path)
    updatePaidArrival()
    syncPendingPaidSignupContext()
    syncAdsArrival()
  }, [path, preference])

  useEffect(() => {
    const clear = () => { clearPaidArrival(); clearPendingPaidSignup(); clearAdsArrival() }
    const sync = () => {
      const current = readAudiencePreference()
      setPreference(current)
      setAds(adsPreference())
      if (current !== 'accepted') { clearPaidArrival(); clearPendingPaidSignup() }
      if (adsPreference() !== 'accepted') clearAdsArrival()
    }
    const onHash = () => { if (location.hash) clearPaidArrival(); syncPendingPaidSignupContext(); syncAdsArrival() }
    const onAuth = () => { if (path === '/') { clearPaidArrival(); clearAdsArrival() } }
    window.addEventListener('storage', sync)
    window.addEventListener('hashchange', onHash)
    window.addEventListener('cdc-open-cafe', clear)
    window.addEventListener('cdc-auth-changed', onAuth)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener('hashchange', onHash)
      window.removeEventListener('cdc-open-cafe', clear)
      window.removeEventListener('cdc-auth-changed', onAuth)
    }
  }, [path])

  function choose(choice: AudiencePreference) {
    if (choice === 'accepted' && !adult) return
    saveAudiencePreference(choice, adult)
    if (choice === 'accepted') updatePaidArrival()
    else { clearPaidArrival(); clearPendingPaidSignup() }
    window.dispatchEvent(new Event('cdc-audience-changed'))
    updateAudienceMeasurement(choice, path)
    setPreference(choice)
    onClose()
  }

  const showAudience = settingsOpen || (!preference && !!audiencePage(path))
  if (!showAudience && !showAds) return null
  return (
    <section className="audience-preferences" aria-labelledby="audience-preferences-title">
      <h2 id="audience-preferences-title">Préférences de mesure</h2>
      <p>Les mesures facultatives sont réservées aux personnes majeures. Si vous avez moins de 18 ans ou ne souhaitez pas indiquer votre âge, refusez les mesures : vous pouvez parcourir le site sans elles.</p>
      <label style={{display:'flex',gap:8,alignItems:'center',margin:'10px 0'}}><input type="checkbox" checked={adult} onChange={event => setAdult(event.target.checked)} /> Je confirme avoir 18 ans ou plus.</label>
      {showAudience && <><p>Avec votre accord, Google Analytics et Vercel Analytics mesurent d’où viennent les visites, les rubriques publiques consultées et des statistiques d’inscription, dont des inscriptions issues de nos annonces, sans transmettre vos écrits ni votre pseudonyme. Vous pouvez revoir votre choix dans « Préférences de mesure » en bas de page.</p>
      <div>
        <button type="button" onClick={() => choose('refused')}>Refuser</button>
        <button type="button" disabled={!adult} onClick={() => choose('accepted')}>Accepter</button>
      </div></>}
      {showAds && <><h2>Mesure publicitaire facultative</h2><p>Si vous acceptez, Google Ads recevra le signal de votre inscription confirmée ainsi que l’identifiant du clic publicitaire, depuis une page isolée. Google peut associer le clic à l'inscription et utiliser des cookies de mesure ainsi que des données techniques, comme l'adresse IP. Cela permet de mesurer nos annonces. Ce choix est indépendant, sans personnalisation publicitaire, sans vos écrits, votre adresse e-mail ni votre pseudonyme. Consultez <a href="https://business.safety.google/privacy/" target="_blank" rel="noreferrer">les informations de Google</a>. Vous pouvez refuser ou retirer votre accord sans perdre l’accès au site.</p><div><button type="button" onClick={() => {saveAdsPreference('refused');setAds('refused')}}>Refuser la mesure publicitaire</button><button type="button" disabled={!adult} onClick={() => {if(adult){saveAdsPreference('accepted', true);setAds('accepted')}}}>Accepter la mesure publicitaire</button></div>{settingsOpen && ads && <p>Choix actuel : {ads === 'accepted' ? 'acceptée' : 'refusée'}.</p>}</>}
      {settingsOpen && <button type="button" onClick={onClose}>Fermer</button>}
    </section>
  )
}
