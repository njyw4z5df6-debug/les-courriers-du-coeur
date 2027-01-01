import test from 'node:test'
import assert from 'node:assert/strict'
import { createReceiptService } from './receipt-service.mjs'
import { createIsolatedDispatcher } from './dispatcher.mjs'
const flow = 'd'.repeat(32)
const user = '3d4266cb-3a4b-4557-9c2c-fd790f0a237b'
function fixture(overrides = {}) {
  let time = 1000000
  let consent = true
  const rows = new Map(), members = new Set(), flows = new Set()
  const config = {
    secret: Buffer.alloc(32, 24), now: () => time,
    verifySignup: async ({flowId, accessToken}) => accessToken === 'fictitious-auth-token' ? ({ memberId:user, flowId, consent:true, attributed:true, isNew:true, startedAt:time-200, createdAt:time-100, confirmedAt:time-50, ...overrides }) : null,
    store: {
      async reserve(r) { if (members.has(r.dedup)||flows.has(r.flowId)) return false; rows.set(r.key,r); members.add(r.dedup); flows.add(r.flowId); return true },
      async consume({key,now}) { const row=rows.get(key); if(!row||row.expiresAt<=now||!consent) return null; rows.delete(key); return row },
    },
  }
  return { service:createReceiptService(config), second:()=>createReceiptService(config), rows, advance:ms=>time+=ms, revoke:()=>consent=false, now:()=>time }
}
const req = {flowId:flow,accessToken:'fictitious-auth-token'}
test('valid signed receipt, single claim across server instances, no raw member ID', async()=>{
  const h=fixture(); const token=await h.service.issue(req); assert.match(token,/^[a-f0-9]{96}$/); assert.doesNotMatch(JSON.stringify([...h.rows.values()]),new RegExp(user));
  const result=await Promise.all([h.service.claim(token),h.second().claim(token)]); assert.equal(result.filter(Boolean).length,1); assert.deepEqual(Object.keys(result.find(Boolean)).sort(),['attributed','consent','eventId','expiresAt','status']); assert.equal(await h.service.claim(token),null)
})
test('duplicate signup across distinct flow rejected',async()=>{const h=fixture();assert.ok(await h.service.issue(req));assert.equal(await h.second().issue({...req,flowId:'e'.repeat(32)}),null)})
test('forged signature rejected',async()=>{const h=fixture();const t=await h.service.issue(req);assert.equal(await h.service.claim(t.slice(0,-1)+(t.endsWith('0')?'1':'0')),null);assert.ok(await h.service.claim(t))})
test('expiry and consent withdrawal',async()=>{const h=fixture();const t=await h.service.issue(req);h.advance(300001);assert.equal(await h.service.claim(t),null);const h2=fixture();const t2=await h2.service.issue(req);h2.revoke();assert.equal(await h2.service.claim(t2),null)})
test('invalid authentication and old accounts denied',async()=>{assert.equal(await fixture().service.issue({...req,accessToken:'wrong'}),null);assert.equal(await fixture({isNew:false}).service.issue(req),null);assert.equal(await fixture({confirmedAt:null}).service.issue(req),null);assert.equal(await fixture({consent:false}).service.issue(req),null);assert.equal(await fixture({attributed:false}).service.issue(req),null)})
test('full fake receipt to isolated conversion adapter, minimal payload and no duplicate',async()=>{
  const h=fixture();const token=await h.service.issue(req);const calls=[];const d=createIsolatedDispatcher({enabled:true,measurementOrigin:'https://measurement.example.invalid',destination:'AW-1234567890/Test_Label',claimReceipt:h.service.claim,emit:async(...a)=>calls.push(a),now:h.now});
  const context={url:'https://measurement.example.invalid/confirmation',consent:true,receipt:token};assert.equal(await d(context),true);assert.equal(await d(context),false);assert.equal(calls.length,1);assert.deepEqual(Object.keys(calls[0][2]).sort(),['send_to','transaction_id']);assert.doesNotMatch(JSON.stringify(calls),new RegExp(user));
})
