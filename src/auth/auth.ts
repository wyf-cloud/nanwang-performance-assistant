import {computed,ref,shallowRef} from 'vue'
import type {Session,User} from '@supabase/supabase-js'
import {requireSupabase,supabaseConfigured} from '../supabase'
import {authenticateBoundDevice} from '../device-auth'
import {clearDeviceSession,getDeviceSessionExpiresAt} from '../device-binding'
import {beginLoginDiagnostic,finishLoginDiagnostic,isLoginDiagnosticActive,loginDiagnosticError,recordLoginDiagnostic} from '../login-diagnostics'

export type ProfileStatus='pending'|'active'|'disabled'|'rejected'|'deleted'
export type ProfileRole='user'|'reviewer'|'admin'
export interface Profile{
 id:string
 email:string
 display_name:string
 department:string|null
 phone:string|null
 status:ProfileStatus
 role:ProfileRole
 approved_by:string|null
 approved_at:string|null
 created_at:string
 updated_at:string
 last_login_at:string|null
 access_starts_at:string|null
 access_expires_at:string|null
 device_cpu_serial:string|null
 device_mac_addresses:string[]|null
 device_public_key?:string|null
}

const user=shallowRef<User|null>(null)
const session=shallowRef<Session|null>(null)
const profile=shallowRef<Profile|null>(null)
const loading=ref(true)
const initialized=ref(false)
const error=ref('')
let unsubscribe: (()=>void)|undefined
let profileGeneration=0
let profileRequest:{userId:string,generation:number,promise:Promise<Profile|null>}|undefined
let refreshTimer:ReturnType<typeof setInterval>|undefined
let initializeRequest:Promise<void>|undefined
let lifecycle=0
let sessionRevision=0
let intentRevision=0
let signedOutLocally=false
let removeVisibilityListener:(()=>void)|undefined

export function profileAccessAllowed(value:Pick<Profile,'status'|'access_starts_at'|'access_expires_at'>|null|undefined,now=Date.now()){return value?.status==='active'&&(!value.access_starts_at||new Date(value.access_starts_at).getTime()<=now)&&(!value.access_expires_at||new Date(value.access_expires_at).getTime()>now)}
const accessClock=ref(Date.now())
const isActive=computed(()=>profileAccessAllowed(profile.value,accessClock.value))
const isAdmin=computed(()=>isActive.value&&profile.value?.role==='admin')

let deviceAuthController:AbortController|undefined
async function loadProfile(nextUser=user.value,preserveOnError=false,diagnostic=false){
 diagnostic=diagnostic||isLoginDiagnosticActive()
 if(!nextUser){profile.value=null;return null}
 const generation=profileGeneration
 if(profileRequest?.userId===nextUser.id&&profileRequest.generation===generation)return profileRequest.promise
 const client=requireSupabase()
 const promise=(async()=>{
  const profileStarted=Date.now()
  if(diagnostic)recordLoginDiagnostic('账号资料查询','started')
  const {data,error:profileError}=await client.from('profiles').select('*').eq('id',nextUser.id).single()
  if(diagnostic)recordLoginDiagnostic('账号资料查询',profileError?'failed':'ok',profileError?loginDiagnosticError(profileError):{},profileStarted)
  if(generation!==profileGeneration||user.value?.id!==nextUser.id)return null
  if(profileError){
   if(!preserveOnError)profile.value=null
   throw profileError
  }
  const candidate=data as Profile
  if(diagnostic)recordLoginDiagnostic('账号状态检查','ok',{role:candidate.role,status:candidate.status,hasDevicePublicKey:!!candidate.device_public_key,hasStartLimit:!!candidate.access_starts_at,hasExpiryLimit:!!candidate.access_expires_at})
  if(candidate.role!=='admin'){
   try{
    if(!candidate.device_public_key)throw Error('该账号尚未绑定电脑密钥，请联系管理员完成设备绑定。')
    if(getDeviceSessionExpiresAt()<=Date.now()+30*60*1000){
     const accessToken=session.value?.access_token
     if(!accessToken)throw Error('登录状态已失效，请重新登录。')
     const deviceStarted=Date.now()
     if(diagnostic)recordLoginDiagnostic('设备密钥认证','started')
     deviceAuthController?.abort()
     const controller=new AbortController();deviceAuthController=controller
     try{await authenticateBoundDevice(accessToken,(phase,result,details)=>{if(diagnostic)recordLoginDiagnostic(phase,result,details)},controller.signal)
      if(diagnostic)recordLoginDiagnostic('设备密钥认证','ok',{},deviceStarted)
     }catch(deviceError){if(diagnostic)recordLoginDiagnostic('设备密钥认证','failed',loginDiagnosticError(deviceError),deviceStarted);throw deviceError}
    }
    if(generation!==profileGeneration||user.value?.id!==nextUser.id)return null
   }catch(deviceError){
    if(generation!==profileGeneration||user.value?.id!==nextUser.id)return null
    clearDeviceSession()
    try{await signOut()}catch{/* Local state has already been cleared. */}
    throw deviceError
   }
  }else{
   clearDeviceSession()
  }
  if(generation!==profileGeneration||user.value?.id!==nextUser.id)return null
  profile.value=candidate
  return profile.value
 })()
 profileRequest={userId:nextUser.id,generation,promise}
 try{return await promise}finally{if(profileRequest?.promise===promise)profileRequest=undefined}
}

