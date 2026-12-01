import { useEffect, useState } from 'react'
import {
  audiencePage, readAudiencePreference, saveAudiencePreference, updateAudienceMeasurement,
  type AudiencePreference,
} from '../lib/audienceMeasurement'
import './audienceMeasurement.css'

export function AudienceMeasurement({ path, settingsOpen, onClose }: {
  path: string
  settingsOpen: boolean
  onClose: () => void
}) {
  const [preference, setPreference] = useState(readAudiencePreference)

  useEffect(() => {
    updateAudienceMeasurement(preference, path)
  }, [path, preference])

  useEffect(() => {
    const sync = () => setPreference(readAudiencePreference())
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])

  function choose(choice: AudiencePreference) {
    saveAudiencePreference(choice)
    updateAudienceMeasurement(choice, path)
    setPreference(choice)
    onClose()
  }

  if (!settingsOpen && (preference || !audiencePage(path))) return null
  return (
    <section className="audience-preferences" aria-labelledby="audience-preferences-title">
      <h2 id="audience-preferences-title">Mesure d’audience</h2>
      <p>Avec votre accord, Google Analytics mesure d’où viennent les visites et quelles rubriques publiques sont consultées. Vous pouvez revoir votre choix dans « Préférences de mesure » en bas de page.</p>
      <div>
        <button type="button" onClick={() => choose('refused')}>Refuser</button>
        <button type="button" onClick={() => choose('accepted')}>Accepter</button>
        {settingsOpen && preference && <button type="button" onClick={onClose}>Fermer</button>}
      </div>
    </section>
  )
}
