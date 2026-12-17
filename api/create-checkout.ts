import { canOpenCheckout, isMembershipPlan, isExpectedStripePrice, isLegacyAccount, TRIAL_DAYS } from '../src/lib/membershipPolicy'

type CheckoutRequest = {
  method?: string
  headers: { authorization?: string | string[] }
  body?: { plan?: unknown }
}
type CheckoutResponse = {
  setHeader(name: string, value: string): void
  status(code: number): CheckoutResponse
  json(payload: { error: string } | { url: string }): unknown
}

export default async function handler(req: CheckoutRequest, res: CheckoutResponse) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  if (!canOpenCheckout(process.env.SUBSCRIPTIONS_TEST_ENABLED, process.env.VERCEL_ENV, process.env.STRIPE_SECRET_KEY)) {
    return res.status(503).json({ error: 'Les abonnements ne sont pas encore ouverts.' })
  }
  const plan = req.body?.plan
  if (!isMembershipPlan(plan)) return res.status(400).json({ error: 'Formule inconnue.' })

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

  // Only an isolated synthetic-user Supabase project may be used for checkout tests.
  if (!process.env.TEST_SUPABASE_URL || process.env.TEST_SUPABASE_URL.includes('dkzeikvswshnzihlezqq') || supabaseUrl !== process.env.TEST_SUPABASE_URL ||
      !process.env.TEST_MEMBERSHIP_CUTOVER_AT || !Number.isFinite(Date.parse(process.env.TEST_MEMBERSHIP_CUTOVER_AT))) {
    return res.status(503).json({ error: 'Environnement de test isolé requis.' })
  }
  if (!user.created_at || !Number.isFinite(Date.parse(user.created_at)) ||
      isLegacyAccount(user.created_at, process.env.TEST_MEMBERSHIP_CUTOVER_AT)) {
    return res.status(403).json({ error: 'Ce compte conserve son accès sans abonnement.' })
  }
  // Existing subscriptions must be handled through the account/portal, not a second checkout.
  if (user.app_metadata?.stripe_subscription_id) return res.status(409).json({ error: 'Un abonnement existe déjà.' })
  const price = plan === 'yearly' ? yearlyPrice : monthlyPrice
  const priceResponse = await fetch('https://api.stripe.com/v1/prices/' + encodeURIComponent(price), {
    headers: { Authorization: 'Bearer ' + stripeKey },
  })
  if (!priceResponse.ok || !isExpectedStripePrice(plan, await priceResponse.json())) {
    return res.status(503).json({ error: 'Cette formule est momentanément indisponible.' })
  }
  const previewHost = process.env.VERCEL_URL
  if (!previewHost || !/^[a-z0-9.-]+\.vercel\.app$/i.test(previewHost)) return res.status(503).json({ error: 'Aperçu de test requis.' })
  const origin = 'https://' + previewHost

  const params = new URLSearchParams()
  params.set('mode', 'subscription')
  params.set('payment_method_collection', 'always')
  params.set('subscription_data[trial_period_days]', String(TRIAL_DAYS))
  params.set('subscription_data[trial_settings][end_behavior][missing_payment_method]', 'cancel')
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
  if (!stripeResponse.ok || !data.url) return res.status(400).json({ error: 'Paiement indisponible' })

  return res.status(200).json({ url: data.url })
}
