import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { encodeVoice,decodeVoice,voiceMime,maxVoiceBytes } from '../src/lib/heartChatMedia.ts'
import { dispatchHeartChat } from '../supabase/functions/cafe-push/heart-chat.ts'
const samples={
 'audio/webm':Uint8Array.of(26,69,223,163,0,0,0,0),
 'audio/mp4':Uint8Array.of(0,0,0,8,102,116,121,112),
 'audio/ogg':Uint8Array.of(79,103,103,83,0,0,0,0),
}
for(const [mime,bytes] of Object.entries(samples))test('audio '+mime+' encoded and decoded locally',async()=>{
 const blob=decodeVoice(encodeVoice(bytes),mime)
 assert.equal(blob.type,mime);assert.deepEqual(new Uint8Array(await blob.arrayBuffer()),bytes)
})
test('voice MIME strictly allowlisted',()=>{
 assert.equal(voiceMime('audio/webm;codecs=opus'),'audio/webm')
 assert.equal(voiceMime('text/html'),null)
 assert.throws(()=>decodeVoice(encodeVoice(samples['audio/webm']),'text/html'))
 assert.throws(()=>decodeVoice(encodeVoice(samples['audio/webm']),'audio/mp4'))
 assert.throws(()=>decodeVoice('AAAA!!==','audio/mp4'))
})
test('audio max bytes',()=>{
 assert.throws(()=>encodeVoice(new Uint8Array(maxVoiceBytes+1)))
 assert.throws(()=>encodeVoice(new Uint8Array()))
 assert.throws(()=>decodeVoice('A'.repeat(699056),'audio/webm'))
})
const subscription={endpoint:'https://example.invalid/x',keys:{p256dh:'fake',auth:'fake'}}
test('push contains only generic text, no conversation identifier or content',async()=>{
 const finished=[],payloads=[]
 const rpc=async(name,args)=>name==='heart_chat_claim_push'?Response.json([
   {id:1,founder:true,subscription,pseudo:'secret',message:'private',thread:'id'},
   {id:2,founder:false,subscription,body:'private'},
 ]):(finished.push(args.delivery_id),Response.json({}))
 const result=await dispatchHeartChat(rpc,async(sub,payload)=>{payloads.push(JSON.parse(payload))},()=>true)
 assert.deepEqual(result,{handled:2,failed:0})
 assert.deepEqual(finished,[1,2])
 assert.deepEqual(payloads,[
  {body:'Vous avez une nouvelle notification.',tag:'heart-chat',url:'/moderation'},
  {body:'Vous avez une nouvelle notification.',tag:'heart-chat',url:'/compte?chat=coeur'},
 ])
})
test('invalid subscription is not contacted',async()=>{
 let sent=false
 const rpc=async()=>Response.json([{id:1,founder:true,subscription}])
 assert.deepEqual(await dispatchHeartChat(rpc,async()=>{sent=true},()=>false),{handled:1,failed:1})
 assert.equal(sent,false)
})
test('transient push failure does not acknowledge queued item',async()=>{
 let calls=0
 const rpc=async()=>{calls++;return Response.json([{id:1,founder:true,subscription}])}
 const result=await dispatchHeartChat(rpc,async()=>{throw {statusCode:503}},()=>true)
 assert.equal(result.failed,1);assert.equal(calls,1)
})
test('expired push endpoint acknowledged without retry',async()=>{
 let finished=false
 const rpc=async(name)=>name==='heart_chat_claim_push'?Response.json([{id:1,founder:true,subscription}]):(finished=true,Response.json({}))
 assert.equal((await dispatchHeartChat(rpc,async()=>{throw {statusCode:410}},()=>true)).failed,0)
 assert.equal(finished,true)
})
test('DB draft remains closed by default and voice read scoped to chosen thread (static)',()=>{
 const sql=readFileSync(new URL('../docs/chat-du-coeur.sql',import.meta.url),'utf8')
 assert.match(sql,/enabled boolean not null default false/)
 assert.match(sql,/where thread_id=t.id and id=seen_id and voice is not null/)
 assert.match(sql,/where member_id=me for update/)
 assert.match(sql,/revoke all on function public.heart_chat_claim_push\(\),public.heart_chat_finish_push\(bigint\) from public,anon,authenticated,service_role/)
 assert.match(sql,/grant execute on function public.heart_chat_claim_push\(\),public.heart_chat_finish_push\(bigint\) to service_role/)
})

test('SQL returns uninterrupted base64 for real recordings',()=>{
 const sql=readFileSync(new URL('../docs/chat-du-coeur.sql',import.meta.url),'utf8')
 assert.ok(sql.includes("replace(encode(voice,'base64'),chr(10),'')"))
 const bytes=new Uint8Array(4096); bytes.set(samples['audio/mp4']);
 assert.equal(decodeVoice(encodeVoice(bytes),'audio/mp4').size,4096)
})
