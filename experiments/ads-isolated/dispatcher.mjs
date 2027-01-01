// Test-only adapter for a separate, neutral measurement origin. No network or tag is installed here.
export function createIsolatedDispatcher({enabled=false,measurementOrigin,destination,claimReceipt,emit,now=()=>Date.now()}) {
  const accountDestination = /^AW-\d{5,20}\/[A-Za-z0-9_-]{5,100}$/
  const nonce = /^[a-f0-9]{32}$/
  const match=typeof measurementOrigin==="string"&&/^https:\/\/([a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+)$/.exec(measurementOrigin)
  const origin=match&&!/(^|\.)lescourriersducoeur\.fr$/.test(match[1])?measurementOrigin:null
  const used = new Set()
  let busy = false
  return async function dispatch({url,referrer="",consent=false,receipt}={}) {
    if(!enabled || !origin || !accountDestination.test(destination||"") || consent!==true || busy || typeof receipt!=="string" || !/^[A-Za-z0-9_-]{32,512}$/.test(receipt)) return false
    if(url!==origin+"/confirmation" || (referrer!=="" && referrer!==origin+"/")) return false
    busy=true
    try {
      // claimReceipt must atomically validate and consume a server-created, signed receipt.
      // No client-provided registration status can authorize a conversion.
      const proof=await claimReceipt(receipt)
      const t=now()
      if(!proof||proof.status!=="confirmed"||proof.consent!==true||proof.attributed!==true||!nonce.test(proof.eventId||"")||!Number.isSafeInteger(proof.expiresAt)||proof.expiresAt<=t||proof.expiresAt>t+300000||used.has(proof.eventId)) return false
      used.add(proof.eventId)
      // No user ID, e-mail, pseudonym, category, click ID, or form values in this payload.
      await emit("event","conversion",{send_to:destination,transaction_id:proof.eventId})
      return true
    } catch {return false} finally {busy=false}
  }
}
