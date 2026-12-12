import { SITE_URL, SITE_HOST } from '../config/site'
import { getUserSession } from './userAuth'
import { ADS_TAG_ID, ADS_SIGNUP_DESTINATION, ADS_PREF_KEY, ADS_CLICK_KEY, ADS_PREF_TTL, ADS_CLICK_MAX_AGE,
  ADS_CONFIRMATION_KEY, ADS_CONFIRMATION_PATH, ADS_CONFIRMATION_MAX_AGE,
  isNeutralAdLanding, isNeutralConfirmationUrl, isFreshTimestamp, parseAdPreference, mayMeasureSignup } from './googleAdsPolicy'

// Safety interlock: never execute a third-party advertising script on the same origin as member data.
// An isolated, independently validated implementation must replace this prototype before activation.
export const adsMeasurementEnabled = false as boolean
const TAG_ID = 'cdc-google-ads'
let configured = false
let sent = false

type AdsWindow = Window & { dataLayer?: IArguments[] }
function queue(..._values: unknown[]) {
  void _values
  const browser = window as AdsWindow
  browser.dataLayer ??= []
  // eslint-disable-next-line prefer-rest-params -- gtag consumes Arguments objects.
  browser.dataLayer.push(arguments)
}
export function readAdPreference() {
  try { return adsMeasurementEnabled && parseAdPreference(localStorage.getItem(ADS_PREF_KEY)) } catch { return false }
}

export function saveAdPreference(allowed: boolean) {
  try { localStorage.setItem(ADS_PREF_KEY, JSON.stringify({ allowed, version: 1, expiresAt: Date.now() + ADS_PREF_TTL })) } catch { /* Fail closed. */ }
  if (!allowed) {
    stopAdsMeasurement()
    for (const cookie of document.cookie.split(';')) {
      const name = cookie.trim().split('=')[0]
      if (!/^_gcl_[a-z0-9_]+$/i.test(name)) continue
      document.cookie = `${name}=; Path=/; Max-Age=0; Secure; SameSite=Lax`
      document.cookie = `${name}=; Domain=lescourriersducoeur.fr; Path=/; Max-Age=0; Secure; SameSite=Lax`
    }
  }
}

export function stopAdsMeasurement() {
  try {
    sessionStorage.removeItem(ADS_CLICK_KEY)
    sessionStorage.removeItem(ADS_CONFIRMATION_KEY)
  } catch { /* unavailable */ }
  if (configured) queue('consent', 'update', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' })
  configured = false
}

const privacySettings = {
  send_page_view: false, allow_ad_personalization_signals: false,
  restricted_data_processing: true, user_data: {}, page_referrer: '',
}
function loadAdsTag(page: '/' | typeof ADS_CONFIRMATION_PATH) {
  if (!readAdPreference() || location.hostname !== SITE_HOST) return false
  const url = new URL(location.href)
  if (page === '/' ? !isNeutralAdLanding(url) : !isNeutralConfirmationUrl(url)) return false
  if (!configured) {
    queue('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' })
    queue('consent', 'update', { ad_storage: 'granted', ad_user_data: 'denied', ad_personalization: 'denied' })
    queue('js', new Date())
    queue('config', ADS_TAG_ID, { ...privacySettings, page_location: SITE_URL + page + (page === '/' ? location.search : ''), page_title: page === '/' ? 'Accueil' : 'Inscription' })
    if (!document.getElementById(TAG_ID) && !document.getElementById('cdc-google-analytics')) {
      const script = document.createElement('script')
      script.id = TAG_ID
      script.async = true
      script.referrerPolicy = 'no-referrer'
      script.src = 'https://www.googletagmanager.com/gtag/js?id=' + ADS_TAG_ID
      document.head.append(script)
    }
    configured = true
  }
  return true
}

// Never record paths, search terms, article ids, emails, pseudonyms or click identifiers ourselves.
export function measureAdLanding() {
  if (!adsMeasurementEnabled || !readAdPreference() || getUserSession() || location.hostname !== SITE_HOST || !isNeutralAdLanding(new URL(location.href))) return
  try { sessionStorage.setItem(ADS_CLICK_KEY, String(Date.now())) } catch { return }
  loadAdsTag('/')
}

// Called only following authenticated successful signup. No advertising script is loaded on /compte.
export function prepareConfirmedSignup(): boolean {
  if (location.hostname !== SITE_HOST || !getUserSession()) return false
  try {
    const hasAdLanding = isFreshTimestamp(sessionStorage.getItem(ADS_CLICK_KEY), ADS_CLICK_MAX_AGE)
    if (!mayMeasureSignup({ enabled: adsMeasurementEnabled, consent: readAdPreference(), hasAdLanding, url: new URL(location.href) })) return false
    sessionStorage.removeItem(ADS_CLICK_KEY)
    sessionStorage.setItem(ADS_CONFIRMATION_KEY, String(Date.now()))
    return true
  } catch { return false }
}

// Consume the short-lived marker on a separate, neutral page without account/form content.
export function recordSignupConfirmation(): boolean {
  if (sent || !readAdPreference() || location.hostname !== SITE_HOST || !isNeutralConfirmationUrl(new URL(location.href)) || !getUserSession()) return false
  try {
    const eligible = isFreshTimestamp(sessionStorage.getItem(ADS_CONFIRMATION_KEY), ADS_CONFIRMATION_MAX_AGE)
    sessionStorage.removeItem(ADS_CONFIRMATION_KEY)
    if (!eligible) return false
  } catch { return false }
  if (!loadAdsTag(ADS_CONFIRMATION_PATH)) return false
  sent = true
  queue('event', 'conversion', { ...privacySettings, send_to: ADS_SIGNUP_DESTINATION, page_location: SITE_URL + ADS_CONFIRMATION_PATH, page_title: 'Inscription' })
  return true
}
