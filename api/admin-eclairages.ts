// Retired public and administrative routes. No database access or article content.
type Request = { method?: string }
type Response = {
  status: (code: number) => Response
  setHeader: (name: string, value: string) => void
  end: (body?: string) => void
}
export default function handler(req: Request, res: Response) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.setHeader('X-Robots-Tag', 'noindex')
  res.setHeader('Cache-Control', 'no-store')
  res.status(410).end(req.method === 'HEAD' ? undefined : '<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Page retirée | Les Courriers du Cœur</title><main style="max-width:640px;margin:60px auto;padding:24px;font-family:Georgia,serif;color:#654b3d"><h1>Cette page n’est plus disponible.</h1><p><a href="/">Retour aux Courriers du Cœur</a></p><p><a href="/ressources">Découvrir les Ressources du Cœur</a></p></main></html>')
}
