type PushRegistration = {endpoint:string;p256dh:string;auth:string}
export async function registerHeartPush(adminToken?:string):Promise<PushRegistration>{
  if(!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window))throw new Error('Notifications indisponibles. Sur iPhone, ouvrez le site depuis son icône d’écran d’accueil.')
  if(await Notification.requestPermission()!=='granted')throw new Error('Autorisez les notifications dans les réglages de votre appareil.')
  const keyResponse=await fetch(adminToken?'/api/push-config':import.meta.env.VITE_SUPABASE_URL+'/functions/v1/member-push-public-key',{
    headers:adminToken?{Authorization:'Bearer '+adminToken}:{apikey:import.meta.env.VITE_SUPABASE_ANON_KEY},cache:'no-store'
  })
  if(!keyResponse.ok)throw new Error('Configuration des notifications indisponible.')
  const {publicKey}=await keyResponse.json()
  if(typeof publicKey!=='string'||!publicKey)throw new Error('Configuration des notifications indisponible.')
  const bytes=Uint8Array.from(atob(publicKey.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(publicKey.length/4)*4,'=')),c=>c.charCodeAt(0))
  await navigator.serviceWorker.register('/sw.js',{scope:'/'})
  const registration=await navigator.serviceWorker.ready
  const existing=await registration.pushManager.getSubscription()
  if(existing){
    const old=existing.options.applicationServerKey
    if(!old||new Uint8Array(old).length!==bytes.length||!new Uint8Array(old).every((v,i)=>v===bytes[i]))throw new Error('Cet appareil utilise déjà une autre configuration de notifications.')
  }
  const subscription=existing??await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes})
  const item=subscription.toJSON()
  if(!item.keys?.p256dh||!item.keys?.auth)throw new Error('Abonnement appareil invalide.')
  return {endpoint:subscription.endpoint,p256dh:item.keys.p256dh,auth:item.keys.auth}
}
export async function currentHeartPushEndpoint():Promise<string|null>{
  if(!('serviceWorker' in navigator))return null
  const reg=await navigator.serviceWorker.getRegistration('/')
  return (await reg?.pushManager.getSubscription())?.endpoint??null
}
