import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

const MAX_AGE = 5 * 60 * 1000
const ID = /^[a-f0-9]{32}$/
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const TOKEN = /^[a-f0-9]{96}$/

// Server only. Dependencies are adapters; a real persistent store and authenticated
// signup verifier must be provided before deployment. No Google API call here.
export function createReceiptService({ secret, store, verifySignup, now = Date.now }) {
  if (!Buffer.isBuffer(secret) || secret.length < 32) throw new Error('Invalid receipt key')
  const mac = (purpose, input) => createHmac('sha256', secret).update(purpose + ':' + input).digest('hex')
  const fingerprint = id => mac('member-dedup-v1', id.toLowerCase())

  async function issue({ flowId, accessToken } = {}) {
    if (!ID.test(flowId || '') || typeof accessToken !== 'string' || !accessToken) return null
    // Trusted adapter obtains user and flow from authenticated server state;
    // never trusts client flags, dates, email or pseudonym.
    const verified = await verifySignup({ flowId, accessToken })
    const t = now()
    if (!verified || !UUID.test(verified.memberId || '') || verified.flowId !== flowId ||
      verified.consent !== true || verified.attributed !== true || verified.isNew !== true ||
      !Number.isSafeInteger(verified.startedAt) || !Number.isSafeInteger(verified.createdAt) ||
      !Number.isSafeInteger(verified.confirmedAt) || verified.startedAt > verified.createdAt ||
      verified.createdAt > verified.confirmedAt || verified.confirmedAt > t ||
      t - verified.startedAt > 30 * 60 * 1000) return null
    const eventId = randomBytes(16).toString('hex')
    const random = randomBytes(16).toString('hex')
    const token = random + mac('receipt-v1', random)
    // reserve must enforce durable unique constraints on flow and member fingerprint.
    // Raw member identity and access token are not persisted in the receipt store.
    const reserved = await store.reserve({ key: mac('lookup-v1', random), dedup: fingerprint(verified.memberId), flowId, eventId, expiresAt: t + MAX_AGE })
    return reserved ? token : null
  }

  async function claim(token) {
    if (typeof token !== 'string' || !TOKEN.test(token)) return null
    const random = token.slice(0, 32)
    if (!timingSafeEqual(Buffer.from(token.slice(32), 'hex'), Buffer.from(mac('receipt-v1', random), 'hex'))) return null
    // consume must atomically recheck consent (including revocation), expiry and
    // single use. Client only gets this minimal receipt, not any account data.
    const row = await store.consume({ key: mac('lookup-v1', random), now: now() })
    if (!row || !ID.test(row.eventId || '') || row.expiresAt <= now()) return null
    return { status: 'confirmed', consent: true, attributed: true, eventId: row.eventId, expiresAt: row.expiresAt }
  }
  return { issue, claim }
}
