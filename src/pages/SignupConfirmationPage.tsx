import { useEffect } from 'react'
import { recordSignupConfirmation, readAdPreference, stopAdsMeasurement } from '../lib/googleAdsMeasurement'

export function SignupConfirmationPage() {
  useEffect(() => {
    document.title = 'Votre espace — Les Courriers du Cœur'
    recordSignupConfirmation()
    const sync = () => { if (!readAdPreference()) stopAdsMeasurement() }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  return (
    <main style={{ maxWidth: 680, margin: '0 auto', padding: '64px 24px', minHeight: '70vh', textAlign: 'center' }}>
      <p>Les Courriers du Cœur</p>
      <h1>Retrouvez votre espace</h1>
      <p>Accédez à votre compte pour continuer votre visite.</p>
      <a className="button button-primary" href="/compte" referrerPolicy="no-referrer">Accéder à mon compte</a>
    </main>
  )
}
