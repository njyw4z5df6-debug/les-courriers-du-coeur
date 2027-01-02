import { dispatchAdmin } from './admin.ts'
import webpush from 'npm:web-push@3.6.7'

type PendingPush = {
  id: number
  message_id: number
  opening?: boolean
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

type ChatPush = { id: number; founder: boolean; subscription: PendingPush['subscription'] }

async function dispatchChat(rpc: (name: string, body: object) => Promise<Response>, send: (sub: PendingPush['subscription'], payload: string) => Promise<unknown>) {
  const claimed = await rpc('heart_chat_claim_push', {})
  if (!claimed.ok) return { handled: 0, failed: 1 }
  const pending: ChatPush[] = await claimed.json()
  const results = await Promise.all(pending.map(async row => {
    if (!validSubscription(row.subscription)) return (await rpc('heart_chat_finish_push', { delivery_id: row.id })).ok
    try {
      await send(row.subscription, JSON.stringify({
        body: 'Un nouveau message vous attend dans le Chat du Cœur.',
        tag: 'heart-chat-' + row.id,
        url: row.founder ? '/moderation?section=chat' : '/compte?chat=coeur',
      }))
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode
      if (status !== 404 && status !== 410) {
        console.warn('heart-chat-push failed', Number(status || 0))
        return false
      }
    }
    return (await rpc('heart_chat_finish_push', { delivery_id: row.id })).ok
  }))
  return { handled: pending.length, failed: results.filter(ok => !ok).length }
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
    const chat = await dispatchChat(rpc, (sub, payload) => webpush.sendNotification(sub, payload, {
      TTL: 3600, timeout: 8000, vapidDetails: {
        subject: 'mailto:lescourriersducoeur@gmail.com',
        publicKey: config.vapid_public_key, privateKey: config.vapid_private_key,
      },
    })).catch(() => ({ handled: 0, failed: 1 }))
    const claim = await rpc('cafe_claim_push', {})
    if (!claim.ok) return new Response('Queue unavailable', { status: 503 })
    const pending: PendingPush[] = await claim.json()
    const cafeErrors: number[] = []
    const byDevice = new Map<number, PendingPush[]>()
    for (const row of pending) {
      const group = byDevice.get(row.id) ?? []
      group.push(row)
      byDevice.set(row.id, group)
    }
    const results = (await Promise.all([...byDevice.values()].map(async rows => {
      const outcomes: boolean[] = []
      for (const { id, message_id, subscription, opening } of rows.sort((a,b) => a.message_id-b.message_id)) {
        const payload = JSON.stringify({
          title: '☕ Le Café du Cœur',
          body: opening !== false ? 'Le Café du Cœur s’anime ! Venez rejoindre la conversation.' : 'Un nouveau message dans la conversation que vous suivez au Café du Cœur.',
          tag: 'cafe-du-coeur-' + message_id, url: '/?cafe=ouvrir',
        })
        if (!validSubscription(subscription)) { cafeErrors.push(-1); break }
        try {
          const sent = await webpush.sendNotification(subscription, payload, {
            TTL: 43200, timeout: 8000,
            vapidDetails: {
              subject: 'mailto:lescourriersducoeur@gmail.com',
              publicKey: config.vapid_public_key, privateKey: config.vapid_private_key,
            },
          })
          console.info('cafe-push provider accepted', sent.statusCode)
        } catch (error) {
          const status = (error as { statusCode?: number }).statusCode
          console.warn('cafe-push provider rejection', Number(status || 0))
          if (status !== 404 && status !== 410) { cafeErrors.push(Number(status || 0)); break }
          cafeErrors.push(Number(status))
        }
        const ok = (await rpc('cafe_finish_push', { id, message_id })).ok
        if (!ok) break
        outcomes.push(true)
      }
      while (outcomes.length < rows.length) outcomes.push(false)
      return outcomes
    }))).flat()
    return Response.json({ handled: pending.length, failed: results.filter(result => !result).length, cafeErrors, admin, chat })
  } catch {
    return new Response('Unavailable', { status: 503 })
  }
})
