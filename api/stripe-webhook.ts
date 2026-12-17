import { createHmac, timingSafeEqual } from 'node:crypto'
import { stripeMembershipEvidence, subscriptionIdForEvent } from '../src/lib/stripeMembershipEvidence'
import { isLegacyAccount } from '../src/lib/membershipPolicy'

export const config = { api: { bodyParser: false } }

async function readRawBody(req: any): Promise<Buffer> {
  const chunks: Buffer[] = []
  for await (const part of req) chunks.push(Buffer.isBuffer(part) ? part : Buffer.from(part))
  return Buffer.concat(chunks)
}

function verifyStripeSignature(body: Buffer, signatureHeader: string, secret: string): boolean {
  const parts = signatureHeader.split(',')
  const timestamp = parts.find(p => p.startsWith('t='))?.slice(2)
  const signatures = parts.filter(p => p.startsWith('v1=')).map(p => p.slice(3))
  if (!timestamp || !signatures.length || !Number.isFinite(Number(timestamp))) return false
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false
  const expected = createHmac('sha256', secret).update(timestamp + '.').update(body).digest('hex')
  return signatures.some(sig => {
    if (!/^[a-f0-9]{64}$/i.test(sig)) return false
    return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(sig, 'hex'))
  })
}

async function stripeGetSubscription(id: string, key: string) {
  const response = await fetch('https://api.stripe.com/v1/subscriptions/' + encodeURIComponent(id) + '?expand%5B%5D=latest_invoice', {
    headers: { Authorization: 'Bearer ' + key, 'Stripe-Version': '2025-12-15.clover' },
  })
  if (!response.ok) throw new Error('Stripe subscription lookup failed: ' + response.status)
  return response.json()
}

async function updateUserSubscription(userId: string, fields: Record<string, unknown>) {
  const url = process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('SUPABASE_SERVICE_ROLE_KEY missing')
  const endpoint = url + '/auth/v1/admin/users/' + encodeURIComponent(userId)
  const headers = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }

  const readResponse = await fetch(endpoint, { headers })
  if (!readResponse.ok) throw new Error('Supabase user lookup failed: ' + readResponse.status)
  const existing = await readResponse.json()
  // Only test-created accounts; never alter pre-cutover users or switch subscription identity.
  if (existing.id !== userId || !Number.isFinite(Date.parse(existing.created_at || '')) || isLegacyAccount(existing.created_at, process.env.TEST_MEMBERSHIP_CUTOVER_AT)) return
  const prior = existing.app_metadata || {}
  if (prior.stripe_subscription_id && prior.stripe_subscription_id !== fields.stripe_subscription_id) throw new Error('Subscription identity conflict')
  const appMetadata = { ...prior, ...fields }

  const response = await fetch(endpoint, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ app_metadata: appMetadata }),
  })
  if (!response.ok) throw new Error('Supabase subscription update failed: ' + response.status)
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const stripeKey = process.env.STRIPE_SECRET_KEY
  const secret = process.env.STRIPE_WEBHOOK_SECRET
  if (process.env.VERCEL_ENV !== 'preview' || process.env.SUBSCRIPTIONS_TEST_ENABLED !== 'true' || !/^(sk|rk)_test_/.test(stripeKey || '') || process.env.TEST_SUPABASE_URL !== 'https://tdobpcfmgcfrjvenjrbp.supabase.co' || process.env.VITE_SUPABASE_URL !== process.env.TEST_SUPABASE_URL) return res.status(503).json({ error: 'Test isolé requis' })
  if (!stripeKey || !secret || !process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.STRIPE_PRICE_MONTHLY || !process.env.STRIPE_PRICE_YEARLY || !Number.isFinite(Date.parse(process.env.TEST_MEMBERSHIP_CUTOVER_AT || ''))) {
    console.error('Missing Stripe/Supabase webhook configuration')
    return res.status(500).json({ error: 'Webhook configuration incomplete' })
  }

  try {
    const body = await readRawBody(req)
    const signature = String(req.headers['stripe-signature'] || '')
    if (!verifyStripeSignature(body, signature, secret)) {
      return res.status(400).json({ error: 'Invalid Stripe signature' })
    }
    const event = JSON.parse(body.toString('utf8'))
    if (event.livemode !== false) return res.status(400).json({ error: 'Test event required' })
    const subscriptionId = subscriptionIdForEvent(event)
    if (subscriptionId && /^sub_[a-zA-Z0-9]+$/.test(subscriptionId)) {
      // Re-read the current Stripe state, never grant access from a potentially delayed event payload.
      const subscription = await stripeGetSubscription(subscriptionId, stripeKey)
      const userId = subscription.metadata?.supabase_user_id
      if (subscription.livemode !== false || subscription.id !== subscriptionId) throw new Error('Invalid sandbox subscription')
      if (typeof userId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
        const invoice = typeof subscription.latest_invoice === 'object' ? subscription.latest_invoice : null
        const evidence = stripeMembershipEvidence(subscription, invoice, {
          monthly: process.env.STRIPE_PRICE_MONTHLY,
          yearly: process.env.STRIPE_PRICE_YEARLY,
        })
        await updateUserSubscription(userId, {
          subscription_status: evidence.status,
          subscription_plan: evidence.plan,
          subscription_trial_payment_method_confirmed: evidence.trialPaymentMethodConfirmed,
          subscription_trial_ends_at: evidence.trialEndsAt,
          subscription_paid_invoice_confirmed: evidence.paidInvoiceConfirmed,
          subscription_expires_at: evidence.paidUntil,
          stripe_subscription_id: subscription.id,
        })
      }
    }

    res.status(200).json({ received: true })
  } catch (error) {
    console.error('Stripe webhook processing error', error)
    res.status(500).json({ error: 'Webhook processing failed' })
  }
}
