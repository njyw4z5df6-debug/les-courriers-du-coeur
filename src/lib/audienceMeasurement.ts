import { SITE_HOST, SITE_URL } from '../config/site'

const MEASUREMENT_ID = 'G-DSK6J4P315'
const PREFERENCE_KEY = 'cdc_audience_preference'
const PREFERENCE_DURATION = 180 * 24 * 60 * 60
const DISABLE_KEY = `ga-disable-${MEASUREMENT_ID}` as const
const STREAM_COOKIE = `_ga_${MEASUREMENT_ID.slice(2)}`
const SCRIPT_ID = 'cdc-google-analytics'

export type AudiencePreference = 'accepted' | 'refused'
type AnalyticsWindow = Window & {
  dataLayer?: IArguments[]
  [DISABLE_KEY]?: boolean
}

const pages: Record<string, string> = {
  '/': 'Accueil',
  '/plumes': 'La Plume du Jour',
  '/guides': 'Guides',
  '/themes': 'Thèmes',
  '/comprendre': 'Articles',
  '/ressources': 'Les Ressources du Cœur',
}

export function audiencePage(path: string) {
  const section = path === '/' ? '/' : '/' + path.split('/')[1]
  return Object.hasOwn(pages, section) ? { location: SITE_URL + section, title: pages[section] } : null
}

export function readAudiencePreference(): AudiencePreference | null {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFERENCE_KEY) || 'null')
    if (typeof saved?.expiresAt !== 'number' || saved.expiresAt <= Date.now()) return null
    if (saved.choice === 'refused') return 'refused'
    // Previously the notice only mentioned Google Analytics. Renew acceptance for the expanded notice.
    return saved.choice === 'accepted' && saved.version === 3 && saved.adult === true ? 'accepted' : null
  } catch {
    return null
  }
}

export function saveAudiencePreference(choice: AudiencePreference, adult = false) {
  if (choice === 'accepted' && !adult) choice = 'refused'
  try {
    localStorage.setItem(PREFERENCE_KEY, JSON.stringify({
      choice,
      version: 3,
      adult: choice === 'accepted' && adult,
      expiresAt: Date.now() + PREFERENCE_DURATION * 1000,
    }))
  } catch {
    // The preference still applies to the current page when storage is unavailable.
  }
}

function referrerOrigin() {
  if (!document.referrer) return ''
  try {
    const host = new URL(document.referrer).hostname
    if (host === SITE_HOST || host === 'lescourriersducoeur.fr') return SITE_URL + '/'
    if (host === 'instagram.com' || host.endsWith('.instagram.com')) return 'https://www.instagram.com/'
    if (host === 'facebook.com' || host.endsWith('.facebook.com')) return 'https://www.facebook.com/'
    if (/^(?:www\.)?google\.(?:fr|com)$/.test(host)) return 'https://' + host + '/'
    if (host === 'www.bing.com') return 'https://www.bing.com/'
  } catch {
    return ''
  }
  return ''
}

let lastMeasuredLocation: string | null = null

export function updateAudienceMeasurement(choice: AudiencePreference | null, path: string) {
  if (location.hostname !== SITE_HOST) return
  const browser = window as AnalyticsWindow
  const page = audiencePage(path)
  browser[DISABLE_KEY] = choice !== 'accepted' || !page

  if (choice !== 'accepted') {
    for (const name of ['_ga', STREAM_COOKIE]) {
      document.cookie = `${name}=; Path=/; Max-Age=0; Secure; SameSite=Lax`
      document.cookie = `${name}=; Domain=lescourriersducoeur.fr; Path=/; Max-Age=0; Secure; SameSite=Lax`
    }
  }

  if (browser[DISABLE_KEY] || !page || lastMeasuredLocation === page.location) return
  browser.dataLayer ??= []
  const gtag: (...values: unknown[]) => void = function () {
    // eslint-disable-next-line prefer-rest-params -- Google’s queue expects an Arguments object.
    browser.dataLayer?.push(arguments)
  }

  const attribution = new URLSearchParams(location.search)
  const source = attribution.get('utm_source')?.toLowerCase()
  const paidGoogle = source === 'google' && /^(cpc|ppc|paidsearch)$/.test(attribution.get('utm_medium') || '')
  const pageFields = {
    page_location: page.location,
    page_title: page.title,
    page_referrer: referrerOrigin(),
    ...(paidGoogle ? { campaign_source: 'google', campaign_medium: 'cpc' } : source === 'instagram' ? { campaign_source: 'instagram', campaign_medium: 'social' } : {}),
  }

  if (!document.getElementById(SCRIPT_ID)) {
    gtag('consent', 'default', {
      analytics_storage: 'granted',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
    })
    gtag('js', new Date())
    gtag('config', MEASUREMENT_ID, {
      ...pageFields,
      send_page_view: false,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      cookie_domain: 'none',
      cookie_expires: PREFERENCE_DURATION,
      cookie_update: false,
    })
    const script = document.createElement('script')
    script.id = SCRIPT_ID
    script.async = true
    script.referrerPolicy = 'no-referrer'
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + MEASUREMENT_ID
    document.head.append(script)
  }

  gtag('event', 'page_view', { ...pageFields, send_to: MEASUREMENT_ID })
  lastMeasuredLocation = page.location
}

// Fixed event names and identifiers only: never pass answers or free text.
export function measureResourceEvent(event: 'resource_start' | 'resource_complete' | 'resource_link', item: 'tool_1' | 'tool_2' | 'tool_3' | 'courriers') {
  if (location.hostname !== SITE_HOST || location.pathname.replace(/\/+$/, '') !== '/ressources' || readAudiencePreference() !== 'accepted') return
  const browser = window as AnalyticsWindow
  if (browser[DISABLE_KEY] || !browser.dataLayer) return
  function queue(...values: unknown[]) {
    // eslint-disable-next-line prefer-rest-params -- Google’s queue expects an Arguments object.
    browser.dataLayer?.push(arguments)
  }
  queue('event', event, { resource_id: item, page_location: SITE_URL + '/ressources', page_title: 'Les Ressources du Cœur', send_to: MEASUREMENT_ID })
}
