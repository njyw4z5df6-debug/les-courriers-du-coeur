import test from 'node:test'
import assert from 'node:assert/strict'
import { createIsolatedDispatcher } from './dispatcher.mjs'
const sample={enabled:true,measurementOrigin:'https://measurement.example.invalid',destination:'AW-1234567890/Test_Label',now:()=>1000}
const eventId='a'.repeat(32)
const receipt='F'.repeat(40)
const ctx={url:sample.measurementOrigin+'/confirmation',consent:true,receipt}
const proof={status:'confirmed',consent:true,attributed:true,eventId,expiresAt:2000}
const cases=[
  [
    "confirmed",
    {},
    {},
    {
      "status": "confirmed",
      "consent": true,
      "attributed": true,
      "eventId": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "expiresAt": 2000
    },
    true
  ],
  [
    "disabled",
    {
      "enabled": false
    },
    {},
    {
      "status": "confirmed",
      "consent": true,
      "attributed": true,
      "eventId": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "expiresAt": 2000
    },
    false
  ],
  [
    "main host",
    {
      "measurementOrigin": "https://www.lescourriersducoeur.fr"
    },
    {
      "url": "https://www.lescourriersducoeur.fr/confirmation"
    },
    {
      "status": "confirmed",
      "consent": true,
      "attributed": true,
      "eventId": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "expiresAt": 2000
    },
    false
  ],
  [
    "subdomain",
    {
      "measurementOrigin": "https://ads.lescourriersducoeur.fr"
    },
    {
      "url": "https://ads.lescourriersducoeur.fr/confirmation"
    },
    {
      "status": "confirmed",
      "consent": true,
      "attributed": true,
      "eventId": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "expiresAt": 2000
    },
    false
  ],
  [
    "private path",
    {},
    {
      "url": "https://measurement.example.invalid/compte"
    },
    {
      "status": "confirmed",
      "consent": true,
      "attributed": true,
      "eventId": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "expiresAt": 2000
    },
    false
  ],
  [
    "query",
    {},
    {
      "url": "https://measurement.example.invalid/confirmation?email=test"
    },
    {
      "status": "confirmed",
      "consent": true,
      "attributed": true,
      "eventId": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "expiresAt": 2000
    },
    false
  ],
  [
    "referrer",
    {},
    {
      "referrer": "https://www.lescourriersducoeur.fr/compte"
    },
    {
      "status": "confirmed",
      "consent": true,
      "attributed": true,
      "eventId": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "expiresAt": 2000
    },
    false
  ],
  [
    "no consent",
    {},
    {
      "consent": false
    },
    {
      "status": "confirmed",
      "consent": true,
      "attributed": true,
      "eventId": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "expiresAt": 2000
    },
    false
  ],
  [
    "unconfirmed",
    {},
    {},
    {
      "status": "pending",
      "consent": true,
      "attributed": true,
      "eventId": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "expiresAt": 2000
    },
    false
  ],
  [
    "no server consent",
    {},
    {},
    {
      "status": "confirmed",
      "consent": false,
      "attributed": true,
      "eventId": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "expiresAt": 2000
    },
    false
  ],
  [
    "not attributed",
    {},
    {},
    {
      "status": "confirmed",
      "consent": true,
      "attributed": false,
      "eventId": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "expiresAt": 2000
    },
    false
  ],
  [
    "expired",
    {},
    {},
    {
      "status": "confirmed",
      "consent": true,
      "attributed": true,
      "eventId": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "expiresAt": 999
    },
    false
  ],
  [
    "invalid id",
    {},
    {},
    {
      "status": "confirmed",
      "consent": true,
      "attributed": true,
      "eventId": "test@example.invalid",
      "expiresAt": 2000
    },
    false
  ],
  [
    "invalid receipt",
    {},
    {
      "receipt": "test@example.invalid"
    },
    {
      "status": "confirmed",
      "consent": true,
      "attributed": true,
      "eventId": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "expiresAt": 2000
    },
    false
  ],
  [
    "bad destination",
    {
      "destination": "https://example.invalid"
    },
    {},
    {
      "status": "confirmed",
      "consent": true,
      "attributed": true,
      "eventId": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "expiresAt": 2000
    },
    false
  ]
]
for(const [name,opts,override,record,expected] of cases) test(name,async()=>{
  const calls=[]
  const d=createIsolatedDispatcher({...sample,...opts,claimReceipt:async()=>record,emit:async(...a)=>calls.push(a)})
  assert.equal(await d({...ctx,...override}),expected)
  assert.equal(calls.length,expected?1:0)
  if(expected) assert.deepEqual(calls[0],['event','conversion',{send_to:sample.destination,transaction_id:eventId}])
})
test('duplicate',async()=>{
  const calls=[]
  const d=createIsolatedDispatcher({...sample,claimReceipt:async()=>proof,emit:async(...a)=>calls.push(a)})
  const result=await Promise.all([d(ctx),d(ctx)])
  assert.equal(result.filter(Boolean).length,1)
  assert.equal(await d(ctx),false)
  assert.equal(calls.length,1)
})
