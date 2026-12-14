// Privacy boundary: only a neutral acquisition path, never a testimony or content page.
export const ADS_TAG_ID = 'AW-18531105451'
export const ADS_SIGNUP_DESTINATION = ADS_TAG_ID + '/8TIxCK_u_MkdEKv1qIRF'
export const ADS_PREF_KEY = 'cdc_ads_measurement'
export const ADS_CLICK_KEY = 'cdc_ads_acquisition'
export const ADS_CONFIRMATION_KEY = 'cdc_ads_signup_confirmation'
export const ADS_CONFIRMATION_PATH = '/confirmation-inscription'
export const ADS_CLICK_MAX_AGE = 30 * 60 * 1000
export const ADS_CONFIRMATION_MAX_AGE = 2 * 60 * 1000
export const ADS_PREF_TTL = 180 * 24 * 60 * 60 * 1000
const CLICK_FIELDS = ['gclid', 'gbraid', 'wbraid'] as const
const safeField = (key: string, value: string) => {
  if ((CLICK_FIELDS as readonly string[]).includes(key)) return /^[A-Za-z0-9_-]{6,300}$/.test(value)
  if (key === 'gad_source' || key === 'gad_campaignid' || key === 'utm_id') return /^\d{1,25}$/.test(value)
  if (key === 'utm_source') return value === 'google'
  if (key === 'utm_medium') return /^(cpc|ppc|paidsearch)$/.test(value)
  return false
}

export function isNeutralAdLanding(url: URL): boolean {
  if (url.pathname !== '/' || url.hash) return false
  return [...url.searchParams.entries()].every(([key, value]) => url.searchParams.getAll(key).length === 1 && safeField(key, value)) &&
    CLICK_FIELDS.filter(key => safeField(key, url.searchParams.get(key) || '')).length === 1
}

export function isNeutralSignupUrl(url: URL): boolean {
  return url.pathname === '/compte' && !url.search && !url.hash
}

export function parseAdPreference(raw: string | null, now = Date.now()): boolean {
  try {
    const data = JSON.parse(raw || 'null')
    return data?.allowed === true && data?.version === 1 && typeof data.expiresAt === 'number' && data.expiresAt > now
  } catch { return false }
}

export function mayMeasureSignup(options: { enabled: boolean; consent: boolean; hasAdLanding: boolean; url: URL }): boolean {
  return options.enabled && options.consent && options.hasAdLanding && isNeutralSignupUrl(options.url)
}

export function isNeutralConfirmationUrl(url: URL): boolean {
  return url.pathname === ADS_CONFIRMATION_PATH && !url.search && !url.hash
}

export function isFreshTimestamp(raw: string | null, maxAge: number, now = Date.now()): boolean {
  if (!raw || !/^\d+$/.test(raw)) return false
  const timestamp = Number(raw)
  return Number.isSafeInteger(timestamp) && timestamp > 0 && timestamp <= now && now - timestamp < maxAge
}
