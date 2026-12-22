import {computed,ref,shallowRef} from 'vue'
import type {Session,User} from '@supabase/supabase-js'
import {requireSupabase,supabaseConfigured} from '../supabase'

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
}

const user=shallowRef<User|null>(null)
const session=shallowRef<Session|null>(null)
const profile=shallowRef<Profile|null>(null)
const loading=ref(true)
const initialized=ref(false)
const error=ref('')
let unsubscribe: (()=>void)|undefined

const isActive=computed(()=>profile.value?.status==='active')
const isAdmin=computed(()=>isActive.value&&profile.value?.role==='admin')

async function loadProfile(nextUser=user.value){
 if(!nextUser){profile.value=null;return null}
 const client=requireSupabase()
 const {data,error:profileError}=await client.from('profiles').select('*').eq('id',nextUser.id).single()
 if(profileError)throw profileError
 profile.value=data as Profile
 return profile.value
}

async function applySession(nextSession:Session|null){
 session.value=nextSession
 user.value=nextSession?.user||null
 if(nextSession?.user){
  await loadProfile(nextSession.user)
  if(profile.value?.status==='active'){
   void writeOperationLog('login',{method:'password'})
   await requireSupabase().from('profiles').update({last_login_at:new Date().toISOString()}).eq('id',nextSession.user.id)
  }
 }else profile.value=null
}

async function initialize(){
 if(initialized.value)return
 initialized.value=true
 loading.value=true
 error.value=''
 if(!supabaseConfigured){loading.value=false;return}
 const client=requireSupabase()
 const {data,error:sessionError}=await client.auth.getSession()
 if(sessionError)error.value=sessionError.message
 try{await applySession(data.session)}catch(e:any){error.value=e.message||String(e)}
 const subscription=client.auth.onAuthStateChange((event: any,nextSession:Session|null)=>{
  session.value=nextSession
  user.value=nextSession?.user||null
  if(!nextSession){profile.value=null;return}
  void loadProfile(nextSession.user).catch(e=>{error.value=e.message||String(e)})
  if(event==='SIGNED_OUT')profile.value=null
 })
 unsubscribe=()=>subscription.data.subscription.unsubscribe()
 loading.value=false
}

async function signIn(email:string,password:string){
 const client=requireSupabase()
 error.value=''
 const {data,error:signInError}=await client.auth.signInWithPassword({email:email.trim(),password})
 if(signInError)throw signInError
 await applySession(data.session)
 return profile.value
}

async function signUp(input:{email:string,password:string,displayName:string,department?:string}){
 const client=requireSupabase()
 error.value=''
 const {data,error:signUpError}=await client.auth.signUp({
  email:input.email.trim(),password:input.password,
  options:{data:{display_name:input.displayName.trim(),department:input.department?.trim()||null},emailRedirectTo:window.location.origin}
 })
 if(signUpError)throw signUpError
 if(data.session)await applySession(data.session)
 return data
}

async function verifySignupOtp(email:string,token:string){
 const client=requireSupabase()
 const {data,error:verifyError}=await client.auth.verifyOtp({email:email.trim(),token:token.trim(),type:'signup'})
 if(verifyError)throw verifyError
 await applySession(data.session)
 return profile.value
}

async function resendSignup(email:string){
 const client=requireSupabase()
 const {error:resendError}=await client.auth.resend({type:'signup',email:email.trim(),options:{emailRedirectTo:window.location.origin}})
 if(resendError)throw resendError
}

async function resetPassword(email:string){
 const client=requireSupabase()
 const {error:resetError}=await client.auth.resetPasswordForEmail(email.trim(),{redirectTo:window.location.origin+'?reset=1'})
 if(resetError)throw resetError
}

async function updatePassword(password:string){
 const client=requireSupabase()
 const {error:updateError}=await client.auth.updateUser({password})
 if(updateError)throw updateError
}

async function signOut(){
 if(!supabaseConfigured)return
 await requireSupabase().auth.signOut()
 session.value=null;user.value=null;profile.value=null
}

async function invokeAdmin<T>(functionName:string,body:Record<string,unknown>={}):Promise<T>{
 const client=requireSupabase()
 const {data,error:invokeError}=await client.functions.invoke(functionName,{body})
 if(invokeError)throw invokeError
 if(data?.error)throw Error(data.error)
 return data as T
}

export interface AdminUser extends Profile{email_confirmed_at:string|null}
export async function adminListUsers(){return invokeAdmin<{users:AdminUser[]}>('admin-users').then(x=>x.users)}
export async function adminCreateUser(input:{email:string,password:string,displayName:string,department?:string,role?:ProfileRole,active?:boolean}){return invokeAdmin<{user:AdminUser}>('admin-create-user',input).then(x=>x.user)}
export async function adminUserAction(userId:string,action:'approve'|'disable'|'reject'|'restore'|'set-role'|'delete',role?:ProfileRole){
 return invokeAdmin<{user:AdminUser}>('admin-user-action',{userId,action,role}).then(x=>x.user)
}

export async function writeOperationLog(action:string,metadata:Record<string,unknown>={},libraryName?:string,taskId?:string){
 if(!supabaseConfigured||!user.value)return
 try{
  await requireSupabase().from('operation_logs').insert({action,library_name:libraryName||null,task_id:taskId||null,metadata})
 }catch{}
}

export function useAuth(){
 return {user,session,profile,loading,initialized,error,isActive,isAdmin,initialize,signIn,signUp,verifySignupOtp,resendSignup,resetPassword,updatePassword,signOut,adminListUsers,adminCreateUser,adminUserAction,writeOperationLog}
}

export function disposeAuth(){unsubscribe?.();unsubscribe=undefined}

export function authErrorMessage(e:unknown){
 const message=e instanceof Error?e.message:String(e)
 if(/Invalid login credentials/i.test(message))return '邮箱或密码不正确。'
 if(/Email not confirmed/i.test(message))return '邮箱还没有完成验证，请先输入验证码。'
 if(/User already registered/i.test(message))return '这个邮箱已经注册，请直接登录或重置密码。'
 if(/rate limit/i.test(message))return '验证码发送过于频繁，请稍后再试。'
 return message
}
