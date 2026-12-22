export default function handler(_req: unknown, res: { status: (code: number) => { json: (body: unknown) => void } }) {
  return res.status(410).json({error: 'Actualisez votre espace de modération. Les statistiques sont désormais accessibles directement depuis le service sécurisé.'})
}
