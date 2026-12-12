import { track as vercelTrack, type BeforeSendEvent } from '@vercel/analytics'
import { audiencePage, readAudiencePreference } from './audienceMeasurement'
import { SITE_HOST, SITE_URL } from '../config/site'

export function canMeasure(path: string) {
  return location.hostname === SITE_HOST && readAudiencePreference() === 'accepted'
    && (Boolean(audiencePage(path)) || path === '/compte')
}

// Never pass the exact article path, URL parameters, hash, or any free text to analytics.
// Account pageviews are suppressed; only fixed generic acquisition events are permitted.
export function filterAnalytics(event: BeforeSendEvent): BeforeSendEvent | null {
  const path = location.pathname.replace(/\/+$/, '') || '/'
  if (!canMeasure(path)) return null
  const page = audiencePage(path)
  if (!page && (path !== '/compte' || event.type !== 'event')) return null
  return { ...event, url: page?.location || SITE_URL + '/compte' }
}

type EventName = 'courrier_clic_accueil' | 'compte_tentative' | 'compte_inscription_reussie'
  | 'compte_inscription_confirmation_requise' | 'compte_connexion_reussie' | 'compte_echec'

export function track(event: EventName, properties?: { mode?: 'signup' | 'login'; origine?: 'courrier' | 'direct' | 'google_ads' }) {
  if (!canMeasure(location.pathname)) return
  const mode = properties?.mode
  const origine = properties?.origine
  const safe = {
    ...(mode === 'signup' || mode === 'login' ? { mode } : {}),
    ...(origine === 'courrier' || origine === 'direct' || (origine === 'google_ads' && event === 'compte_inscription_reussie') ? { origine } : {}),
  }
  vercelTrack(event, safe)
}
