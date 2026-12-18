type Subscription={endpoint:string;keys:{p256dh:string;auth:string}}
type Delivery={id:number;founder:boolean;subscription:Subscription}
export async function dispatchHeartChat(
  rpc:(name:string,args:object)=>Promise<Response>,
  send:(sub:Subscription,payload:string)=>Promise<unknown>,
  valid:(sub:Subscription)=>boolean,
){
  const response=await rpc('heart_chat_claim_push',{})
  if(!response.ok)return {handled:0,failed:1}
  const rows:Delivery[]=await response.json()
  const results=await Promise.all(rows.map(async row=>{
    if(!Number.isSafeInteger(row.id)||typeof row.founder!=='boolean'||!valid(row.subscription))return false
    try{
      await send(row.subscription,JSON.stringify({
        body:'Vous avez une nouvelle notification.',tag:'heart-chat',url:row.founder?'/moderation':'/compte?chat=coeur',
      }))
    }catch(error){
      const code=(error as {statusCode?:number}).statusCode
      if(code!==404&&code!==410)return false
    }
    return (await rpc('heart_chat_finish_push',{delivery_id:row.id})).ok
  }))
  return {handled:rows.length,failed:results.filter(x=>!x).length}
}
