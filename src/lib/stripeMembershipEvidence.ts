import { MEMBERSHIP_PLANS, TRIAL_DAYS, isExpectedStripePrice, type MembershipPlan } from './membershipPolicy.ts'

type IdRef = string | { id?: string } | null
type ObjectRecord = {
  id?: string; livemode?: boolean; status?: string; type?: string; mode?: string
  data?: { object?: ObjectRecord }; subscription?: IdRef; customer?: IdRef
  parent?: { subscription_details?: { subscription?: IdRef }; subscription_item_details?: { subscription_item?: IdRef; proration?: boolean } }
  items?: { data?: ObjectRecord[]; has_more?: boolean }; lines?: { data?: ObjectRecord[]; has_more?: boolean }
  price?: { id?: string }; quantity?: number; collection_method?: string; pause_collection?: unknown
  default_payment_method?: IdRef; trial_start?: number; trial_end?: number
  current_period_start?: number; current_period_end?: number; latest_invoice?: IdRef
  paid_out_of_band?: boolean; currency?: string; amount_paid?: number; amount_remaining?: number
  amount?: number; pricing?: { price_details?: { price?: IdRef } }; subscription_item?: IdRef
  proration?: boolean; period?: { start?: number; end?: number }
}
const id = (value: IdRef | undefined): string => typeof value === 'string' ? value : value?.id || ''
const isTimestamp = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 8_640_000_000_000
const iso = (value: number) => new Date(value * 1000).toISOString()

export function invoiceSubscriptionId(invoice: ObjectRecord): string {
  return id(invoice.parent?.subscription_details?.subscription) || id(invoice.subscription)
}

export function subscriptionIdForEvent(event: ObjectRecord): string {
  const object = event.data?.object
  if (!object || object.livemode !== false || typeof event.type !== 'string') return ''
  if (event.type === 'checkout.session.completed' && object.mode === 'subscription' && object.status === 'complete') return id(object.subscription)
  if (['customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted', 'customer.subscription.paused', 'customer.subscription.resumed'].includes(event.type)) return id(object)
  if (['invoice.paid', 'invoice.payment_succeeded', 'invoice.payment_failed', 'invoice.payment_action_required', 'invoice.voided', 'invoice.marked_uncollectible'].includes(event.type)) return invoiceSubscriptionId(object)
  return ''
}

export type SubscriptionEvidence = {
  status: string
  plan: MembershipPlan | null
  trialPaymentMethodConfirmed: boolean
  trialEndsAt: string | null
  paidInvoiceConfirmed: boolean
  paidUntil: string | null
}

/** Sandbox only. A 0 EUR invoice or active status never constitute proof of payment. */
export function stripeMembershipEvidence(
  sub: ObjectRecord, invoice: ObjectRecord | null,
  prices: Record<MembershipPlan, string>, nowMs = Date.now(),
): SubscriptionEvidence {
  const denied: SubscriptionEvidence = {status: 'unverified', plan: null, trialPaymentMethodConfirmed: false, trialEndsAt: null, paidInvoiceConfirmed: false, paidUntil: null}
  const items = sub.items?.data
  if (sub.livemode !== false || !id(sub) || !id(sub.customer) || !Array.isArray(items) || items.length !== 1 || sub.items?.has_more === true || sub.collection_method !== 'charge_automatically' || sub.pause_collection) return denied
  const item = items[0]
  const price = item.price
  const plan = (['monthly','yearly'] as const).find(p => !!prices[p] && id(price) === prices[p])
  if (!plan || item.quantity !== 1 || !isExpectedStripePrice(plan, price)) return denied
  const result = {...denied, plan, status: String(sub.status || 'unverified')}
  const now = nowMs / 1000
  if (sub.status === 'trialing' && isTimestamp(sub.trial_start) && isTimestamp(sub.trial_end) &&
    sub.trial_end - sub.trial_start === TRIAL_DAYS * 86400 &&
    sub.trial_start <= now && now < sub.trial_end && /^pm_/.test(id(sub.default_payment_method))) {
    return {...result, trialPaymentMethodConfirmed: true, trialEndsAt: iso(sub.trial_end)}
  }
  if (sub.status !== 'active' || !invoice || invoice.livemode !== false || id(invoice) !== id(sub.latest_invoice) ||
    invoiceSubscriptionId(invoice) !== id(sub) || id(invoice.customer) !== id(sub.customer) ||
    invoice.status !== 'paid' || invoice.paid_out_of_band === true || invoice.collection_method !== 'charge_automatically' ||
    invoice.currency !== 'eur' || invoice.amount_paid !== MEMBERSHIP_PLANS[plan].amountCents || invoice.amount_remaining !== 0 ||
    invoice.lines?.has_more === true || !Array.isArray(invoice.lines?.data)) return result
  const lines = invoice.lines.data
  const line = lines.find((l: ObjectRecord) => {
    const details = l.parent?.subscription_item_details
    const linePrice = id(l.pricing?.price_details?.price) || id(l.price)
    const lineItem = id(details?.subscription_item) || id(l.subscription_item)
    return linePrice === prices[plan] && lineItem === id(item) && l.amount === MEMBERSHIP_PLANS[plan].amountCents &&
      l.currency === 'eur' && l.quantity === 1 && (details?.proration ?? l.proration) === false
  })
  const start = item.current_period_start ?? sub.current_period_start
  const end = item.current_period_end ?? sub.current_period_end
  if (!line || !isTimestamp(start) || !isTimestamp(end) || start >= end || start > now || end <= now ||
    line.period?.start !== start || line.period?.end !== end ||
    (isTimestamp(sub.trial_end) && start < sub.trial_end)) return result
  return {...result, paidInvoiceConfirmed: true, paidUntil: iso(end)}
}
