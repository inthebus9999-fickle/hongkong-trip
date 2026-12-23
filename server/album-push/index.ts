import {createClient} from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'
const headers={'Access-Control-Allow-Origin':'https://inthebus9999-fickle.github.io','Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Cache-Control':'no-store'}
const respond=(status:number,data:object={})=>Response.json(data,{headers,status})
const allowed=(endpoint:string)=>{
 const u=new URL(endpoint)
 return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&['fcm.googleapis.com','web.push.apple.com','updates.push.services.mozilla.com'].includes(u.hostname)
}
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers})
 if(req.method!=='POST')return respond(405)
 try{
 const input=await req.json()
 const key=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}').default||Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
 const db=createClient(Deno.env.get('SUPABASE_URL')!,key,{auth:{persistSession:false,autoRefreshToken:false}})
 async function keys(){
 const get=()=>db.from('hk_push_config').select('keys').eq('id',1).maybeSingle()
 let pair=(await get()).data?.keys
 if(!pair){
 await db.from('hk_push_config').insert({id:1,keys:webpush.generateVAPIDKeys()})
 pair=(await get()).data?.keys
 }
 if(!pair)throw Error()
 return pair
 }
 if(input.action==='key')return respond(200,{publicKey:(await keys()).publicKey})
 if(input.event){
 if(!/^[a-f0-9-]{36}$/.test(input.event))return respond(400)
 const {data:e}=await db.from('hk_push_events').delete().eq('id',input.event).select('*').maybeSingle()
 if(!e)return respond(404)
 const pair=await keys()
 let q=db.from('hk_push_devices').select('subscription,uid').neq('uid',e.actor)
 if(e.recipient)q=q.eq('uid',e.recipient)
 const {data:targets,error}=await q
 if(error)return respond(503)
 let sent=0
 await Promise.allSettled(targets.map(async ({subscription:s,uid})=>{
 if(!allowed(s.endpoint))return
 const d=webpush.generateRequestDetails(s,JSON.stringify({post:e.post_id,kind:e.kind}),{TTL:3600,vapidDetails:{subject:'https://inthebus9999-fickle.github.io/hongkong-trip/',...pair}})
 const h=new Headers(d.headers);h.delete('content-length')
 const res=await fetch(s.endpoint,{method:'POST',headers:h,body:new Uint8Array(d.body),redirect:'error',signal:AbortSignal.timeout(10000)})
 if(res.status===404||res.status===410)await db.from('hk_push_devices').delete().eq('endpoint',s.endpoint).eq('uid',uid)
 if(res.ok)sent++
 }))
 if(sent!==targets.length)console.warn('Push delivery incomplete',sent,targets.length)
 return respond(200,{sent})
 }
 const token=req.headers.get('Authorization')?.replace(/^Bearer /,'')
 if(!token)return respond(401)
 const {data:{user}}=await db.auth.getUser(token)
 if(!user)return respond(401)
 const member=await db.from('hk_members').select('user_id').eq('user_id',user.id).maybeSingle()
 if(!member.data)return respond(403)
 const s=input.subscription
 if(!s||typeof s.endpoint!=='string'||s.endpoint.length>2000||!allowed(s.endpoint))return respond(400)
 if(input.action==='off'){
 const result=await db.from('hk_push_devices').delete().eq('uid',user.id).eq('endpoint',s.endpoint)
 return respond(result.error?503:200)
 }
 if(input.action!=='on'||!/^B[\w-]{86}$/.test(s.keys?.p256dh)||!/^[-\w]{22}$/.test(s.keys?.auth))return respond(400)
 const result=await db.from('hk_push_devices').upsert({uid:user.id,endpoint:s.endpoint,subscription:{endpoint:s.endpoint,keys:{p256dh:s.keys.p256dh,auth:s.keys.auth}}})
 return respond(result.error?503:200)
 }catch{return respond(500)}
})