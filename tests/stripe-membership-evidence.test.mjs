import test from 'node:test'
import assert from 'node:assert/strict'
import { stripeMembershipEvidence, subscriptionIdForEvent } from '../src/lib/stripeMembershipEvidence.ts'
import { membershipAccess } from '../src/lib/membershipPolicy.ts'

const start=1798114261, end=1800792661, now=start*1000+1000, prices={monthly:'price_test_month',yearly:'price_test_year'}
const price={id:prices.monthly,livemode:false,active:true,type:'recurring',currency:'eur',unit_amount:499,recurring:{interval:'month',interval_count:1,usage_type:'licensed'}}
const item={id:'si_fixture',price,quantity:1,current_period_start:start,current_period_end:end}
const sub={id:'sub_fixture',customer:'cus_fixture',livemode:false,status:'active',collection_method:'charge_automatically',items:{data:[item],has_more:false},latest_invoice:'in_fixture',trial_start:start-604800,trial_end:start,default_payment_method:'pm_fixture'}
const line={amount:499,currency:'eur',quantity:1,pricing:{price_details:{price:prices.monthly}},parent:{subscription_item_details:{subscription_item:item.id,proration:false}},period:{start,end}}
const invoice={id:'in_fixture',livemode:false,customer:sub.customer,parent:{subscription_details:{subscription:sub.id}},status:'paid',collection_method:'charge_automatically',currency:'eur',amount_paid:499,amount_remaining:0,lines:{data:[line],has_more:false}}
const evidence=(s=sub,i=invoice,n=now)=>stripeMembershipEvidence(s,i,prices,n)
test('valid paid invoice grants precisely the covered monthly period',()=>{
 const proof=evidence(); assert.equal(proof.paidInvoiceConfirmed,true)
 assert.equal(proof.paidUntil,new Date(end*1000).toISOString())
 assert.equal(membershipAccess({createdAt:'2026-12-17T00:00:00Z',cutoverAt:'2026-12-16T00:00:00Z',stripeState:proof.status,paidUntil:proof.paidUntil,paidInvoiceConfirmed:proof.paidInvoiceConfirmed},now),'paid')
})
test('yearly invoice at EUR 50',()=>{
 const yearlyEnd=1829650261
 const annual={...item,price:{...price,id:prices.yearly,unit_amount:5000,recurring:{...price.recurring,interval:'year'}},current_period_end:yearlyEnd}
 const s={...sub,items:{data:[annual]}}
 const i={...invoice,amount_paid:5000,lines:{data:[{...line,amount:5000,pricing:{price_details:{price:prices.yearly}},period:{start,end:yearlyEnd}}]}}
 assert.equal(evidence(s,i).paidUntil,new Date(yearlyEnd*1000).toISOString())
})
for(const [label,s,i] of [
 ['zero-euro trial invoice',sub,{...invoice,amount_paid:0}],
 ['open invoice',sub,{...invoice,status:'open'}],
 ['bank refusal',{...sub,status:'past_due'},invoice],
 ['pending authentication',{...sub,status:'incomplete'},invoice],
 ['canceled',{...sub,status:'canceled'},invoice],
 ['wrong currency',sub,{...invoice,currency:'usd'}],
 ['wrong customer',sub,{...invoice,customer:'cus_other'}],
 ['other subscription',sub,{...invoice,parent:{subscription_details:{subscription:'sub_other'}}}],
 ['old invoice',sub,{...invoice,id:'in_old'}],
 ['out of band payment',sub,{...invoice,paid_out_of_band:true}],
 ['partial amount',sub,{...invoice,amount_paid:400,amount_remaining:99}],
 ['wrong item',sub,{...invoice,lines:{data:[{...line,parent:{subscription_item_details:{subscription_item:'si_other',proration:false}}}]}}],
 ['wrong period',sub,{...invoice,lines:{data:[{...line,period:{start:start-100,end}}]}}],
 ['live subscription',{...sub,livemode:true},invoice],
 ['live invoice',sub,{...invoice,livemode:true}],
 ['paused collection',{...sub,pause_collection:{behavior:'void'}},invoice],
 ['no invoice',sub,null],
])test(label,()=>assert.equal(evidence(s,i).paidInvoiceConfirmed,false))
test('expiry is denied exactly at the boundary',()=>assert.equal(evidence(sub,invoice,end*1000).paidInvoiceConfirmed,false))
test('trial grants only exactly seven days with attached payment method',()=>{
 const trial={...sub,status:'trialing'}
 assert.equal(evidence(trial,null,(start-1)*1000).trialPaymentMethodConfirmed,true)
 assert.equal(evidence({...trial,default_payment_method:null},null,(start-1)*1000).trialPaymentMethodConfirmed,false)
 assert.equal(evidence({...trial,trial_end:start+1},null,(start-1)*1000).trialPaymentMethodConfirmed,false)
 assert.equal(evidence(trial,null,start*1000).trialPaymentMethodConfirmed,false)
})
test('supported and live event routing',()=>{
 const event={type:'invoice.paid',data:{object:invoice}}
 assert.equal(subscriptionIdForEvent(event),sub.id)
 assert.equal(subscriptionIdForEvent({...event,type:'invoice.payment_failed'}),sub.id)
 assert.equal(subscriptionIdForEvent({...event,data:{object:{livemode:false,subscription:sub.id}}}),sub.id)
 assert.equal(subscriptionIdForEvent({...event,data:{object:{...invoice,livemode:true}}}),'')
 assert.equal(subscriptionIdForEvent({type:'checkout.session.completed',data:{object:{livemode:false,mode:'subscription',status:'complete',subscription:sub.id}}}),sub.id)
})
