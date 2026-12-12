import { SITE_HOST } from '../config/site'
import { readAudiencePreference } from './audienceMeasurement'
import { getUserSession } from './userAuth'
import { isNeutralAdLanding, isNeutralSignupUrl, isFreshTimestamp, ADS_CLICK_MAX_AGE } from './googleAdsPolicy'

const KEY = 'cdc_paid_arrival_v1'

// No click identifier, personal information, URL, referrer or content is stored here.
export function clearPaidArrival() {
  try { sessionStorage.removeItem(KEY) } catch { /* unavailable; fail closed */ }
}

export function updatePaidArrival() {
  const url = new URL(location.href)
  if (url.hostname !== SITE_HOST || readAudiencePreference() !== 'accepted' || getUserSession()) {
    clearPaidArrival()
    return
  }
  if (isNeutralAdLanding(url)) {
    try {
      if (!isFreshTimestamp(sessionStorage.getItem(KEY), ADS_CLICK_MAX_AGE)) {
        sessionStorage.setItem(KEY, String(Date.now()))
      }
    } catch { /* unavailable; fail closed */ }
    return
  }
  if (!isNeutralSignupUrl(url)) clearPaidArrival()
}

// Invoke ONLY after an authenticated direct signup response. A marker is one-use.
// No HTTP call, no gtag, no transmission to Google Ads.
export function consumePaidSignup(direct: boolean): boolean {
  let eligible = false
  try {
    eligible = direct && location.hostname === SITE_HOST && readAudiencePreference() === 'accepted'
      && isNeutralSignupUrl(new URL(location.href)) && isFreshTimestamp(sessionStorage.getItem(KEY), ADS_CLICK_MAX_AGE)
      && Boolean(getUserSession())
    sessionStorage.removeItem(KEY)
  } catch { return false }
  return eligible
}
