import assert from 'node:assert/strict'
import { test } from 'node:test'
import sharp from 'sharp'
import { categoryStorage } from '../src/data/categories'
import handler, { sanitizeCourrierPhoto, courrierPhotosEnabledForServer } from '../api/_courrier-photo'
import adminCourriers from '../api/admin-courriers'

test('JPEG output strips metadata and is bounded; SVG and bad bytes rejected', async () => {
  const input = await sharp({ create: {width: 2000, height: 800, channels: 3, background: '#ff00aa'} })
    .withExif({ IFD0: { Artist: 'test identifying information' } }).jpeg().toBuffer()
  assert.ok((await sharp(input).metadata()).exif)
  const output = await sanitizeCourrierPhoto(input.toString('base64'))
  assert.ok(output)
  const info = await sharp(output).metadata()
  assert.equal(info.format, 'jpeg')
  assert.equal(info.width, 1200)
  assert.equal(info.exif, undefined)
  assert.equal(info.icc, undefined)
  assert.equal(await sanitizeCourrierPhoto(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>').toString('base64')), null)
  assert.equal(await sanitizeCourrierPhoto(Buffer.from('not a photo').toString('base64')), null)
})

test('photo endpoint is off by default; anonymous and fake admins cannot read; members require original letter visibility', async () => {
  const fetchBefore = globalThis.fetch
  const env = { ...process.env }
  let output: { status?: number; body?: unknown } = {}
  const headers: Record<string, string> = {}
  const res = {
    setHeader: (k: string, v: string) => { headers[k] = v },
    status: (status: number) => ({ json: (body: unknown) => { output = { status, body } } }),
  }
  try {
    delete process.env.COURRIER_PHOTOS_ENABLED
    await adminCourriers({ method: 'GET', headers: {}, query: { feature:'courrier-photo', id: '1' } }, res)
    assert.equal(output.status, 404)
    process.env.COURRIER_PHOTOS_ENABLED = 'true'
    process.env.VITE_SUPABASE_URL = 'https://test.invalid'
    process.env.VITE_SUPABASE_ANON_KEY = 'test'
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-only'
    await adminCourriers({ method: 'GET', headers: {}, query: { feature:'courrier-photo', id: '1' } }, res)
    assert.equal(output.status, 401)
    const calls: string[] = []
    let visible = false
    globalThis.fetch = async (target) => {
      const url = String(target)
      calls.push(url)
      if (url.includes('/auth/v1/user')) return Response.json({ id: 'member', role: 'authenticated', user_metadata: { role: 'admin' } })
      if (url.includes('/rest/v1/courriers?')) return Response.json(visible ? [{ id: 1 }] : [])
      if (url.endsWith('cdc_read_courrier_photo')) return Response.json({ image: 'safe-image', approved: true })
      throw new Error('unexpected network call')
    }
    const request = { method: 'GET', headers: { authorization: 'Bearer test' }, query: { id: '1', admin: '1' } }
    await handler(request, res)
    assert.equal(output.status, 403)
    assert.equal(calls.length, 1)
    await handler({ ...request, query: { id: '1', admin: '' } }, res)
    assert.equal(output.status, 404)
    assert.equal(calls.some((x) => x.endsWith('cdc_read_courrier_photo')), false)
    visible = true
    await handler({ ...request, query: { id: '1', admin: '' } }, res)
    assert.equal(output.status, 200)
    assert.match(headers['Cache-Control'], /no-store/)
    assert.equal(headers['X-Robots-Tag'], 'noindex, nofollow')
  } finally { globalThis.fetch = fetchBefore; process.env = env }
})

test('sending a photo passes only a clean image and the verified member to the atomic write', async () => {
  const fetchBefore = globalThis.fetch
  const env = { ...process.env }
  try {
    Object.assign(process.env, {
      COURRIER_PHOTOS_ENABLED: 'true', VITE_SUPABASE_URL: 'https://test.invalid',
      VITE_SUPABASE_ANON_KEY: 'test', SUPABASE_SERVICE_ROLE_KEY: 'test-only',
    })
    let written: Record<string, string> | undefined
    globalThis.fetch = async (target, init) => {
      if (String(target).endsWith('/auth/v1/user')) return Response.json({
        id: 'real-member', role: 'authenticated', user_metadata: { pseudo: 'Fleur', avatar: 'fleur' },
      })
      assert.match(String(target), /cdc_create_courrier_photo$/)
      written = JSON.parse(String(init?.body))
      return Response.json(29)
    }
    const input = await sharp({ create: {width: 80, height: 80, channels: 3, background: '#ff00aa'} })
      .withExif({ IFD0: { Artist: 'test identifying information' } }).png().toBuffer()
    const out = await handler({
      method: 'POST', headers: { authorization: 'Bearer test' },
      body: { categorie: categoryStorage('Deuil & Perte'), message: '  Test photo  ', photo: input.toString('base64'), auteur_id: 'wrong', valide: true },
    }, {
      setHeader: () => undefined, status: (status) => ({ json: (body) => ({ status, body }) }),
    })
    assert.deepEqual(out, { status: 201, body: { ok: true } })
    assert.equal(written?.p_user, 'real-member')
    assert.equal(written?.p_message, 'Test photo')
    assert.equal(written?.p_pseudo, 'Fleur')
    assert.deepEqual(Object.keys(written ?? {}).sort(), ['p_user','p_pseudo','p_categorie','p_message','p_avatar','p_image'].sort())
    const stored = await sharp(Buffer.from(written?.p_image ?? '', 'base64')).metadata()
    assert.equal(stored.exif, undefined)
    assert.equal(stored.format, 'jpeg')
  } finally { globalThis.fetch = fetchBefore; process.env = env }
})

test('release defaults to production only and respects explicit off', () => {
  const env = { ...process.env }
  try {
    delete process.env.COURRIER_PHOTOS_ENABLED
    process.env.VERCEL_ENV = 'preview'
    assert.equal(courrierPhotosEnabledForServer(), false)
    process.env.VERCEL_ENV = 'production'
    assert.equal(courrierPhotosEnabledForServer(), true)
    process.env.COURRIER_PHOTOS_ENABLED = 'false'
    assert.equal(courrierPhotosEnabledForServer(), false)
  } finally { process.env = env }
})