async function applySession(nextSession:Session|null,diagnostic=false){
 const nextUser=nextSession?.user||null
 const sameUser=user.value?.id===nextUser?.id
 session.value=nextSession
 user.value=nextUser
 if(!nextUser){profileGeneration++;profileRequest=undefined;profile.value=null;clearDeviceSession();return null}
 if(!sameUser){deviceAuthController?.abort();profileGeneration++;profileRequest=undefined;profile.value=null;clearDeviceSession()}
 if(sameUser&&profile.value)return profile.value
 return loadProfile(nextUser,false,diagnostic)
}

function initialize():Promise<void>{
 if(initializeRequest)return initializeRequest
 if(initialized.value)return Promise.resolve()
 initialized.value=true
 loading.value=true
 error.value=''
 const generation=lifecycle
 initializeRequest=(async()=>{
  try{
   if(!supabaseConfigured)return
   accessClock.value=Date.now()
   const client=requireSupabase()
   const subscription=client.auth.onAuthStateChange((_event:string,nextSession:Session|null)=>{
    const revision=++sessionRevision
    if(signedOutLocally&&nextSession)return
    queueMicrotask(()=>{
     if(generation!==lifecycle||revision!==sessionRevision)return
     void applySession(nextSession).catch(e=>{if(generation===lifecycle)error.value=userErrorMessage(e)})
    })
   })
   unsubscribe=()=>subscription.data.subscription.unsubscribe()
   const revision=sessionRevision
   const {data,error:sessionError}=await client.auth.getSession()
   if(generation!==lifecycle)return
   if(sessionError)error.value=userErrorMessage(sessionError)
   if(revision===sessionRevision)await applySession(data.session)
   if(generation!==lifecycle)return
   let ticks=0
   refreshTimer=setInterval(()=>{
    accessClock.value=Date.now()
    ticks++
    const current=user.value
    if(ticks%4===0&&document.visibilityState==='visible'&&current)void loadProfile(current,true).catch(e=>{if(generation===lifecycle)error.value=userErrorMessage(e)})
   },15_000)
   const recheck=()=>{
    const current=user.value
    if(document.visibilityState==='visible'&&current)void loadProfile(current,true).catch(e=>{if(generation===lifecycle)error.value=userErrorMessage(e)})
   }
   if(typeof document.addEventListener==='function'){
    document.addEventListener('visibilitychange',recheck)
    removeVisibilityListener=()=>document.removeEventListener('visibilitychange',recheck)
   }
  }catch(e:any){if(generation===lifecycle)error.value=userErrorMessage(e)}
  finally{if(generation===lifecycle)loading.value=false}
 })()
 return initializeRequest
}

