import {requireAdmin} from '../_shared/auth.ts'
import {corsHeaders,json} from '../_shared/http.ts'

const roles=['user','reviewer','admin'] as const

Deno.serve(async request=>{
 if(request.method==='OPTIONS')return new Response('ok',{headers:corsHeaders})
 try{
  const {client,user:operator}=await requireAdmin(request)
  const body=await request.json() as {email?:unknown,password?:unknown,displayName?:unknown,department?:unknown,role?:unknown,active?:unknown}
  const email=typeof body.email==='string'?body.email.trim().toLowerCase():''
  const password=typeof body.password==='string'?body.password:''
  const displayName=typeof body.displayName==='string'?body.displayName.trim():''
  const department=typeof body.department==='string'?body.department.trim():''
  if(body.role!==undefined&&(typeof body.role!=='string'||!roles.includes(body.role as typeof roles[number])))throw Error('无效的角色')
  if(body.active!==undefined&&typeof body.active!=='boolean')throw Error('无效的账号状态')
  const role=typeof body.role==='string'?body.role:'user'
  const active=body.active!==false
  if(!/^\S+@\S+\.\S+$/.test(email))throw Error('请输入有效邮箱')
  if(password.length<8)throw Error('密码至少 8 位')
  if(!displayName)throw Error('姓名不能为空')
  const {data:created,error:createError}=await client.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{display_name:displayName,department:department||null}})
  if(createError||!created.user)throw createError||Error('账号创建失败')
  try{
   const {data:profile,error:profileError}=await client.rpc('admin_update_account',{p_operator_id:operator.id,p_user_id:created.user.id,p_action:'create',p_role:role,p_reason:'管理员直接创建账号',p_active:active}).single()
   if(profileError)throw profileError
   return json({user:profile})
  }catch(error){
   const {error:rollbackError}=await client.auth.admin.deleteUser(created.user.id)
   if(rollbackError)throw Error('账号初始化失败，待启用账号清理失败，请在管理后台核对后处理。')
   throw error
  }
 }catch(error){return json({error:error instanceof Error?error.message:String(error)},400)}
})
