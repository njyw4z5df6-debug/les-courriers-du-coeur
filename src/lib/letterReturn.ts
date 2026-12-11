// Only numeric identifiers are accepted. Never redirect to a user-supplied URL.
export function letterIdFromHash(hash: string): number | null {
  const match = /^#courrier-([1-9][0-9]{0,15})$/.exec(hash)
  if (!match) return null
  const id = Number(match[1])
  return Number.isSafeInteger(id) ? id : null
}

export function letterAccountPath(id: number, signup = false) {
  return '/compte?retour=courrier' + (signup ? '&mode=inscription' : '') + '#courrier-' + id
}

export function letterHomePath(id: number) {
  return '/#courrier-' + id
}

// Preserve the selection only when signup needs email confirmation. No text or account details.
const pendingKey = 'cdc_pending_letter_return'
export function rememberLetterReturn(id: number) {
  try { localStorage.setItem(pendingKey, JSON.stringify({ id, expiresAt: Date.now() + 24 * 60 * 60 * 1000 })) } catch { /* The original tab still has the reference. */ }
}
export function pendingLetterReturn(): number | null {
  try {
    const saved = JSON.parse(localStorage.getItem(pendingKey) || 'null')
    if (Number.isSafeInteger(saved?.id) && saved.id > 0 && typeof saved.expiresAt === 'number' && saved.expiresAt > Date.now()) return saved.id
    localStorage.removeItem(pendingKey)
  } catch { /* Ignore invalid storage. */ }
  return null
}
export function clearLetterReturn() {
  try { localStorage.removeItem(pendingKey) } catch { /* Ignore unavailable storage. */ }
}
