import { getUserSession } from './userAuth'
import { SITE_HOST } from '../config/site'
import { ADS_CLICK_MAX_AGE,isNeutralAdLanding,isNeutralSignupUrl,isFreshTimestamp } from './googleAdsPolicy'
const PREF = 'cdc_ads_measure_preference_v1'
const KEY = 'cdc_ads_click_v1'
const RELAY = 'https://lcdc-mesure-inscriptions.vercel.app/confirmation'
const CLICK_KEYS = ['gclid','gbraid','wbraid']
export const adsRelayEnabled = import.meta.env.VITE_ADS_RELAY_ENABLED === 'true'
type Arrival = { key:string; click:string; timestamp:number }
export function adsPreference(): 'accepted'|'refused'|null {
  try {
    const p = JSON.parse(localStorage.getItem(PREF)||'null')
    return p && p.expires>Date.now() && (p.choice==='refused'||(p.choice==='accepted'&&p.version===2&&p.adult===true)) ? p.choice : null
  } catch{return null}
}
export function clearAdsArrival() { try{localStorage.removeItem(KEY);localStorage.removeItem('cdc_ads_pending_v1')}catch{/* fail closed */} }
function capture() {
  if (!adsRelayEnabled || location.hostname!==SITE_HOST || adsPreference()!=='accepted' || getUserSession()) return
  const u=new URL(location.href)
  if (!isNeutralAdLanding(u)) return
  const key=CLICK_KEYS.find(k=>u.searchParams.has(k))
  if (!key) return
  try{const old=arrival();if(old?.key===key&&old.click===u.searchParams.get(key))return;localStorage.removeItem('cdc_ads_pending_v1');localStorage.setItem(KEY,JSON.stringify({key,click:u.searchParams.get(key),timestamp:Date.now()}))}catch{/* fail closed */}
}
export function saveAdsPreference(choice:'accepted'|'refused', adult = false) {
  if(choice==='accepted'&&!adult)choice='refused'
  try{localStorage.setItem(PREF,JSON.stringify({choice,version:2,adult:choice==='accepted'&&adult,expires:Date.now()+180*86400000}))}catch{/* fail closed */}
  if(choice==='accepted')capture();else clearAdsArrival()
}
function arrival():Arrival|null {
  try {
    const a=JSON.parse(localStorage.getItem(KEY)||'null')
    if(a&&CLICK_KEYS.includes(a.key)&&/^[A-Za-z0-9_-]{6,300}$/.test(a.click)&&isFreshTimestamp(String(a.timestamp),ADS_CLICK_MAX_AGE))return a
  }catch{/* fail closed */}
  return null
}
export function syncAdsArrival() {
  if (!adsRelayEnabled || location.hostname!==SITE_HOST || adsPreference()!=='accepted') {clearAdsArrival();return}
  const u=new URL(location.href)
  if(isNeutralAdLanding(u)){capture();return}
  const callback=(u.pathname==='/'||u.pathname==='/compte')&&!u.search&&new URLSearchParams(u.hash.slice(1)).get('type')==='signup'
  if(!(isNeutralSignupUrl(u)||(u.pathname==='/'&&!u.search&&!u.hash)||callback)||!arrival())clearAdsArrival()
}
export async function relayConfirmedSignup(accessToken:string,startedAt:number) {
  if(!adsRelayEnabled||location.hostname!==SITE_HOST||adsPreference()!=='accepted'||!isNeutralSignupUrl(new URL(location.href)))return false
  const a=arrival()
  if(!a||startedAt<a.timestamp-1000)return false
  try{
    // A transient server outage must not silently discard the one eligible signup.
    // Retry an explicit 503 once, within a single timeout, after rechecking consent and context.
    // Never retry conflicts or a completed claim; the server enforces one receipt per account.
    const signal=AbortSignal.timeout(12000)
    const issue=()=>fetch('/api/ads-signup-receipt',{method:'POST',headers:{Authorization:'Bearer '+accessToken,'Content-Type':'application/json'},
      body:JSON.stringify({action:'issue',consent:true,startedAt}),signal})
    let r=await issue()
    if(r.status===503&&!signal.aborted&&eligibleArrival(a))r=await issue()
    const body=await r.json()
    if(!r.ok||!(/^[a-f0-9]{64}$/.test(body.receipt||''))||!eligibleArrival(a))return false
    clearAdsArrival()
    const anchor=document.createElement('a')
    anchor.href=RELAY+'#'+new URLSearchParams({receipt:body.receipt,[a.key]:a.click})
    anchor.rel='noreferrer noopener'
    anchor.referrerPolicy='no-referrer'
    document.body.append(anchor)
    anchor.click()
    anchor.remove()
    return true
  }catch{return false}
}
const PENDING = 'cdc_ads_pending_v1'
type User = {id?:string;created_at?:string;email_confirmed_at?:string;identities?:{provider?:string}[]}
function sameArrival(a:Arrival) {
  const current=arrival()
  return current?.key===a.key&&current.click===a.click&&current.timestamp===a.timestamp
}
function eligibleArrival(a:Arrival) {
  return location.hostname===SITE_HOST&&adsPreference()==='accepted'&&sameArrival(a)&&isNeutralSignupUrl(new URL(location.href))
}
async function proof(salt:string,user:User,legacy=false) {
  const created=Date.parse(user.created_at||'')
  if(!user.id||!Number.isFinite(created))throw Error('Invalid signup proof')
  const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(salt+':'+user.id+':'+(legacy?user.created_at:created)))
  return Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,'0')).join('')
}
export async function rememberAdsSignup(user:User,startedAt:number) {
  const a=arrival()
  if(!adsRelayEnabled||!a||!eligibleArrival(a))return
  try {
    if(!user?.id||!user.created_at||!Number.isFinite(Date.parse(user.created_at))||user.email_confirmed_at||!user.identities?.some(x=>x.provider==='email')||Date.parse(user.created_at)<startedAt-1000)return
    const salt=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')
    const digest=await proof(salt,user)
    if(eligibleArrival(a))localStorage.setItem(PENDING,JSON.stringify({version:2,salt,digest,startedAt}))
  }catch{/* tracking must not block signup */}
}
export async function consumeAdsSignup(user:User):Promise<number|null> {
  try {
    const raw=localStorage.getItem(PENDING)
    const a=arrival()
    if(!adsRelayEnabled||!a||location.hostname!==SITE_HOST||adsPreference()!=='accepted'||!user?.email_confirmed_at)return null
    const callback=()=>{const u=new URL(location.href);return u.pathname==='/compte'&&!u.search&&new URLSearchParams(u.hash.slice(1)).get('type')==='signup'}
    if(!eligibleArrival(a)&&!callback())return null
    const p=JSON.parse(raw||'null')
    if(!p||!([undefined,2].includes(p.version))||!(/^[a-f0-9]{32}$/.test(p.salt))||!(/^[a-f0-9]{64}$/.test(p.digest))||!isFreshTimestamp(String(p.startedAt),ADS_CLICK_MAX_AGE)||await proof(p.salt,user,p.version===undefined)!==p.digest)return null
    if(!sameArrival(a)||adsPreference()!=='accepted'||location.hostname!==SITE_HOST)return null
    // Only after authentication and matching the pending signup, remove the callback fragment locally.
    // Never pass tokens or callback parameters to the measurement host.
    if(callback())history.replaceState(history.state,'','/compte')
    if(!eligibleArrival(a))return null
    // Another tab may have replaced or consumed this pending signup during proof verification.
    if(localStorage.getItem(PENDING)!==raw)return null
    localStorage.removeItem(PENDING)
    return p.startedAt
  }catch{return null}
}

