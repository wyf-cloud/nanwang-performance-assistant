import {adminClient} from '../_shared/auth.ts'
import {corsHeaders,json} from '../_shared/http.ts'
import {assertRequestDevice} from '../_shared/device.ts'

Deno.serve(async request=>{
 if(request.method==='OPTIONS')return new Response('ok',{headers:corsHeaders})
 try{
  const authorization=request.headers.get('Authorization')||''
  const token=authorization.startsWith('Bearer ')?authorization.slice(7):''
  if(!token)throw Error('Missing authorization token')
  const client=adminClient()
  const {data:authData,error:authError}=await client.auth.getUser(token)
  if(authError||!authData.user)throw Error('Invalid session')
  const {data:profile,error:profileError}=await client.from('profiles').select('role,status,access_starts_at,access_expires_at,device_cpu_serial,device_mac_addresses').eq('id',authData.user.id).single()
  if(profileError||profile?.status!=='active')throw Error('Active account required')
  const now=Date.now()
  if((profile.access_starts_at&&Date.parse(profile.access_starts_at)>now)||(profile.access_expires_at&&Date.parse(profile.access_expires_at)<=now))throw Error('账号当前不在有效使用时间内')
  if(profile.role!=='admin')assertRequestDevice(profile,request)
  const body=await request.json() as {action?:unknown,libraryName?:unknown,taskId?:unknown,result?:unknown,metadata?:unknown}
  const {error}=await client.from('operation_logs').insert({user_id:authData.user.id,action:typeof body.action==='string'?body.action:'unknown',library_name:typeof body.libraryName==='string'?body.libraryName:null,task_id:typeof body.taskId==='string'?body.taskId:null,result:typeof body.result==='string'?body.result:null,metadata:body.metadata&&typeof body.metadata==='object'?body.metadata:{}})
  if(error)throw error
  return json({ok:true})
 }catch(error){return json({error:error instanceof Error?error.message:String(error)},400)}
})
