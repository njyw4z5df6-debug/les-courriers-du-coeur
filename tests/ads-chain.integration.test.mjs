import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { runInNewContext } from 'node:vm'
import { adsSignupReceipt } from '../api/plume-interactions.ts'
const main='https://www.lescourriersducoeur.fr', relay='https://lcdc-mesure-inscriptions.vercel.app', click='FAKE-LOCAL-CLICK-001';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
let counter=0;
async function scenario(opts={}) {
  const oldFetch=globalThis.fetch, oldDateNow=Date.now, start=Date.now(); let clock=start;
  Date.now=()=>clock;
  const store=new Map(); let jump, session=null, row, issued=0, claimed=0, eventId='11111111-2222-4333-8444-555555555556', posts=[], tags=[], relayScript, back;
  const user={id:'11111111-2222-4333-8444-555555555555',created_at:new Date(start).toISOString(),identities:[{provider:'email'}],email:'dummy@example.invalid',user_metadata:{pseudo:'Fictif'}};
  let confirmed={...user,email_confirmed_at:new Date(start).toISOString()};
  const env={ADS_RELAY_ENABLED:'true',VITE_SUPABASE_URL:'https://mock.invalid',VITE_SUPABASE_ANON_KEY:'fake',SUPABASE_SERVICE_ROLE_KEY:'fake-test',ADS_RECEIPT_SECRET:'a'.repeat(64)};
  Object.assign(process.env,env);
  globalThis.localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)};
  globalThis.location=new URL(main+(opts.landing??'/?gclid='+click));
  globalThis.history={state:null,replaceState(_state,_title,p){globalThis.location=new URL(p,main)}};
  globalThis.document={createElement:()=>({click(){jump=this.href},remove(){}}),body:{append(){}}};
  const code=read('src/lib/googleAdsRelay.ts').replace("import { getUserSession } from './userAuth'",'const getUserSession=()=>globalThis.__fakeSession').replace("import { SITE_HOST } from '../config/site'",`const SITE_HOST=${JSON.stringify(new URL(main).hostname)}`).replace("from './googleAdsPolicy'","from '"+new URL('../src/lib/googleAdsPolicy.ts',import.meta.url).href+"'").replace("import.meta.env.VITE_ADS_RELAY_ENABLED === 'true'",'true');
  globalThis.__fakeSession=null;
  const mod=await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(code)+'\n// '+counter++).toString('base64'));
  const nav=(p)=>{globalThis.location=new URL(main+p);mod.syncAdsArrival()};
  async function api(origin,body,authorization){let status,result;const headers={}; await adsSignupReceipt({method:'POST',headers:{origin,authorization},body},{setHeader:(k,v)=>headers[k]=v,status:s=>{status=s;return{json:x=>result=x}}});return Response.json(result,{status,headers});}
  let fail=opts.issueFails??0;
  globalThis.fetch=async (url,req={})=>{
    const u=String(url); if(u==='/api/ads-signup-receipt'){posts.push(JSON.parse(req.body).action);if(opts.withdrawOnIssue)mod.saveAdsPreference('refused'); if(fail>0){fail--;return Response.json({},{status:503})}return api(main,JSON.parse(req.body),req.headers.Authorization)}
    if(u==='https://mock.invalid/auth/v1/signup')return Response.json(opts.instant?{access_token:'local-token',user:confirmed}:user);
    if(u==='https://mock.invalid/auth/v1/token?grant_type=password')return Response.json({access_token:'local-token',user:confirmed});
    if(u==='https://mock.invalid/auth/v1/user')return Response.json(confirmed);
    if(u.startsWith('https://mock.invalid/rest/v1/ads_signup_receipts')){
      if(req.method==='DELETE')return new Response(null,{status:204});
      if(req.method==='POST'){if(row)return new Response(null,{status:409});row=JSON.parse(req.body);issued++;return new Response(null,{status:201})}
      if(req.method==='PATCH'){if(!row||claimed||!u.includes(row.receipt_hash))return Response.json([]);claimed++;return Response.json([{event_id:eventId}])}
    }
    throw Error('Forbidden network: '+u)
  };
  // Use the real AccountPage submit implementation, with only external dependencies simulated.
  const account=read('src/pages/AccountPage.tsx');const submission=account.slice(account.indexOf('  async function submit('),account.indexOf('  const avatars ='));
  const submit=Function('ctx',`with(ctx){${stripTypeScriptTypes(submission)};return submit}`)({
    get mode(){return session?'login':currentMode},setStatus(){},setLoading(){},track(){},clearPendingPaidSignup(){},supabaseUrl:'https://mock.invalid',supabaseKey:'fake',email:'dummy@example.invalid',password:'fake-password',pseudo:'Fictif',saveUserSession:s=>{globalThis.__fakeSession=s},getUserSession:()=>globalThis.__fakeSession,setSession:s=>{session=s},consumePaidSignup:()=>false,returnPath:null,returnToWrite:false,returnLetterId:null,relayConfirmedSignup:mod.relayConfirmedSignup,clearAdsArrival:mod.clearAdsArrival,clearLetterReturn(){},consumePaidArrivalForConfirmation:()=>false,rememberPendingPaidSignup:async()=>{},rememberAdsSignup:mod.rememberAdsSignup,rememberLetterReturn(){},setMode:m=>{currentMode=m},clearPaidArrival(){},consumeConfirmedPaidSignup:async()=>false,consumeAdsSignup:mod.consumeAdsSignup,setPassword(){}
  });let currentMode='signup';
  const form=()=>submit({preventDefault(){}});
  const performRelay=async (href=jump,{scriptFailure=false,referrer='',tamper=false}={})=>{
    if(!href)return; let loc=new URL(href); if(tamper)loc.hash+='&extra=x';const window={};const status={};
    const history={replaceState(_a,_b,p){loc=new URL(p,relay)}}; const location={get hash(){return loc.hash},get search(){return loc.search},get href(){return loc.href},replace(p){back=p}};
    await runInNewContext(read('experiments/ads-relay/confirmation.js'),{location,history,window,URLSearchParams,Date,document:{referrer,getElementById:()=>status,createElement:()=>({}),head:{append(s){relayScript=s.src;if(scriptFailure)s.onerror();else s.onload();tags.push(...window.dataLayer.map(x=>Array.from(x)))}}},fetch:async(url,req)=>{assert.equal(url,main+'/api/ads-signup-receipt');assert.equal(req.credentials,'omit'); assert.equal(req.referrerPolicy,'no-referrer');return api(relay,JSON.parse(req.body))},setTimeout:()=>1,clearTimeout(){}});
    // The production relay starts an async IIFE without awaiting it; drain the local tasks.
    await new Promise(resolve=>setImmediate(resolve));
  };
  try {
    if(opts.consent!==null)mod.saveAdsPreference(opts.consent??'accepted');
    nav(opts.route??'/compte?mode=inscription');
    if(opts.expireBefore)clock+=31*60*1000;
    await form();
    if(!opts.instant){
      assert.equal(issued,0);
      if(opts.newBrowser){store.clear()}
      if(opts.privateRoute){nav('/ecrire')}
      if(opts.revoke)mod.saveAdsPreference('refused');
      if(opts.expireAfter)clock+=31*60*1000;
      if(opts.wrongUser)confirmed={...confirmed,id:'99999999-2222-4333-8444-555555555555'};
      nav(opts.callback??'/#type=signup');
      if(!opts.loginOnCallback)nav('/compte');
      await form();
    }
    await performRelay(jump,{scriptFailure:opts.scriptFailure,referrer:opts.referrer,tamper:opts.tamper});
    if(opts.replay)await performRelay(jump);
    return {issued,claimed,posts,tags,relayScript,back,row,storage:[...store.keys()],jump};
  }finally{globalThis.fetch=oldFetch;Date.now=oldDateNow;delete globalThis.__fakeSession;delete globalThis.document;delete globalThis.localStorage;delete globalThis.location;delete globalThis.history;}
}
const events=r=>r.tags.filter(x=>x[0]==='event'&&x[1]==='conversion');
for(const [name,opts] of [['instant signup',{instant:true}],['email confirmation',{}],['callback login with fragment',{callback:'/compte#type=signup&access_token=FAKE_PRIVATE_TOKEN',loginOnCallback:true}],['server retry once',{instant:true,issueFails:1}],['replayed receipt',{instant:true,replay:true}],['gbraid',{instant:true,landing:'/?gbraid='+click}],['wbraid',{instant:true,landing:'/?wbraid='+click}]])test(name,async()=>{const r=await scenario(opts);assert.equal(r.issued,1);assert.equal(r.claimed,1);assert.equal(events(r).length,1);assert.equal(events(r)[0][2].send_to,'AW-18531105451/8TIxCK_u_MkdEKv1qIRF');assert.equal(events(r)[0][2].transaction_id,'11111111-2222-4333-8444-555555555556');assert.doesNotMatch(JSON.stringify(r.tags),/dummy|local-token|Fictif|receipt=|FAKE_PRIVATE_TOKEN/);assert.doesNotMatch(JSON.stringify(r.row),/FAKE-LOCAL|dummy|11111111/);});
for(const [name,opts] of [['refused consent',{consent:'refused'}],['no consent',{consent:null}],['private route',{privateRoute:true}],['withdrawn consent',{revoke:true}],['different browser',{newBrowser:true}],['expired click',{expireAfter:true}],['wrong account',{wrongUser:true}],['direct traffic',{landing:'/'}],['unexpected campaign parameter',{landing:'/?gclid='+click+'&utm_campaign=example'}],['both receipt attempts fail',{issueFails:2}]])test(name,async()=>{const r=await scenario(opts);assert.equal(r.issued,0);assert.equal(r.claimed,0);assert.equal(events(r).length,0)});
for(const [name,opts] of [['relay script blocked',{scriptFailure:true}],['relay referrer present',{referrer:main}],['tampered relay URL',{tamper:true}],['consent withdrawn during issue',{withdrawOnIssue:true}]])test(name,async()=>{const r=await scenario({instant:true,...opts});assert.equal(r.issued,1);assert.equal(events(r).length,0);assert.equal(r.claimed,opts.scriptFailure?1:0)});

for(const [name,opts] of [['callback wrong user',{wrongUser:true}],['callback revoked consent',{revoke:true}],['callback expired',{expireAfter:true}]])test(name,async()=>{const r=await scenario({callback:'/compte#type=signup',loginOnCallback:true,...opts});assert.equal(r.issued,0);assert.equal(r.claimed,0);assert.equal(events(r).length,0)});
