import {shallowRef} from 'vue'
import {requireSupabase} from './supabase'
import {setDeviceSession} from './device-binding'
import {loginDiagnosticError} from './login-diagnostics'
type DiagnosticHook=(phase:string,result:'started'|'ok'|'failed',details?:Record<string,unknown>)=>void

async function invoke<T>(body:Record<string,unknown>,accessToken:string):Promise<T>{
 const {data,error}=await requireSupabase().functions.invoke('device-auth',{body,headers:{Authorization:`Bearer ${accessToken}`}})
 if(error){
  const context=(error as {context?:unknown}).context
  if(context instanceof Response){try{const payload=await context.clone().json();if(typeof payload?.error==='string')throw Object.assign(new Error(payload.error),{status:context.status,code:typeof payload.code==='string'?payload.code:undefined})}catch(cause){if(cause instanceof Error&&cause.message!==error.message)throw cause}}
  throw error
 }
 if(data?.error)throw Error(data.error)
 return data as T
}
const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms))

export const deviceLoginRequest=shallowRef<{url:string,confirmationCode:string,expiresAt:number,cancel:()=>void}|null>(null)

export async function authenticateBoundDevice(accessToken:string,diagnostic?:DiagnosticHook,signal?:AbortSignal){
 diagnostic?.('设备挑战请求','started')
 let challenge:string,challengeId:string,expiresInMs=90_000
 try{
  const result=await invoke<{challenge:string,challengeId:string,expiresInMs?:number,protocolVersion?:number,transport?:string}>({action:'challenge'},accessToken)
  challenge=result.challenge
  challengeId=result.challengeId
  if(result.protocolVersion!==2||result.transport!=='local-protocol')throw Error('设备认证服务版本不匹配，请刷新官网并安装最新版连接器。')
  expiresInMs=typeof result.expiresInMs==='number'?result.expiresInMs:expiresInMs
  diagnostic?.('设备挑战请求','ok',{transport:'local-protocol',protocolVersion:2})
 }catch(e){diagnostic?.('设备挑战请求','failed',loginDiagnosticError(e));throw e}
 if(typeof challenge!=='string'||!/^NW-LOCAL-LOGIN-V2\.[A-Za-z0-9_-]{43}$/.test(challenge)||typeof challengeId!=='string'||!/^[0-9a-f]{64}$/.test(challengeId))throw Error('服务器返回的设备认证挑战无效。')
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(challenge))
 const expectedId=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('')
 if(challengeId!==expectedId)throw Error('服务器返回的设备认证挑战不一致。')
 diagnostic?.('设备挑战格式检查','ok',{transport:'local-protocol'})
 const deadline=Date.now()+Math.max(1000,Math.min(expiresInMs,90_000))
 let cancelled=signal?.aborted===true,pollCount=0,retryDelay=250
 const cancel=()=>{cancelled=true}
 signal?.addEventListener('abort',cancel,{once:true})
 const prompt={url:`nanwang-connector://device-login?v=2&challenge=${encodeURIComponent(challenge)}&challengeId=${challengeId}`,confirmationCode:challengeId.slice(0,6).toUpperCase(),expiresAt:deadline,cancel}
 deviceLoginRequest.value?.cancel()
 deviceLoginRequest.value=prompt
 diagnostic?.('等待本机连接器确认','started',{transport:'local-protocol'})
 try{
  while(Date.now()<deadline){
   if(cancelled)throw Error('已取消本机设备验证。')
   const result=await invoke<{status:'pending'|'verified'|'failed',sessionToken?:string,expiresAt?:string,error?:string,retryAfterMs?:number}>({action:'status',challengeId},accessToken)
   pollCount++
   if(cancelled)throw Error('已取消本机设备验证。')
   if(result.status==='verified'){
    if(typeof result.sessionToken!=='string'||result.sessionToken.length<32||typeof result.expiresAt!=='string'||!Number.isFinite(Date.parse(result.expiresAt))||Date.parse(result.expiresAt)<=Date.now())throw Error('服务器返回的设备会话无效。')
    setDeviceSession(result.sessionToken,result.expiresAt)
    diagnostic?.('本机签名与云端验证','ok',{transport:'local-protocol',pollCount})
    return result
   }
   if(result.status==='failed')throw Error(result.error||'设备认证失败')
   const serverDelay=typeof result.retryAfterMs==='number'&&Number.isFinite(result.retryAfterMs)?result.retryAfterMs:retryDelay
   await sleep(Math.max(100,Math.min(2_000,serverDelay)))
   retryDelay=Math.min(2_000,Math.round(retryDelay*1.5))
  }
  throw Error('本机设备验证超时，请点击“打开本机连接器”，核对确认码并在连接器中确认。请安装 1.14.1 或更高版本。')
 }catch(e){
  diagnostic?.('本机签名与云端验证','failed',{...loginDiagnosticError(e),transport:'local-protocol',pollCount})
  throw e
 }finally{signal?.removeEventListener('abort',cancel);if(deviceLoginRequest.value===prompt)deviceLoginRequest.value=null}
}
