type Subscription = { endpoint: string; keys: { p256dh: string; auth: string } }
type Delivery = { id: number; source: keyof typeof messages; source_id: number; subscription: Subscription }
const messages = {
  reponses: 'Une réponse à un courrier attend ta validation.',
  plume_commentaires: 'Un commentaire sur une Plume attend ta validation.',
  submissions: 'Un message du Café attend ta validation.',
}

export async function dispatchAdmin(
  rpc: (name: string, args: object) => Promise<Response>,
  send: (sub: Subscription, payload: string) => Promise<unknown>,
  valid: (sub: Subscription) => boolean,
) {
  const response = await rpc('admin_claim_contribution_push', {})
  if (!response.ok) throw new Error('Admin queue unavailable')
  const rows: Delivery[] = await response.json()
  const results = await Promise.all(rows.map(async row => {
    if (!valid(row.subscription) || !Object.hasOwn(messages, row.source)) return false
    try {
      await send(row.subscription, JSON.stringify({
        body: messages[row.source], tag: 'moderation-' + row.source + '-' + row.source_id, url: row.source === 'plume_commentaires' ? '/moderation#admin-plume-comments' : '/moderation',
      }))
    } catch (error) {
      const code = (error as { statusCode?: number }).statusCode
      console.warn('admin-push failed', Number(code || 0))
      if (code === 404 || code === 410) {
        await rpc('admin_expire_contribution_push', { delivery_id: row.id })
      }
      return false
    }
    return (await rpc('admin_finish_contribution_push', { delivery_id: row.id })).ok
  }))
  return { handled: rows.length, failed: results.filter(ok => !ok).length }
}
