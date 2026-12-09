// Only numeric published-letter references are supported; never accept arbitrary URLs.
const pendingKey = 'cdc_pending_letter_return'
const maxAge = 24 * 60 * 60 * 1000

export function letterIdFromHash(hash: string): number | null {
  const match = /^#courrier-([1-9]\d*)$/.exec(hash)
  if (!match) return null
  const id = Number(match[1])
  return Number.isSafeInteger(id) ? id : null
}

export function letterAccountHref(id: number, signup = false) {
  return '/compte?retour=lecture' + (signup ? '&mode=inscription' : '') + '#courrier-' + id
}

export function letterReturnHref(id: number) {
  return '/#courrier-' + id
}

// Kept only on this device for the email-confirmation round trip, with no text or email.
export function rememberLetterReturn(id: number) {
  try { localStorage.setItem(pendingKey, JSON.stringify({ id, expiresAt: Date.now() + maxAge })) } catch { /* Original tab still has the hash. */ }
}

export function pendingLetterReturn(): number | null {
  try {
    const saved = JSON.parse(localStorage.getItem(pendingKey) || 'null')
    if (Number.isSafeInteger(saved?.id) && saved.id > 0 && typeof saved.expiresAt === 'number' && saved.expiresAt > Date.now()) return saved.id
    localStorage.removeItem(pendingKey)
  } catch { /* Storage unavailable or invalid. */ }
  return null
}

export function clearLetterReturn() {
  try { localStorage.removeItem(pendingKey) } catch { /* Storage unavailable. */ }
}
