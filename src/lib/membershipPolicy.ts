/** Server decisions must use trusted auth/DB/Stripe records, never client metadata. */
export const TRIAL_DAYS = 7
export const MEMBERSHIP_PLANS = {
  monthly: { amountCents: 499, interval: 'month' },
  yearly: { amountCents: 5000, interval: 'year' },
} as const
export type MembershipPlan = keyof typeof MEMBERSHIP_PLANS
export type MembershipAccess = 'legacy' | 'trial' | 'paid' | 'excerpt'

export function isMembershipPlan(value: unknown): value is MembershipPlan {
  return value === 'monthly' || value === 'yearly'
}

function dateMillis(value: string | undefined | null): number {
  return value ? Date.parse(value) : NaN
}

/** The actual activation timestamp must be frozen in a server-owned DB record. */
export function isLegacyAccount(createdAt?: string, cutoverAt?: string): boolean {
  const created = dateMillis(createdAt), cutover = dateMillis(cutoverAt)
  return Number.isFinite(created) && Number.isFinite(cutover) && created < cutover
}

/** Trial starts only after Stripe confirms a completed checkout with collected payment method. */
export function trialEndDate(startedAt?: string): Date | null {
  const start = dateMillis(startedAt)
  return Number.isFinite(start) ? new Date(start + TRIAL_DAYS * 86400000) : null
}

export type TrustedMembership = {
  createdAt?: string
  cutoverAt?: string
  stripeState?: 'trialing' | 'active' | 'past_due' | 'unpaid' | 'incomplete' | 'canceled' | 'paused'
  trialEndsAt?: string
  trialPaymentMethodConfirmed?: boolean
  paidUntil?: string
  paidInvoiceConfirmed?: boolean
}

export function membershipAccess(record: TrustedMembership, now = Date.now()): MembershipAccess {
  if (isLegacyAccount(record.createdAt, record.cutoverAt)) return 'legacy'
  if (!Number.isFinite(dateMillis(record.createdAt)) || !Number.isFinite(dateMillis(record.cutoverAt))) return 'excerpt'
  if (record.stripeState === 'trialing' && record.trialPaymentMethodConfirmed === true && now < dateMillis(record.trialEndsAt)) return 'trial'
  if (record.stripeState === 'active' && record.paidInvoiceConfirmed === true && now < dateMillis(record.paidUntil)) return 'paid'
  return 'excerpt'
}

/** Preview-only: an explicit test flag, preview origin and isolated test credentials are mandatory. */
export function canOpenCheckout(enabled: string | undefined, vercelEnv: string | undefined, stripeKey: string | undefined): boolean {
  return enabled === 'true' && vercelEnv === 'preview' && /^(sk|rk)_test_/.test(stripeKey || '')
}

export function isExpectedStripePrice(plan: MembershipPlan, payload: unknown): boolean {
  if (typeof payload !== 'object' || payload === null) return false
  const price = payload as Record<string, unknown>
  if (typeof price.recurring !== 'object' || price.recurring === null) return false
  const recurring = price.recurring as Record<string, unknown>
  const expected = MEMBERSHIP_PLANS[plan]
  return price.livemode === false && price.active === true && price.type === 'recurring' && price.currency === 'eur' &&
    price.unit_amount === expected.amountCents && recurring.interval === expected.interval &&
    recurring.interval_count === 1 && recurring.usage_type === 'licensed'
}

/** Limited server payload; the UI must also clamp to 3 rendered lines on narrow devices. */
export function limitedExcerpt(message: string): string {
  const clean = message.trim()
  const max = Array.from(clean.split(/\r?\n/).slice(0, 3).join('\n')).slice(0, 110)
  // Never return the entire message through the excerpt endpoint.
  if (max.length >= Array.from(clean).length) max.pop()
  return max.length ? max.join('').trimEnd() + '…' : '…'
}
