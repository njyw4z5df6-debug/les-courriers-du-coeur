import type { IncomingMessage, ServerResponse } from 'node:http'

type CheckoutRequest = IncomingMessage & {
  query?: Record<string, string | string[] | undefined>
  body?: { plan?: string; action?: string; sessionId?: string } | string
}

type CheckoutResponse = ServerResponse & {
  status(code: number): CheckoutResponse
  json(body: unknown): void
}

export default async function handler(req: CheckoutRequest, res: CheckoutResponse) {
  if (req.query?.checkout === 'journal') return journalCheckout(req, res)
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  const stripeKey = process.env.STRIPE_SECRET_KEY
  const monthlyPrice = process.env.STRIPE_PRICE_MONTHLY
  const yearlyPrice = process.env.STRIPE_PRICE_YEARLY
  const supabaseUrl = process.env.VITE_SUPABASE_URL
  const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY

  if (!stripeKey || !monthlyPrice || !yearlyPrice || !supabaseUrl || !supabaseAnonKey) {
    return res.status(500).json({ error: 'Configuration incomplète' })
  }

  const auth = String(req.headers.authorization || '')
  if (!auth.startsWith('Bearer ')) return res.status(401).json({ error: 'Connexion requise' })

  const userResponse = await fetch(supabaseUrl + '/auth/v1/user', {
    headers: { apikey: supabaseAnonKey, Authorization: auth },
  })
  if (!userResponse.ok) return res.status(401).json({ error: 'Session invalide' })
  const user = await userResponse.json()

  const plan = typeof req.body === 'object' && req.body?.plan === 'yearly' ? 'yearly' : 'monthly'
  const price = plan === 'yearly' ? yearlyPrice : monthlyPrice
  const origin = 'https://www.lescourriersducoeur.fr'

  const params = new URLSearchParams()
  params.set('mode', 'subscription')
  params.set('line_items[0][price]', price)
  params.set('line_items[0][quantity]', '1')
  params.set('success_url', origin + '/?paiement=succes#abonnement')
  params.set('cancel_url', origin + '/#abonnement')
  params.set('client_reference_id', user.id)
  params.set('customer_email', user.email || '')
  params.set('metadata[supabase_user_id]', user.id)
  params.set('subscription_data[metadata][supabase_user_id]', user.id)

  const stripeResponse = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + stripeKey,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params,
  })
  const data = await stripeResponse.json()
  if (!stripeResponse.ok || !data.url) return res.status(400).json({ error: data?.error?.message || 'Paiement indisponible' })

  return res.status(200).json({ url: data.url })
}

const journalProduct = 'ruminations-v1'
const journalAmount = 489
const stripeSessionsUrl = 'https://api.stripe.com/v1/checkout/sessions'

async function journalCheckout(req: CheckoutRequest, res: CheckoutResponse) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' })

  const key = process.env.JOURNAL_STRIPE_TEST_KEY
  const origin = process.env.JOURNAL_TEST_ORIGIN
  const supabase = process.env.VITE_SUPABASE_URL
  const anon = process.env.VITE_SUPABASE_ANON_KEY
  if (!key?.startsWith('sk_test_') || !origin?.startsWith('https://') || !supabase || !anon || process.env.VERCEL_ENV === 'production') {
    return res.status(503).json({ error: 'disabled' })
  }

  const authorization = req.headers.authorization
  if (req.headers.origin !== origin || !authorization?.startsWith('Bearer ')) {
    return res.status(403).json({ error: 'auth' })
  }

  try {
    const auth = await fetch(supabase + '/auth/v1/user', { headers: { apikey: anon, Authorization: authorization } })
    if (!auth.ok) return res.status(401).json({ error: 'auth' })
    const user = await auth.json()
    if (typeof user.id !== 'string') return res.status(401).json({ error: 'auth' })

    const { action, sessionId } = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) ?? {}
    const headers = { Authorization: 'Bearer ' + key }
    if (action === 'start') {
      const body = new URLSearchParams({
        mode: 'payment',
        client_reference_id: user.id,
        'metadata[product]': journalProduct,
        'line_items[0][price_data][currency]': 'eur',
        'line_items[0][price_data][unit_amount]': String(journalAmount),
        'line_items[0][price_data][product_data][name]': 'Apaiser mes ruminations — TEST',
        'line_items[0][quantity]': '1',
        success_url: origin + '/carnet?checkout={CHECKOUT_SESSION_ID}',
        cancel_url: origin + '/carnet',
        'payment_method_types[0]': 'card',
      })
      const result = await fetch(stripeSessionsUrl, { method: 'POST', headers, body })
      const checkout = await result.json()
      if (!result.ok || checkout.livemode !== false || typeof checkout.url !== 'string') {
        return res.status(502).json({ error: 'checkout' })
      }
      return res.status(200).json({ url: checkout.url })
    }

    if (action === 'verify' && typeof sessionId === 'string' && /^cs_test_[A-Za-z0-9_]+$/.test(sessionId)) {
      const result = await fetch(stripeSessionsUrl + '/' + encodeURIComponent(sessionId), { headers })
      const checkout = await result.json()
      const paid = result.ok && checkout.livemode === false && checkout.mode === 'payment'
        && checkout.status === 'complete' && checkout.payment_status === 'paid'
        && checkout.client_reference_id === user.id && checkout.metadata?.product === journalProduct
        && checkout.amount_total === journalAmount && checkout.currency === 'eur'
      return res.status(paid ? 200 : 403).json({ paid })
    }
    return res.status(400).json({ error: 'invalid' })
  } catch {
    return res.status(502).json({ error: 'unavailable' })
  }
}
