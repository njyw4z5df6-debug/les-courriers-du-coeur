import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import handler from '../api/admin-eclairages.ts'
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
test('old public and administrative endpoints return 410 without data access', () => {
  for (const method of ['GET','HEAD','POST','DELETE']) {
    const headers = {}
    let status, body
    const res = { setHeader: (name,value) => {headers[name]=value}, status: code => {status=code;return res}, end: value => {body=value} }
    handler({method},res)
    assert.equal(status,410)
    assert.equal(headers['X-Robots-Tag'],'noindex')
    assert.equal(headers['Cache-Control'],'no-store')
    if(method==='HEAD') assert.equal(body,undefined)
    else assert.match(body,/Retour aux Courriers du Cœur/)
  }
  const routes=JSON.parse(read('vercel.json')).rewrites
  for(const source of ['/eclairages','/eclairages/:slug*']) assert.equal(routes.find(r=>r.source===source)?.destination,'/api/admin-eclairages')
})
test('public navigation and sitemap contain no retired links', () => {
  for(const file of ['src/pages/HomePage.tsx','src/components/Header.tsx','src/pages/ThemePage.tsx','src/pages/SearchGuidePage.tsx','src/pages/SearchArticlePage.tsx','src/pages/ResourcesPage.tsx','src/pages/ModerationPage.tsx','vite.config.ts','public/sitemap.xml']) {
    assert.doesNotMatch(read(file), /\/eclairages|Éclairages du Cœur|AdminEclairages/)
  }
  assert.equal(existsSync(new URL('../.github/workflows/refresh-seo.yml', import.meta.url)),false)
})
test('built pages retain the 15 themes and no retired URL', {skip:!existsSync(new URL('../dist/sitemap.xml',import.meta.url))}, () => {
  const sitemap=read('dist/sitemap.xml')
  assert.equal([...sitemap.matchAll(/<loc>[^<]+\/themes\//g)].length,15)
  assert.doesNotMatch(sitemap,/\/eclairages/)
  assert.equal(existsSync(new URL('../dist/eclairages',import.meta.url)),false)
  for(const path of readdirSync(new URL('../dist',import.meta.url),{recursive:true}).filter(p=>p.endsWith('.html'))) {
    assert.doesNotMatch(read('dist/'+path),/href="\/eclairages|Éclairages du Cœur/)
  }
})
