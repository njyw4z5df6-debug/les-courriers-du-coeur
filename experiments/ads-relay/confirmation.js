(() => {
  const HOME = 'https://www.lescourriersducoeur.fr/compte'
  const API = 'https://www.lescourriersducoeur.fr/api/ads-signup-receipt'
  const destination = 'AW-18531105451/8TIxCK_u_MkdEKv1qIRF'
  const back = () => location.replace(HOME)
  const status = document.getElementById('status')
  const p = new URLSearchParams(location.hash.slice(1))
  const wasSearch = location.search
  const receipt = p.get('receipt')
  const clickKeys = ['gclid','gbraid','wbraid']
  const key = clickKeys.find(k => p.has(k))
  const click = key && p.get(key)
  // Strip receipt before loading any third-party script.
  history.replaceState(null, '', '/confirmation')
  if (document.referrer || wasSearch || [...p].length !== 2 ||
      !/^[a-f0-9]{64}$/.test(receipt || '') || !/^[A-Za-z0-9_-]{6,300}$/.test(click || '')) {
    status.textContent = 'Aucune mesure transmise.'
    return
  }
  const timer = setTimeout(back, 9000)
  ;(async () => {
    try {
      const r = await fetch(API, {method:'POST', credentials:'omit', referrerPolicy:'no-referrer',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'claim',receipt})})
      const proof = await r.json()
      if (!r.ok || !/^[0-9a-f-]{36}$/.test(proof.eventId || '')) throw new Error('Rejected')
      // This separate host contains no member session or data.
      history.replaceState(null,'','/confirmation?' + new URLSearchParams({[key]:click}))
      window.dataLayer = []
      function gtag(){window.dataLayer.push(arguments)}
      gtag('consent','default',{ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:'denied'})
      gtag('consent','update',{ad_storage:'granted',ad_user_data:'granted'})
      gtag('js',new Date())
      gtag('config','AW-18531105451',{send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false,page_location:location.href,page_referrer:'',page_title:'Confirmation'})
      const script = document.createElement('script')
      script.async = true; script.referrerPolicy='no-referrer'
      script.src = 'https://www.googletagmanager.com/gtag/js?id=AW-18531105451'
      script.onerror = back
      script.onload = () => {
        gtag('event','conversion',{send_to:destination,transaction_id:proof.eventId,
          page_location:location.href,page_referrer:'',page_title:'Confirmation',
          event_callback:back,event_timeout:5000})
      }
      document.head.append(script)
    } catch { clearTimeout(timer); back() }
  })()
})()