async function signIn(email:string,password:string){
 const diagnostic=beginLoginDiagnostic()
 const signInStarted=Date.now()
 recordLoginDiagnostic('登录环境检查','ok',{online:typeof navigator==='undefined'?null:navigator.onLine,browser:typeof navigator==='undefined'?'unknown':navigator.userAgent.slice(0,180)})
 recordLoginDiagnostic('密码登录','started')
 try{
  const client=requireSupabase()
  const intent=++intentRevision,generation=lifecycle
  signedOutLocally=false
  error.value=''
  // A password login always performs a fresh cloud device challenge. This prevents
  // a locally cached session from surviving an administrator rebind.
  deviceAuthController?.abort()
  clearDeviceSession()
  profileGeneration++;profileRequest=undefined;profile.value=null
  const {data,error:signInError}=await client.auth.signInWithPassword({email:email.trim(),password})
  if(signInError){recordLoginDiagnostic('密码登录','failed',loginDiagnosticError(signInError),signInStarted);throw signInError}
  recordLoginDiagnostic('密码登录','ok',{sessionReceived:!!data.session,userReceived:!!data.user},signInStarted)
  if(intent!==intentRevision||generation!==lifecycle)throw Error('登录状态已变化，请重新登录。')
  const applyStarted=Date.now()
  recordLoginDiagnostic('账号资料与设备检查','started')
  const nextProfile=await applySession(data.session,true)
  recordLoginDiagnostic('账号资料与设备检查','ok',{profileReceived:!!nextProfile,active:nextProfile?.status==='active',role:nextProfile?.role??null},applyStarted)
  if(user.value?.id!==data.user.id)throw Error('登录状态已变化，请重新登录。')
  if(nextProfile?.status==='active'){
   void client.rpc('touch_last_login').then(({error:touchError})=>{if(touchError)console.warn('touch_last_login failed',touchError)})
   void writeOperationLog('login',{method:'password'})
  }
  recordLoginDiagnostic('登录流程','ok',{active:nextProfile?.status==='active',role:nextProfile?.role??null})
  finishLoginDiagnostic()
  return nextProfile
 }catch(loginError){
  if(diagnostic.events.at(-1)?.result!=='failed')recordLoginDiagnostic('登录流程','failed',loginDiagnosticError(loginError))
  finishLoginDiagnostic()
  throw loginError
 }
}

async function resetPassword(email:string){
 const client=requireSupabase()
 const redirect=new URL(window.location.href)
 redirect.searchParams.set('reset','1')
 redirect.hash=''
 const {error:resetError}=await client.auth.resetPasswordForEmail(email.trim(),{redirectTo:redirect.toString()})
 if(resetError)throw resetError
}

async function updatePassword(password:string){
 const client=requireSupabase()
 const {error:updateError}=await client.auth.updateUser({password})
 if(updateError)throw updateError
}

async function signOut(){
 deviceAuthController?.abort();deviceAuthController=undefined
 signedOutLocally=true
 intentRevision++
 sessionRevision++
 profileGeneration++
 profileRequest=undefined
 session.value=null;user.value=null;profile.value=null;clearDeviceSession()
 if(!supabaseConfigured)return
 const {error:signOutError}=await requireSupabase().auth.signOut({scope:'local'})
 if(signOutError){error.value='当前工作台已退出。登录会话清理失败，请刷新后核对。';throw Error(userErrorMessage(signOutError))}
}

async function functionErrorDetail(error:unknown):Promise<unknown>{
 const context=(error as {context?:unknown})?.context
 if(context instanceof Response){
  try{const payload=await context.clone().json();if(payload&&typeof payload==='object'&&'error' in payload)return (payload as {error:unknown}).error;if(payload&&typeof payload==='object'&&'message' in payload)return (payload as {message:unknown}).message}catch{}
 }
 return error
}

async function invokeAdmin<T>(functionName:string,body:Record<string,unknown>={}):Promise<T>{
 const client=requireSupabase()
 const {data,error:invokeError}=await client.functions.invoke(functionName,{body})
 if(invokeError)throw await functionErrorDetail(invokeError)
 if(data?.error)throw Error(data.error)
 return data as T
}

export interface AdminUser extends Profile{email_confirmed_at:string|null}
export interface DevicePublicKeyInput{publicKey:string|null}
export async function adminListUsers(){return invokeAdmin<{users:AdminUser[]}>('admin-users').then(x=>x.users)}
export async function adminCreateUser(input:{email:string,password:string,displayName:string,department?:string,role?:ProfileRole,active?:boolean,accessStartsAt?:string|null,accessExpiresAt?:string|null}){return invokeAdmin<{user:AdminUser}>('admin-create-user',input).then(x=>x.user)}
export async function adminResetPassword(userId:string,password:string){return invokeAdmin<{warning?:string}>('admin-user-action',{userId,action:'reset-password',password})}
export async function adminSetDevicePublicKey(userId:string,publicKey:string|null){return invokeAdmin<{user:AdminUser}>('admin-user-action',{userId,action:'set-device-public-key',publicKey}).then(x=>x.user)}
export async function adminUserAction(userId:string,action:'approve'|'disable'|'reject'|'restore'|'set-role'|'set-validity'|'delete',role?:ProfileRole,validity?:{accessStartsAt:string|null,accessExpiresAt:string|null}){
 return invokeAdmin<{user:AdminUser}>('admin-user-action',{userId,action,role,...validity}).then(x=>x.user)
}

