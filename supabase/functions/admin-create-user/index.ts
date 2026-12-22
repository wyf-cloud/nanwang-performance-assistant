import {requireAdmin} from '../_shared/auth.ts'
import {corsHeaders,json} from '../_shared/http.ts'

Deno.serve(async request=>{
 if(request.method==='OPTIONS')return new Response('ok',{headers:corsHeaders})
 try{
  const {client,user:operator}=await requireAdmin(request)
  const body=await request.json() as {email?:string,password?:string,displayName?:string,department?:string,role?:'user'|'reviewer'|'admin',active?:boolean}
  if(!body.email||!body.password||!body.displayName)throw Error('email, password and displayName are required')
  if(body.password.length<6)throw Error('密码至少 6 位')
  const {data:created,error:createError}=await client.auth.admin.createUser({email:body.email.trim(),password:body.password,email_confirm:true,user_metadata:{display_name:body.displayName.trim(),department:body.department?.trim()||null}})
  if(createError||!created.user)throw createError||Error('账号创建失败')
  const {data:profile,error:profileError}=await client.from('profiles').update({display_name:body.displayName.trim(),department:body.department?.trim()||null,role:body.role||'user',status:body.active===false?'pending':'active',approved_by:body.active===false?null:operator.id,approved_at:body.active===false?null:new Date().toISOString()}).eq('id',created.user.id).select('*').single()
  if(profileError)throw profileError
  await client.from('approval_logs').insert({user_id:created.user.id,operator_id:operator.id,action:'create',reason:'管理员直接创建账号'})
  return json({user:profile})
 }catch(error){return json({error:error instanceof Error?error.message:String(error)},400)}
})
