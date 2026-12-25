import {requireSupabase} from './supabase'
import {signDeviceChallenge} from './browser-client'
import {setDeviceSession} from './device-binding'

async function invoke<T>(body:Record<string,unknown>):Promise<T>{
 const {data,error}=await requireSupabase().functions.invoke('device-auth',{body})
 if(error){
  const context=(error as {context?:unknown}).context
  if(context instanceof Response){try{const payload=await context.clone().json();if(typeof payload?.error==='string')throw Error(payload.error)}catch(cause){if(cause instanceof Error&&cause.message!==error.message)throw cause}}
  throw error
 }
 if(data?.error)throw Error(data.error)
 return data as T
}
export async function authenticateBoundDevice(accessToken:string){
 const {challenge}=await invoke<{challenge:string}>({action:'challenge'})
 if(typeof challenge!=='string'||challenge.length<40)throw Error('服务器返回的设备认证挑战无效。')
 const signature=await signDeviceChallenge(challenge,accessToken)
 const result=await invoke<{sessionToken:string,expiresAt:string}>({action:'verify',challenge,signature})
 if(typeof result.sessionToken!=='string'||typeof result.expiresAt!=='string')throw Error('服务器未返回有效的设备会话。')
 setDeviceSession(result.sessionToken,result.expiresAt)
 return result
}
