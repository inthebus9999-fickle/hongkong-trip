import {createClient} from 'npm:@supabase/supabase-js@2'
const headers={'Access-Control-Allow-Origin':'https://inthebus9999-fickle.github.io','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST,OPTIONS','Cache-Control':'no-store'}
const out=(status:number,data:object={error:'Access denied'})=>Response.json(data,{status,headers})
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers})
 if(req.method!=='POST')return out(405)
 try {
 const {action,pin,secret,uid,name,photo}=await req.json()
 const url=Deno.env.get('SUPABASE_URL')!
 const key=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}').default||Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
 const pub=JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS')||'{}').default||Deno.env.get('SUPABASE_ANON_KEY')
 const opts={auth:{autoRefreshToken:false,persistSession:false}}
 const admin=createClient(url,key,opts),auth=createClient(url,pub,opts)
 const valid=typeof name==='string'&&name.trim()===name&&name.length>0&&name.length<=24&&typeof photo==='string'&&photo.length<100000&&(!photo||/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/.test(photo))
 if(action==='edit'){
 const token=req.headers.get('authorization')?.split(' ')[1]
 if(!valid||!token)return out(400)
 const user=await admin.auth.getUser(token)
 if(!user.data.user)return out(401)
 const result=await admin.from('hk_profiles').update({name,photo}).eq('uid',user.data.user.id).select('uid').single()
 return result.error?out(409):out(200,{ok:true})
 }
 if(typeof pin!=='string'||!/^\d{4}$/.test(pin))return out(403)
 const ip=req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()||'unknown'
 const gate=await admin.rpc('hk_gate',{candidate:pin,origin_key:ip})
 if(gate.error)return out(503)
 if(gate.data!==200)return out(gate.data===429?429:403)
 if(action==='list'){
 const list=await admin.from('hk_profiles').select('uid,name,photo').order('name')
 return list.error?out(503):out(200,{profiles:list.data})
 }
 if(typeof secret!=='string'||!/^\d{6}$/.test(secret))return out(403)
 let id:string
 if(action==='register'&&valid){
 const created=await admin.auth.admin.createUser({email:'hk-'+crypto.randomUUID()+'@example.invalid',email_confirm:true})
 if(!created.data.user)return out(503)
 id=created.data.user.id
 const added=await admin.rpc('hk_register',{u:id,n:name,p:photo,secret})
 if(added.error){
 if(added.error.code==='23505'){await admin.auth.admin.deleteUser(id);return out(409)}
 return out(503)
 }
 }else if(action==='login'&&typeof uid==='string'&&/^[a-f0-9-]{36}$/.test(uid)){
 const checked=await admin.rpc('hk_verify',{u:uid,secret})
 if(checked.data!==200)return out(checked.data===429?429:403)
 id=uid
 }else return out(400)
 const lookup=await admin.auth.admin.getUserById(id)
 const email=lookup.data.user?.email
 if(!email||!/^hk-[a-f0-9-]{36}@example\.invalid$/.test(email))return out(403)
 const link=await admin.auth.admin.generateLink({type:'magiclink',email})
 if(link.error||link.data.user.id!==id)return out(503)
 const exchange=await auth.auth.verifyOtp({token_hash:link.data.properties.hashed_token,type:'email'})
 const session=exchange.data.session
 if(!session||session.user.id!==id)return out(503)
 return out(200,{uid:id,access_token:session.access_token,refresh_token:session.refresh_token})
 }catch{return out(400)}
})