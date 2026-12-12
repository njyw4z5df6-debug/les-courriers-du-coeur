import { useEffect, useState } from 'react'
import {
  audiencePage, readAudiencePreference, saveAudiencePreference, updateAudienceMeasurement,
  type AudiencePreference,
} from '../lib/audienceMeasurement'
import { adsMeasurementEnabled, readAdPreference, saveAdPreference, measureAdLanding, stopAdsMeasurement } from '../lib/googleAdsMeasurement'
import './audienceMeasurement.css'

export function AudienceMeasurement({ path, settingsOpen, onClose }: {
  path: string
  settingsOpen: boolean
  onClose: () => void
}) {
  const [preference, setPreference] = useState(readAudiencePreference)
  const [adsAllowed, setAdsAllowed] = useState(readAdPreference)

  useEffect(() => {
    updateAudienceMeasurement(preference, path)
    if (readAdPreference()) measureAdLanding()
    else stopAdsMeasurement()
  }, [path, preference])

  useEffect(() => {
    const sync = () => { setPreference(readAudiencePreference()); setAdsAllowed(readAdPreference()); if (!readAdPreference()) stopAdsMeasurement() }
    const stopOnPrivateNavigation = () => { if (location.hash) stopAdsMeasurement() }
    window.addEventListener('storage', sync)
    window.addEventListener('hashchange', stopOnPrivateNavigation)
    return () => { window.removeEventListener('storage', sync); window.removeEventListener('hashchange', stopOnPrivateNavigation) }
  }, [])

  function choose(choice: AudiencePreference) {
    saveAudiencePreference(choice)
    if (adsMeasurementEnabled) {
      saveAdPreference(choice === 'accepted' && adsAllowed)
      if (choice === 'refused') setAdsAllowed(false)
    }
    window.dispatchEvent(new Event('cdc-audience-changed'))
    updateAudienceMeasurement(choice, path)
    if (choice === 'accepted' && adsAllowed) measureAdLanding()
    setPreference(choice)
    onClose()
  }

  if (!settingsOpen && (preference || !audiencePage(path))) return null
  return (
    <section className="audience-preferences" aria-labelledby="audience-preferences-title">
      <h2 id="audience-preferences-title">Mesure d’audience</h2>
      <p>Avec votre accord, Google Analytics et Vercel Analytics mesurent d’où viennent les visites, les rubriques publiques consultées et des statistiques d’inscription, sans transmettre vos écrits ni votre pseudonyme. Vous pouvez revoir votre choix dans « Préférences de mesure » en bas de page.</p>
      {adsMeasurementEnabled && <label className="audience-ads-choice"><input type="checkbox" checked={adsAllowed} onChange={event => setAdsAllowed(event.target.checked)} /> Autoriser aussi la mesure des inscriptions provenant de Google Ads (facultatif, sans publicité personnalisée).</label>}
      <div>
        <button type="button" onClick={() => choose('refused')}>Refuser</button>
        <button type="button" onClick={() => choose('accepted')}>Accepter</button>
        {settingsOpen && preference && <button type="button" onClick={onClose}>Fermer</button>}
      </div>
    </section>
  )
}
