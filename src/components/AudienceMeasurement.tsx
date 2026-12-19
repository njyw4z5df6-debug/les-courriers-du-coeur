import { useEffect, useState } from 'react'
import {
  audiencePage, readAudiencePreference, saveAudiencePreference, updateAudienceMeasurement,
  type AudiencePreference,
} from '../lib/audienceMeasurement'
import { updatePaidArrival, clearPaidArrival } from '../lib/paidSignupAnalytics'
import { clearPendingPaidSignup, syncPendingPaidSignupContext } from '../lib/pendingPaidSignup'
import './audienceMeasurement.css'

export function AudienceMeasurement({ path, settingsOpen, onClose }: {
  path: string
  settingsOpen: boolean
  onClose: () => void
}) {
  const [preference, setPreference] = useState(readAudiencePreference)

  useEffect(() => {
    updateAudienceMeasurement(preference, path)
    updatePaidArrival()
    syncPendingPaidSignupContext()
  }, [path, preference])

  useEffect(() => {
    const clear = () => { clearPaidArrival(); clearPendingPaidSignup() }
    const sync = () => {
      const current = readAudiencePreference()
      setPreference(current)
      if (current !== 'accepted') clear()
    }
    const onHash = () => { if (location.hash) clearPaidArrival(); syncPendingPaidSignupContext() }
    const onAuth = () => { if (path === '/') clearPaidArrival() }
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
    saveAudiencePreference(choice)
    if (choice === 'accepted') updatePaidArrival()
    else { clearPaidArrival(); clearPendingPaidSignup() }
    window.dispatchEvent(new Event('cdc-audience-changed'))
    updateAudienceMeasurement(choice, path)
    setPreference(choice)
    onClose()
  }

  if (!settingsOpen && (preference || !audiencePage(path))) return null
  return (
    <section className="audience-preferences" aria-labelledby="audience-preferences-title">
      <h2 id="audience-preferences-title">Mesure d’audience</h2>
      <p>Avec votre accord, Google Analytics et Vercel Analytics mesurent d’où viennent les visites, les rubriques publiques consultées et des statistiques d’inscription, dont des inscriptions issues de nos annonces, sans transmettre vos écrits ni votre pseudonyme. Vous pouvez revoir votre choix dans « Préférences de mesure » en bas de page.</p>
      <div>
        <button type="button" onClick={() => choose('refused')}>Refuser</button>
        <button type="button" onClick={() => choose('accepted')}>Accepter</button>
        {settingsOpen && preference && <button type="button" onClick={onClose}>Fermer</button>}
      </div>
    </section>
  )
}
