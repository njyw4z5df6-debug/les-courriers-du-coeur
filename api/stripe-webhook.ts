import { createHmac, timingSafeEqual } from 'node:crypto'
import { stripeMembershipEvidence, subscriptionIdForEvent } from '../src/lib/stripeMembershipEvidence'
import type { SubscriptionEvidence } from '../src/lib/stripeMembershipEvidence'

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

async function syncMembership(userId: string, customerId: string, subscriptionId: string, evidence: SubscriptionEvidence, observedAt: string) {
  const url = process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (url !== 'https://tdobpcfmgcfrjvenjrbp.supabase.co' || !key) throw new Error('Isolated membership database required')
  const response = await fetch(url + '/rest/v1/rpc/membership_sync_test', {
    method: 'POST',
    headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      p_user: userId, p_customer: customerId, p_subscription: subscriptionId,
      p_plan: evidence.plan, p_status: evidence.status,
      p_trial_confirmed: evidence.trialPaymentMethodConfirmed, p_trial_ends: evidence.trialEndsAt,
      p_paid_confirmed: evidence.paidInvoiceConfirmed, p_paid_until: evidence.paidUntil,
      p_observed_at: observedAt,
    }),
  })
  if (!response.ok) throw new Error('Private membership synchronization failed: ' + response.status)
  const applied = await response.json()
  if (typeof applied !== 'boolean') throw new Error('Invalid membership synchronization response')
  // False means ignored (stale snapshot, legacy account or conflicting ownership).
  // Never grant access based on a client-editable profile or a delayed JWT.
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
      const observedAt = new Date().toISOString()
      const subscription = await stripeGetSubscription(subscriptionId, stripeKey)
      const userId = subscription.metadata?.supabase_user_id
      if (subscription.livemode !== false || subscription.id !== subscriptionId) throw new Error('Invalid sandbox subscription')
      if (typeof userId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
        const invoice = typeof subscription.latest_invoice === 'object' ? subscription.latest_invoice : null
        const evidence = stripeMembershipEvidence(subscription, invoice, {
          monthly: process.env.STRIPE_PRICE_MONTHLY,
          yearly: process.env.STRIPE_PRICE_YEARLY,
        })
        const customerId = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer?.id
        if (typeof customerId !== 'string' || !/^cus_[a-zA-Z0-9]+$/.test(customerId)) throw new Error('Invalid Stripe customer')
        await syncMembership(userId, customerId, subscription.id, evidence, observedAt)
      }
    }

    res.status(200).json({ received: true })
  } catch (error) {
    console.error('Stripe webhook processing error', error)
    res.status(500).json({ error: 'Webhook processing failed' })
  }
}
