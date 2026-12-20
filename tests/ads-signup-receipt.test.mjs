import test from 'node:test'
import assert from 'node:assert/strict'
import { adsSignupReceipt } from '../api/plume-interactions.ts'
const MAIN='https://www.lescourriersducoeur.fr', RELAY='https://lcdc-mesure-inscriptions.vercel.app'
const now=Date.now(), createdAt=new Date(now-3000).toISOString()
const user={id:'11111111-2222-4333-8444-555555555555',created_at:createdAt,email_confirmed_at:createdAt,email:'fake@example.invalid',user_metadata:{pseudo:'fake'}}
const env={ADS_RELAY_ENABLED:'true',VITE_SUPABASE_URL:'https://test.example.invalid',SUPABASE_SERVICE_ROLE_KEY:'fake-service',VITE_SUPABASE_ANON_KEY:'fake-anon',ADS_RECEIPT_SECRET:'a'.repeat(64)}
const call=async(origin,body,auth='Bearer fake',method='POST')=>{
  let result,code;const headers={}
  await adsSignupReceipt({method,headers:{origin,authorization:auth},body},{setHeader:(k,v)=>headers[k]=v,status:v=>{code=v;return{json:b=>result=b}}})
  return{code,result,headers}
}
test('confirmed new signup yields random receipt, only once, claim returns only event ID; other traffic denied',async()=>{
  Object.assign(process.env,env)
  const original=globalThis.fetch
  let stored,claimed=false,requests=[]
  globalThis.fetch=async (url,opts)=>{
    requests.push({url,opts})
    if(url.endsWith('/auth/v1/user'))return Response.json(user)
    if(opts.method==='DELETE')return new Response(null,{status:204})
    if(opts.method==='POST'){
      if(stored)return new Response(null,{status:409})
      stored=JSON.parse(opts.body)
      return new Response(null,{status:201})
    }
    if(opts.method==='PATCH'){
      if(claimed||!url.includes(stored.receipt_hash))return Response.json([])
      claimed=true
      return Response.json([{event_id:'11111111-2222-4333-8444-555555555556'}])
    }
    throw Error('unexpected')
  }
  try{
    assert.equal((await call('https://bad.example',{action:'issue'})).code,403)
    assert.equal((await call(MAIN,{action:'issue',consent:false,startedAt:now-4000})).code,403)
    assert.equal((await call(MAIN,{action:'issue',consent:true,startedAt:now-100})).code,403)
    assert.equal((await call(MAIN,{action:'issue',consent:true,startedAt:now-4000},'')).code,403)
    const issue=await call(MAIN,{action:'issue',consent:true,startedAt:now-4000})
    assert.equal(issue.code,200);assert.match(issue.result.receipt,/^[a-f0-9]{64}$/)
    assert.deepEqual(Object.keys(stored).sort(),['member_fingerprint','receipt_hash'])
    assert.notEqual(stored.receipt_hash,issue.result.receipt)
    assert.doesNotMatch(JSON.stringify(stored),/fake|11111111/)
    assert.equal((await call(MAIN,{action:'issue',consent:true,startedAt:now-4000})).code,409)
    assert.equal((await call(MAIN,{action:'claim',receipt:issue.result.receipt})).code,403)
    const claim=await call(RELAY,{action:'claim',receipt:issue.result.receipt})
    assert.deepEqual(claim.result,{eventId:'11111111-2222-4333-8444-555555555556'})
    assert.equal(claim.headers['Access-Control-Allow-Origin'],RELAY)
    assert.equal((await call(RELAY,{action:'claim',receipt:issue.result.receipt})).code,403)
    assert.equal((await call(RELAY,{},'', 'OPTIONS')).code,200)
  }finally{globalThis.fetch=original}
})

test('storage outage is not misclassified as a duplicate',async()=>{
  Object.assign(process.env,env)
  const original=globalThis.fetch
  globalThis.fetch=async (url,opts)=>{
    if(url.endsWith('/auth/v1/user'))return Response.json(user)
    if(opts.method==='DELETE')return new Response(null,{status:204})
    return new Response(null,{status:500})
  }
  try{
    assert.equal((await call(MAIN,{action:'issue',consent:true,startedAt:now-4000})).code,503)
    assert.equal((await call(RELAY,{action:'claim',receipt:'a'.repeat(64)})).code,503)
  }finally{globalThis.fetch=original}
})
