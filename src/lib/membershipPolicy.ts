/** Business rules shared by the account UI and the server. Never authorize access from client state. */
export const TRIAL_DAYS = 7
export const MEMBERSHIP_LAUNCH_AT = Date.parse('2026-12-16T07:00:00Z') // 08:00 Europe/Paris
export const MEMBERSHIP_PLANS = {
  monthly: { amountCents: 499, interval: 'month' },
  yearly: { amountCents: 5000, interval: 'year' },
} as const
export type MembershipPlan = keyof typeof MEMBERSHIP_PLANS

export function isMembershipPlan(value: unknown): value is MembershipPlan {
  return value === 'monthly' || value === 'yearly'
}

export function trialEndDate(createdAt: string | undefined): Date | null {
  if (!createdAt) return null
  const created = Date.parse(createdAt)
  if (!Number.isFinite(created)) return null
  return new Date(Math.max(created, MEMBERSHIP_LAUNCH_AT) + TRIAL_DAYS * 86400000)
}

export function canOpenCheckout(enabled: string | undefined, now = Date.now()): boolean {
  return enabled === 'true' && now >= MEMBERSHIP_LAUNCH_AT
}

/** Fail closed if the Stripe price differs from the subscription the member selected. */
export function isExpectedStripePrice(plan: MembershipPlan, payload: unknown): boolean {
  if (typeof payload !== 'object' || payload === null) return false
  const price = payload as Record<string, unknown>
  if (typeof price.recurring !== 'object' || price.recurring === null) return false
  const recurring = price.recurring as Record<string, unknown>
  const expected = MEMBERSHIP_PLANS[plan]
  return price.active === true && price.type === 'recurring' && price.currency === 'eur' &&
    price.unit_amount === expected.amountCents && recurring.interval === expected.interval &&
    recurring.interval_count === 1 && recurring.usage_type === 'licensed'
}
