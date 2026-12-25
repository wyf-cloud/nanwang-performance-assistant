import {requireSupabase} from './supabase'
import {signDeviceChallenge} from './browser-client'
import {setDeviceSession} from './device-binding'
import {loginDiagnosticError} from './login-diagnostics'
type DiagnosticHook=(phase:string,result:'started'|'ok'|'failed',details?:Record<string,unknown>)=>void

async function invoke<T>(body:Record<string,unknown>):Promise<T>{
 const {data,error}=await requireSupabase().functions.invoke('device-auth',{body})
 if(error){
  const context=(error as {context?:unknown}).context
  if(context instanceof Response){try{const payload=await context.clone().json();if(typeof payload?.error==='string')throw Object.assign(new Error(payload.error),{status:context.status,code:typeof payload.code==='string'?payload.code:undefined})}catch(cause){if(cause instanceof Error&&cause.message!==error.message)throw cause}}
  throw error
 }
 if(data?.error)throw Error(data.error)
 return data as T
}
export async function authenticateBoundDevice(accessToken:string,diagnostic?:DiagnosticHook){
 diagnostic?.('设备挑战请求','started')
 let challenge:string
 try{({challenge}=await invoke<{challenge:string}>({action:'challenge'}));diagnostic?.('设备挑战请求','ok')}
 catch(e){diagnostic?.('设备挑战请求','failed',loginDiagnosticError(e));throw e}
 if(typeof challenge!=='string'||challenge.length<40){diagnostic?.('设备挑战格式检查','failed',{challengeReceived:typeof challenge==='string',validLength:typeof challenge==='string'&&challenge.length>=40});throw Error('服务器返回的设备认证挑战无效。')}
 diagnostic?.('设备挑战格式检查','ok',{validLength:true})
 diagnostic?.('连接器签名请求','started')
 let signature:string
 try{signature=await signDeviceChallenge(challenge,accessToken);diagnostic?.('连接器签名请求','ok')}catch(e){diagnostic?.('连接器签名请求','failed',loginDiagnosticError(e));throw e}
 diagnostic?.('服务器设备签名核验','started')
 let result:{sessionToken:string,expiresAt:string}
 try{result=await invoke<{sessionToken:string,expiresAt:string}>({action:'verify',challenge,signature});diagnostic?.('服务器设备签名核验','ok')}catch(e){diagnostic?.('服务器设备签名核验','failed',loginDiagnosticError(e));throw e}
 if(typeof result.sessionToken!=='string'||typeof result.expiresAt!=='string'){diagnostic?.('设备会话响应检查','failed',{tokenReceived:typeof result.sessionToken==='string',expiryReceived:typeof result.expiresAt==='string'});throw Error('服务器未返回有效的设备会话。')}
 diagnostic?.('设备会话响应检查','ok',{expiryReceived:true})
 setDeviceSession(result.sessionToken,result.expiresAt)
 return result
}
