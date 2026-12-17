import { dispatchHeartChat } from './heart-chat.ts'
import { dispatchAdmin } from './admin.ts'
import webpush from 'npm:web-push@3.6.7'

type PendingPush = {
  id: number
  message_id: number
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } }
}

function validSubscription(subscription: PendingPush['subscription']) {
  try {
    const url = new URL(subscription.endpoint)
    const host = url.hostname
    const provider = ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com'].includes(host)
      || host.endsWith('.push.apple.com') || host.endsWith('.notify.windows.com')
    return provider && url.protocol === 'https:' && !url.port && !url.username && !url.password
      && !url.hash && url.pathname.length > 1 && url.href.length < 4096
      && /^[A-Za-z0-9_-]{80,100}$/.test(subscription.keys.p256dh)
      && /^[A-Za-z0-9_-]{20,30}$/.test(subscription.keys.auth)
  } catch {
    return false
  }
}

Deno.serve(async (request: Request) => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  const url = Deno.env.get('SUPABASE_URL')
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const secret = request.headers.get('x-notification-job-secret')
  if (!secret) return new Response('Forbidden', { status: 403 })
  if (!url || !service) return new Response('Unavailable', { status: 503 })
  const headers = { apikey: service, Authorization: 'Bearer ' + service, 'Content-Type': 'application/json' }

  try {
    const configResponse = await fetch(url + '/rest/v1/push_server_config?id=eq.1&select=webhook_secret,vapid_public_key,vapid_private_key', { headers })
    if (!configResponse.ok) return new Response('Unavailable', { status: 503 })
    const [config] = await configResponse.json()
    if (!config?.webhook_secret || secret !== config.webhook_secret) return new Response('Forbidden', { status: 403 })
    if (!config.vapid_public_key || !config.vapid_private_key) return new Response('Unavailable', { status: 503 })
    const rpc = (name: string, body: object) => fetch(url + '/rest/v1/rpc/' + name, {
      method: 'POST', headers, body: JSON.stringify(body),
    })
    const admin = await dispatchAdmin(rpc, (sub, payload) => webpush.sendNotification(sub, payload, {
      TTL: 3600, timeout: 8000, vapidDetails: {
        subject: 'mailto:contact@lescourriersducoeur.fr',
        publicKey: config.vapid_public_key, privateKey: config.vapid_private_key,
      },
    }), validSubscription).catch(() => ({ handled: 0, failed: 1 }))
    // Optional independent queue; an unavailable feature cannot block Café.
    const chat = await dispatchHeartChat(rpc,(sub,payload)=>webpush.sendNotification(sub,payload,{
      TTL: 900, timeout:8000, topic:'heart-chat',
      vapidDetails:{subject:'mailto:contact@lescourriersducoeur.fr',publicKey:config.vapid_public_key,privateKey:config.vapid_private_key},
    }),validSubscription).catch(()=>({handled:0,failed:1}))
    const claim = await rpc('cafe_claim_push', {})
    if (!claim.ok) return new Response('Queue unavailable', { status: 503 })
    const pending: PendingPush[] = await claim.json()
    const payload = JSON.stringify({
      title: '☕ Le Café du Cœur',
      body: 'De nouveaux messages vous attendent. Venez rejoindre la conversation !',
      tag: 'cafe-du-coeur', url: '/?cafe=ouvrir',
    })
    const results = await Promise.all(pending.map(async ({ id, message_id, subscription }) => {
      if (validSubscription(subscription)) {
        try {
          await webpush.sendNotification(subscription, payload, {
            TTL: 900, topic: 'cafe-du-coeur', timeout: 8000,
            vapidDetails: {
              subject: 'mailto:lescourriersducoeur@gmail.com',
              publicKey: config.vapid_public_key, privateKey: config.vapid_private_key,
            },
          })
        } catch (error) {
          const status = (error as { statusCode?: number }).statusCode
          if (status !== 404 && status !== 410) return false
        }
      }
      return (await rpc('cafe_finish_push', { id, message_id })).ok
    }))
    return Response.json({ handled: pending.length, failed: results.filter(result => !result).length, admin, chat })
  } catch {
    return new Response('Unavailable', { status: 503 })
  }
})
