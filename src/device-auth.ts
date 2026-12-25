import {requireSupabase} from './supabase'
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
const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms))

export async function authenticateBoundDevice(_accessToken:string,diagnostic?:DiagnosticHook){
 diagnostic?.('设备挑战请求','started')
 let challenge:string,challengeId:string,expiresInMs=90_000
 try{
  const result=await invoke<{challenge:string,challengeId:string,expiresInMs?:number,broadcasted?:boolean}>({action:'challenge'})
  challenge=result.challenge
  challengeId=result.challengeId
  expiresInMs=typeof result.expiresInMs==='number'?result.expiresInMs:expiresInMs
  diagnostic?.('设备挑战请求','ok',{transport:'cloud',broadcasted:result.broadcasted===true})
 }catch(e){diagnostic?.('设备挑战请求','failed',loginDiagnosticError(e));throw e}
 if(typeof challenge!=='string'||challenge.length<40||typeof challengeId!=='string'||!/^[0-9a-f]{64}$/.test(challengeId)){
  diagnostic?.('设备挑战格式检查','failed',{challengeReceived:typeof challenge==='string',validLength:typeof challenge==='string'&&challenge.length>=40,challengeIdReceived:typeof challengeId==='string'})
  throw Error('服务器返回的设备认证挑战无效。')
 }
 diagnostic?.('设备挑战格式检查','ok',{validLength:true,transport:'cloud'})
 diagnostic?.('连接器签名请求','started',{transport:'cloud'})
 const deadline=Date.now()+Math.max(10_000,Math.min(expiresInMs,120_000))
 let pollCount=0
 try{
  while(Date.now()<deadline){
   const result=await invoke<{status:'pending'|'verified'|'failed',sessionToken?:string,expiresAt?:string,error?:string}>({action:'status',challengeId})
   pollCount++
   if(result.status==='verified'&&typeof result.sessionToken==='string'&&typeof result.expiresAt==='string'){
    diagnostic?.('连接器签名请求','ok',{transport:'cloud',pollCount})
    diagnostic?.('服务器设备签名核验','ok',{transport:'cloud'})
    setDeviceSession(result.sessionToken,result.expiresAt)
    diagnostic?.('设备会话响应检查','ok',{expiryReceived:true})
    return result
   }
   if(result.status==='failed')throw Error(result.error||'设备认证失败')
   await sleep(850)
  }
  throw Error('连接器未在有效时间内完成设备签名，请确认连接器正在运行后重试。')
 }catch(e){
  diagnostic?.('连接器签名请求','failed',{...loginDiagnosticError(e),transport:'cloud',pollCount})
  diagnostic?.('服务器设备签名核验','failed',{...loginDiagnosticError(e),transport:'cloud'})
  throw e
 }
}
