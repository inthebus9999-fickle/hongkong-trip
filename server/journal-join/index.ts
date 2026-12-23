import {createClient} from 'npm:@supabase/supabase-js@2'
const headers={'Access-Control-Allow-Origin':'https://inthebus9999-fickle.github.io','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST,OPTIONS','Cache-Control':'no-store'}
const out=(status:number,data:object={error:'Access denied'})=>Response.json(data,{status,headers})
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers})
 if(req.method!=='POST')return out(405)
 try {
 const {code,pin,check}=await req.json()
 if(typeof code!=='string'||!/^[a-f0-9]{32}$/.test(code))return out(403)
 const url=Deno.env.get('SUPABASE_URL')!
 const key=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}').default||Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
 const pub=JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS')||'{}').default||Deno.env.get('SUPABASE_ANON_KEY')
 const opts={auth:{autoRefreshToken:false,persistSession:false}}
 const admin=createClient(url,key,opts),auth=createClient(url,pub,opts)
 if(typeof pin!=='string'||!/^\d{4}$/.test(pin))return out(403)
 const ip=req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()||'unknown'
 const gate=await admin.rpc('hk_gate',{candidate:pin,origin_key:ip})
 if(gate.error)return out(503)
 if(gate.data!==200)return out(gate.data===429?429:403)
 if(check===true)return out(200,{ok:true})
 const found=await admin.from('hk_invites').select('seat,account').eq('code',code).maybeSingle()
 if(found.error)return out(503)
 let slot=found.data
 if(!slot){
 const created=await admin.from('hk_invites').insert({code}).select('seat,account').single()
 if(created.error||!created.data)return out(503)
 slot=created.data
 }
 let id=slot.account
 if(!id){
 const created=await admin.auth.admin.createUser({email:'hk-'+crypto.randomUUID()+'@example.invalid',email_confirm:true})
 if(!created.data.user)return out(503)
 id=created.data.user.id
 const claim=await admin.from('hk_invites').update({account:id}).eq('seat',slot.seat).is('account',null).select('account').single()
 if(claim.error||!claim.data){await admin.auth.admin.deleteUser(id);return out(409)}
 }
 const lookup=await admin.auth.admin.getUserById(id)
 const email=lookup.data.user?.email
 if(!email||!/^hk-[a-f0-9-]{36}@example\.invalid$/.test(email))return out(403)
 const member=await admin.from('hk_members').select('user_id').eq('seat',slot.seat).maybeSingle()
 if(member.error||member.data&&member.data.user_id!==id)return out(403)
 if(!member.data){
 const add=await admin.from('hk_members').insert({seat:slot.seat,user_id:id})
 if(add.error)return out(409)
 }
 const link=await admin.auth.admin.generateLink({type:'magiclink',email})
 if(link.error||link.data.user.id!==id)return out(503)
 const exchange=await auth.auth.verifyOtp({token_hash:link.data.properties.hashed_token,type:'email'})
 const session=exchange.data.session
 if(!session||session.user.id!==id)return out(503)
 return out(200,{uid:id,access_token:session.access_token,refresh_token:session.refresh_token})
 }catch{return out(400)}
})