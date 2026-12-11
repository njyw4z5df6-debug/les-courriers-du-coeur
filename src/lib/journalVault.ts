// Versioned local vault. The server does not receive any of these values.
import { decryptJournal, encryptJournal, type EncryptedJournal } from './journalCrypto.ts'

export type JournalDraft = {
  schema: 2
  answers: Record<string, string>
  completed: number[]
  day: number
}

export function readDraft(value: unknown): JournalDraft {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid draft')
  const raw = value as Record<string, unknown>
  const answers = raw.schema === 2 ? raw.answers : raw
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) throw new Error('Invalid answers')
  const clean: Record<string, string> = {}
  for (const [key, answer] of Object.entries(answers)) {
    if ((!/^(?:[0-9]|1[0-9]|20)(?:\.(?:free|action|reflection|q2|date|discomfort))?$/.test(key) && !/^extra\.(?:start|week1|week2|end|loop|weather|sort|plan)\.[0-3]$/.test(key)) || typeof answer !== 'string' || answer.length > 10000) throw new Error('Invalid answer')
    clean[key] = answer
  }
  const completed = raw.schema === 2 ? raw.completed : []
  const day = raw.schema === 2 ? raw.day : 0
  if (!Array.isArray(completed) || completed.some(n => !Number.isInteger(n) || n < 0 || n > 20) || typeof day !== 'number' || !Number.isInteger(day) || day < 0 || day > 20) throw new Error('Invalid progress')
  return {schema: 2, answers: clean, completed: [...new Set(completed)], day}
}

export const emptyDraft = (): JournalDraft => ({schema: 2, answers: {}, completed: [], day: 0})
export async function decodeDraft(raw: string, phrase: string, context: string) {
  return readDraft(await decryptJournal(JSON.parse(raw) as EncryptedJournal, phrase, context))
}

export class VaultConflict extends Error {}
// An explicit compare-and-swap under a browser-wide lock prevents stale tabs
// overwriting a newer local snapshot. No fallback to an unsafe write.
export async function writeDraft(
  context: string, expected: string | null, draft: JournalDraft, phrase: string,
  isCurrent: () => boolean, storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage,
  locks: Pick<LockManager, 'request'> = navigator.locks,
): Promise<string> {
  if (!locks) throw new Error('Browser lock unavailable')
  const sealed = JSON.stringify(await encryptJournal(readDraft(draft), phrase, context))
  return locks.request(context, async () => {
    if (!isCurrent()) throw new Error('Session changed')
    if (storage.getItem(context) !== expected) throw new VaultConflict('Concurrent change')
    storage.setItem(context, sealed)
    return sealed
  })
}

export function draftText(draft: JournalDraft, titles: readonly string[]): string {
  return titles.map((title, day) => [
    `Jour ${day + 1} — ${title}`,
    draft.answers[String(day)] || '',
    draft.answers[day + '.q2'] || '',
    draft.answers[day + '.free'] || '',
    draft.answers[day + '.action'] || '',
    draft.answers[day + '.reflection'] || '',
    draft.answers[day + '.date'] || '',
    draft.answers[day + '.discomfort'] || '',
  ].filter(Boolean).join('\n\n')).join('\n\n──────────\n\n') + '\n\n' + Object.entries(draft.answers).filter(([key]) => key.startsWith('extra.')).map(([key,value]) => key + '\n' + value).join('\n\n')
}
