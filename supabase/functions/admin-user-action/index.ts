import {requireAdmin} from '../_shared/auth.ts'
import {corsHeaders,json} from '../_shared/http.ts'
import {assertRequestDevice} from '../_shared/device.ts'

type Action='approve'|'disable'|'reject'|'restore'|'set-role'|'set-validity'|'set-device-binding'|'set-device-public-key'|'delete'|'reset-password'
const actions=new Set<Action>(['approve','disable','reject','restore','set-role','delete','reset-password','set-validity','set-device-binding','set-device-public-key'])
const roles=new Set(['user','reviewer','admin'])

Deno.serve(async request=>{
 if(request.method==='OPTIONS')return new Response('ok',{headers:corsHeaders})
 try{
  const {client,user:operator}=await requireAdmin(request)
  const body=await request.json() as {userId?:unknown,action?:unknown,role?:unknown,reason?:unknown,password?:unknown,accessStartsAt?:unknown,accessExpiresAt?:unknown,cpuSerial?:unknown,macAddresses?:unknown,publicKey?:unknown}
  const userId=typeof body.userId==='string'?body.userId:''
  const action=typeof body.action==='string'?body.action as Action:''
  const reason=typeof body.reason==='string'?body.reason.trim():null
  if(!userId||!actions.has(action))throw Error('无效的用户或操作')
  if(userId===operator.id&&['disable','reject','delete'].includes(action))throw Error('管理员不能停用自己的账号')
  if(userId===operator.id&&action==='set-role'&&body.role!=='admin')throw Error('管理员不能降低自己的权限')
  if(action==='set-validity'){
   const parseDate=(value:unknown)=>value===null||value===''?null:typeof value==='string'&&Number.isFinite(Date.parse(value))?new Date(value).toISOString():undefined
   const accessStartsAt=parseDate(body.accessStartsAt),accessExpiresAt=parseDate(body.accessExpiresAt)
   if(accessStartsAt===undefined||accessExpiresAt===undefined)throw Error('账号使用期限格式无效')
   if(accessStartsAt&&accessExpiresAt&&Date.parse(accessStartsAt)>=Date.parse(accessExpiresAt))throw Error('到期时间必须晚于开始时间')
   const {data:user,error:updateError}=await client.rpc('admin_set_account_validity',{p_operator_id:operator.id,p_user_id:userId,p_access_starts_at:accessStartsAt,p_access_expires_at:accessExpiresAt}).single()
   if(updateError)throw updateError
   return json({user})
  }
  if(action==='set-device-public-key'){
   if(body.publicKey!==null&&body.publicKey!==undefined&&typeof body.publicKey!=='string')throw Error('设备公钥格式无效')
   const publicKey=typeof body.publicKey==='string'?body.publicKey.replace(/\s+/g,''):null
   if(publicKey&&!/^[A-Za-z0-9+/]{80,512}={0,2}$/.test(publicKey))throw Error('设备公钥格式无效，请粘贴连接器导出的完整设备绑定码')
   const {data:user,error:updateError}=await client.rpc('admin_set_device_public_key',{p_operator_id:operator.id,p_user_id:userId,p_device_public_key:publicKey}).single()
   if(updateError)throw updateError
   return json({user})
  }
  if(action==='set-device-binding'){
   if(body.cpuSerial!==null&&body.cpuSerial!==undefined&&body.cpuSerial!==''&&typeof body.cpuSerial!=='string')throw Error('CPU序列号格式无效')
   if(body.macAddresses!==null&&body.macAddresses!==undefined&&!Array.isArray(body.macAddresses))throw Error('MAC地址格式无效')
   if(Array.isArray(body.macAddresses)&&body.macAddresses.some(value=>typeof value!=='string'))throw Error('MAC地址格式无效')
   const cpuSerial=typeof body.cpuSerial==='string'&&body.cpuSerial.trim()?body.cpuSerial.trim().toUpperCase():null
   const macAddresses=Array.isArray(body.macAddresses)?body.macAddresses.map(value=>(value as string).replace(/[:-]/g,'').trim().toUpperCase()):null
   if(macAddresses&&macAddresses.length>32)throw Error('最多支持32个网卡MAC地址')
   if(userId===operator.id&&cpuSerial)assertRequestDevice({device_cpu_serial:cpuSerial,device_mac_addresses:macAddresses},request)
   const {data:user,error:updateError}=await client.rpc('admin_set_device_binding',{p_operator_id:operator.id,p_user_id:userId,p_device_cpu_serial:cpuSerial,p_device_mac_addresses:macAddresses}).single()
   if(updateError)throw updateError
   return json({user})
  }
  if(action==='reset-password'){
   const password=typeof body.password==='string'?body.password:''
   if(password.length<8)throw Error('密码至少 8 位')
   // Record the request before the Auth API call. Never include a password in logs.
   const {error:requestError}=await client.from('approval_logs').insert({user_id:userId,operator_id:operator.id,action:'reset-password-requested',reason:'管理员申请重设密码'})
   if(requestError)throw requestError
   const {error:passwordError}=await client.auth.admin.updateUserById(userId,{password})
   if(passwordError)throw passwordError
   const {error:auditError}=await client.from('approval_logs').insert({user_id:userId,operator_id:operator.id,action:'reset-password',reason:'管理员已重设密码'})
   return json({user:{id:userId},warning:auditError?'密码已修改，完成状态的审计记录写入失败，请管理员核对。':undefined})
  }
  if(action==='set-role'&&!roles.has(String(body.role)))throw Error('无效的角色')
  const {data,error}=await client.rpc('admin_update_account',{p_operator_id:operator.id,p_user_id:userId,p_action:action,p_role:typeof body.role==='string'?body.role:null,p_reason:reason}).single()
  if(error)throw error
  return json({user:data})
 }catch(error){return json({error:error instanceof Error?error.message:'账号操作失败，请稍后重试。'},400)}
})
