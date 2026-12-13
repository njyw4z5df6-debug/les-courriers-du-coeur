import { useEffect, useState } from 'react'
import {
  audiencePage, readAudiencePreference, saveAudiencePreference, updateAudienceMeasurement,
  type AudiencePreference,
} from '../lib/audienceMeasurement'
import { adsMeasurementEnabled, readAdPreference, saveAdPreference, measureAdLanding, stopAdsMeasurement } from '../lib/googleAdsMeasurement'
import { isNeutralAdLanding } from '../lib/googleAdsPolicy'
import { updatePaidArrival, clearPaidArrival } from '../lib/paidSignupAnalytics'
import { clearPendingPaidSignup, syncPendingPaidSignupContext } from '../lib/pendingPaidSignup'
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
    updatePaidArrival()
    syncPendingPaidSignupContext()
    if (readAdPreference() && path === '/' && isNeutralAdLanding(new URL(location.href))) measureAdLanding()
    else if (!readAdPreference() || path !== '/compte' || location.search || location.hash) stopAdsMeasurement()
  }, [path, preference])

  useEffect(() => {
    const sync = () => { setPreference(readAudiencePreference()); setAdsAllowed(readAdPreference()); if (!readAdPreference()) stopAdsMeasurement(); if (readAudiencePreference() !== 'accepted') { clearPaidArrival(); clearPendingPaidSignup() } }
    const stopOnPrivateNavigation = () => { if (location.hash) { stopAdsMeasurement(); clearPaidArrival() }; syncPendingPaidSignupContext() }
    const stopOnCafe = () => { stopAdsMeasurement(); clearPaidArrival(); clearPendingPaidSignup() }
    const stopOnAuth = () => { if (path === '/') { stopAdsMeasurement(); clearPaidArrival() } }
    window.addEventListener('storage', sync)
    window.addEventListener('hashchange', stopOnPrivateNavigation)
    window.addEventListener('cdc-open-cafe', stopOnCafe)
    window.addEventListener('cdc-auth-changed', stopOnAuth)
    return () => { window.removeEventListener('storage', sync); window.removeEventListener('hashchange', stopOnPrivateNavigation); window.removeEventListener('cdc-open-cafe', stopOnCafe); window.removeEventListener('cdc-auth-changed', stopOnAuth) }
  }, [path])

  function choose(choice: AudiencePreference) {
    saveAudiencePreference(choice)
    if (choice === 'accepted') updatePaidArrival()
    else { clearPaidArrival(); clearPendingPaidSignup() }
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
