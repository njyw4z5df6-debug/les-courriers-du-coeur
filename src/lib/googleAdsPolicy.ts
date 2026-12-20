// Internal attribution only: no Google Ads tag, conversion destination or network call.
export const ADS_CLICK_MAX_AGE = 30 * 60 * 1000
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
  return url.pathname === '/compte' && !url.hash && (!url.search || url.search === '?mode=inscription')
}

export function isFreshTimestamp(raw: string | null, maxAge: number, now = Date.now()): boolean {
  if (!raw || !/^\d+$/.test(raw)) return false
  const timestamp = Number(raw)
  return Number.isSafeInteger(timestamp) && timestamp > 0 && timestamp <= now && now - timestamp < maxAge
}
