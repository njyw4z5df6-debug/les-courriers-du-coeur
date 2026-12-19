import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createGoogleTagTransport} from './google-tag.mjs'
const origin='https://neutral.example.org'
const destination='AW-1234567890/TEST_only'
const payload={send_to:destination,transaction_id:'a'.repeat(32)}
function fixture({enabled=true,approved=true,search='?gclid=synthetic_click',referrer='',path='/confirmation',hash='',existing=false,fail=false,withdraw=false}={}) {
  let loaded=0; let consent=approved
  const browser={location:{origin,pathname:path,search,hash},...(existing?{dataLayer:[]}: {})}
  const document={referrer,querySelector:()=>null,createElement:()=>({}),head:{append(script){
    loaded++
    if(fail)return script.onerror()
    if(withdraw)consent=false
    script.onload()
    // Simulate only the official queue consumer. No network request.
    setImmediate(()=>browser.dataLayer.find(x=>x[0]==='event')?.[2].event_callback())
  }}}
  const emit=createGoogleTagTransport({browser,document,origin,destination,enabled,consent:()=>consent,timeoutMs:100})
  return {emit,browser,loaded:()=>loaded}
}
test('consented isolated tag queues only the configured destination and a random transaction ID',async()=>{
  const f=fixture()
  await f.emit('event','conversion',payload)
  assert.equal(f.loaded(),1)
  const q=f.browser.dataLayer
  assert.deepEqual(q[0][2],{ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:'denied'})
  assert.equal(q[3][2].send_page_view,false)
  assert.equal(q[3][2].allow_google_signals,false)
  assert.equal(q[3][2].allow_ad_personalization_signals,false)
  assert.equal(q[4][2].transaction_id,payload.transaction_id)
  assert.equal(q[4][2].page_location,origin+'/confirmation')
  assert.equal(JSON.stringify(q).includes('synthetic_click'),false)
  await assert.rejects(f.emit('event','conversion',payload))
})
for (const options of [{enabled:false},{approved:false},{search:''},{search:'?gclid=synthetic_click&email=private'},{path:'/compte'},{hash:'#private'},{referrer:'https://member.example.org/private'},{existing:true}]) {
  test('no tag on rejected input: '+JSON.stringify(options),async()=>{
    const f=fixture(options)
    await assert.rejects(f.emit('event','conversion',payload))
    assert.equal(f.loaded(),0)
  })
}
test('never loads the tag for a payload containing identity',async()=>{
  const f=fixture()
  await assert.rejects(f.emit('event','conversion',{...payload,email:'fiction@example.org'}))
  assert.equal(f.loaded(),0)
})
test('tag load failure does not queue conversion',async()=>{
  const f=fixture({fail:true})
  await assert.rejects(f.emit('event','conversion',payload))
  assert.equal(f.browser.dataLayer.some(x=>x[0]==='event'),false)
})
test('withdrawal before dispatch does not queue conversion',async()=>{
  const f=fixture({withdraw:true})
  await assert.rejects(f.emit('event','conversion',payload))
  assert.equal(f.browser.dataLayer.some(x=>x[0]==='event'),false)
})
