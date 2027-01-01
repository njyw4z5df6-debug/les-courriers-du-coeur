// Isolated origin ONLY. Never import into the member application.
// The supplied origin must not share authentication cookies or storage.
const DESTINATION = /^(AW-\d{5,20})\/[A-Za-z0-9_-]{5,100}$/
const EVENT_ID = /^[a-f0-9]{32}$/
const CLICK = /^[A-Za-z0-9_-]{6,300}$/
const CLICK_KEYS = ['gclid', 'gbraid', 'wbraid']

export function createGoogleTagTransport({browser, document, origin, destination, enabled = false, consent, timeoutMs = 8000}) {
  const match = DESTINATION.exec(destination || '')
  let used = false
  return async function emit(command, event, payload) {
    if (!enabled || used || !match || consent() !== true || browser.location.origin !== origin ||
        browser.location.pathname !== '/confirmation' || browser.location.hash ||
        document.referrer || command !== 'event' || event !== 'conversion' ||
        payload?.send_to !== destination || !EVENT_ID.test(payload.transaction_id || '') ||
        Object.keys(payload).sort().join(',') !== 'send_to,transaction_id') throw new Error('Rejected conversion')
    const query = new URLSearchParams(browser.location.search)
    if ([...query].length !== 1 || !CLICK_KEYS.includes([...query.keys()][0]) ||
        !CLICK.test([...query.values()][0])) throw new Error('No eligible attribution')
    // Refuse to coexist with any other tag or tag-manager queue.
    if (browser.dataLayer || document.querySelector('script[src*="googletagmanager.com"]')) throw new Error('Existing tag')
    used = true
    browser.dataLayer = []
    // Google documents an Arguments object queue.
    // eslint-disable-next-line prefer-rest-params
    function gtag() { browser.dataLayer.push(arguments) }
    const clean = origin + '/confirmation'
    gtag('consent', 'default', {
      ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied',
    })
    gtag('consent', 'update', {ad_storage:'granted', ad_user_data:'granted'})
    gtag('js', new Date())
    gtag('config', match[1], {
      send_page_view:false, allow_google_signals:false, allow_ad_personalization_signals:false,
      page_location:clean, page_referrer:'', page_title:'Confirmation',
    })
    const script = document.createElement('script')
    script.async = true
    script.referrerPolicy = 'no-referrer'
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + match[1]
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Tag load timeout')), timeoutMs)
      script.onload = () => {clearTimeout(timer); resolve()}
      script.onerror = () => {clearTimeout(timer); reject(new Error('Tag load failed'))}
      document.head.append(script)
    })
    if (consent() !== true) {
      gtag('consent','update',{ad_storage:'denied',ad_user_data:'denied'})
      throw new Error('Consent withdrawn')
    }
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('No tag callback')), timeoutMs)
      gtag('event','conversion',{
        send_to: destination, transaction_id:payload.transaction_id,
        page_location:clean, page_referrer:'', page_title:'Confirmation',
        event_callback: () => {clearTimeout(timer); resolve()}, event_timeout:timeoutMs,
      })
    })
    // A callback is not confirmation from Google Ads or proof of attribution.
  }
}