export async function writeOperationLog(action:string,metadata:Record<string,unknown>={},libraryName?:string,taskId?:string){
 if(!supabaseConfigured||!user.value||profile.value?.status!=='active')return
 const {error:logError}=await requireSupabase().from('operation_logs').insert({action,library_name:libraryName||null,task_id:taskId||null,metadata})
 if(logError)console.warn('operation log failed',logError)
}

export async function writeTaskSummary(input:{libraryName:string,taskType:string,status:'completed'|'paused'|'attention',totalCount:number,successCount:number,failedCount:number,startedAt:string,finishedAt:string,errorSummary?:string}){
 if(!supabaseConfigured||!user.value||profile.value?.status!=='active')return
 const {error:summaryError}=await requireSupabase().from('task_summaries').insert({user_id:user.value.id,library_name:input.libraryName,task_type:input.taskType,status:input.status,total_count:input.totalCount,success_count:input.successCount,failed_count:input.failedCount,started_at:input.startedAt,finished_at:input.finishedAt,error_summary:input.errorSummary||null})
 if(summaryError)console.warn('task summary write failed',summaryError)
}

export function useAuth(){
 return {user,session,profile,loading,initialized,error,isActive,isAdmin,accessClock,initialize,signIn,resetPassword,updatePassword,signOut,adminListUsers,adminCreateUser,adminUserAction,adminResetPassword,writeOperationLog,writeTaskSummary}
}

export function disposeAuth(){
 lifecycle++;sessionRevision++;intentRevision++;initializeRequest=undefined;signedOutLocally=false
 unsubscribe?.();unsubscribe=undefined
 removeVisibilityListener?.();removeVisibilityListener=undefined
 if(refreshTimer)clearInterval(refreshTimer)
 refreshTimer=undefined
 profileRequest=undefined
 profileGeneration++
 initialized.value=false
 loading.value=true
 session.value=null;user.value=null;profile.value=null;clearDeviceSession()
}

export function userErrorMessage(e:unknown){
 const message=typeof e==='string'?e:e instanceof Error?e.message:String((e as {message?:unknown})?.message||'')
 if(!message)return '操作失败，请稍后重试。'
 if(/Invalid login credentials/i.test(message))return '邮箱或密码不正确。'
 if(/Email not confirmed/i.test(message))return '邮箱还没有完成验证，请先完成邮箱验证。'
 if(/User already registered|already been registered|email.*already.*exist/i.test(message))return '这个邮箱已经注册，请直接登录或重置密码。'
 if(/Password should be at least|password.*(minimum|at least).*characters/i.test(message))return '密码长度不符合要求，请使用至少 8 位密码。'
 if(/rate limit|too many requests/i.test(message))return '操作过于频繁，请稍后再试。'
 if(/Admin permission required|permission denied|not authorized|unauthorized|forbidden|missing authorization token|invalid session/i.test(message))return '当前账号没有管理员权限或登录状态已失效，请重新登录。'
 if(/Edge Function returned a non-2xx status code/i.test(message))return '服务器处理失败，请稍后重试。如问题持续，请联系管理员检查云端函数日志。'
 if(/Failed to fetch|NetworkError|network request failed|fetch failed/i.test(message))return '网络连接失败，请检查网络后重试。'
 if(/JWT expired|token.*expired/i.test(message))return '登录状态已过期，请重新登录。'
 if(/Invalid JWT|invalid token/i.test(message))return '登录凭证无效，请重新登录。'
 if(/not found|user.*does not exist/i.test(message))return '未找到对应账号或数据，请刷新后重试。'
 if(/duplicate key|unique constraint|23505/i.test(message))return '该信息已存在，请检查后重试。'
 if(/[㐀-鿿]/.test(message))return message
 return '操作失败，请稍后重试。'
}

export const authErrorMessage=userErrorMessage
