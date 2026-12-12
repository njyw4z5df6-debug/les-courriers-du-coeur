import { SITE_URL, SITE_HOST } from '../config/site'
import { getUserSession } from './userAuth'
import { ADS_TAG_ID, ADS_SIGNUP_DESTINATION, ADS_PREF_KEY, ADS_CLICK_KEY, ADS_PREF_TTL, isNeutralAdLanding, parseAdPreference, mayMeasureSignup } from './googleAdsPolicy'

// Off by default. Enable only following Google tag/automatic event settings review and a staged privacy test.
export const adsMeasurementEnabled = import.meta.env.VITE_GOOGLE_ADS_MEASUREMENT_ENABLED === 'true'
const TAG_ID = 'cdc-google-ads'
const CLICK_MAX_AGE = 30 * 60 * 1000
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
    try { sessionStorage.removeItem(ADS_CLICK_KEY) } catch { /* unavailable */ }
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
  if (document.getElementById(TAG_ID)) queue('consent', 'update', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' })
}

const privacySettings = {
  send_page_view: false, allow_ad_personalization_signals: false,
  restricted_data_processing: true, user_data: {}, page_referrer: '',
}
function loadAdsTag(page: '/' | '/compte') {
  if (!readAdPreference() || location.hostname !== SITE_HOST) return false
  if (!document.getElementById(TAG_ID)) {
    queue('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' })
    // No user-provided data, personalized advertising or enhanced conversion collection.
    queue('consent', 'update', { ad_storage: 'granted', ad_user_data: 'denied', ad_personalization: 'denied' })
    queue('js', new Date())
    queue('config', ADS_TAG_ID, { ...privacySettings, page_location: SITE_URL + page + (page === '/' ? location.search : ''), page_title: page === '/' ? 'Accueil' : 'Inscription' })
    const script = document.createElement('script')
    script.id = TAG_ID
    script.async = true
    script.referrerPolicy = 'no-referrer'
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + ADS_TAG_ID
    document.head.append(script)
  }
  return true
}

// Never record paths, search terms, article ids, emails, pseudonyms or click identifiers ourselves.
export function measureAdLanding() {
  if (!adsMeasurementEnabled || !readAdPreference() || getUserSession() || location.hostname !== SITE_HOST || !isNeutralAdLanding(new URL(location.href))) return
  try { sessionStorage.setItem(ADS_CLICK_KEY, String(Date.now())) } catch { return }
  loadAdsTag('/')
}

// Called only following authenticated successful signup; no raw identities or data from the form.
export function measureConfirmedSignup() {
  let hasAdLanding: boolean
  try {
    const recorded = Number(sessionStorage.getItem(ADS_CLICK_KEY))
    hasAdLanding = recorded > 0 && recorded <= Date.now() && Date.now() - recorded < CLICK_MAX_AGE
  } catch { return }
  if (sent || location.hostname !== SITE_HOST || !mayMeasureSignup({ enabled: adsMeasurementEnabled, consent: readAdPreference(), hasAdLanding, url: new URL(location.href) })) return
  if (!loadAdsTag('/compte')) return
  sent = true
  try { sessionStorage.removeItem(ADS_CLICK_KEY) } catch { /* in-memory duplicate guard */ }
  queue('event', 'conversion', { ...privacySettings, send_to: ADS_SIGNUP_DESTINATION, page_location: SITE_URL + '/compte', page_title: 'Inscription' })
}
