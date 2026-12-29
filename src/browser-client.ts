import {recognitionTiming} from './recognition-timing'
import {guidedMessage} from './error-guide'
import {requireSupabase} from './supabase'
import type {DeviceIdentity} from './device-binding'
import {normalizeCpuSerial,normalizeMacAddresses} from './device-binding'

const bridgeUrl='http://127.0.0.1:5174'

export interface BrowserPage {
 id:string
 url:string
 title:string
 current:boolean
 openerId?:string
}
export interface BrowserStatus {
 opened:boolean
 currentPageId:string
 pages:BrowserPage[]
 profileDir?:string
 diagnosticVersion?:number
 helperVersion?:string
 helperReload?:boolean
 product?:string
 connectorVersion?:string|null
 managed?:boolean
}

export type BrowserErrorKind='network'|'timeout'|'cancelled'|'session'|'account-disabled'|'account-expired'|'account-not-started'|'forbidden'|'incompatible'|'invalid-response'|'service'|'operation'
type LoopbackRequestInit=RequestInit&{targetAddressSpace?:'loopback'}

export class BrowserRequestError extends Error {
 constructor(public readonly kind:BrowserErrorKind,message:string,public readonly status?:number){super(message);this.name='BrowserRequestError'}
}

// Keep transport failures separate from account and browser operation errors.
export function parseBrowserError(error:unknown,status?:number):BrowserRequestError {
 if(error instanceof BrowserRequestError)return error
 const object=error&&typeof error==='object'?error as Record<string,unknown>:{}
 const nested=object.error&&typeof object.error==='object'?object.error as Record<string,unknown>:{}
 const message=typeof error==='string'?error:typeof object.error==='string'?object.error:typeof nested.message==='string'?nested.message:typeof object.message==='string'?object.message:''
 const code=String(object.code||nested.code||'').toLowerCase()
 const text=code+' '+message
 if(status===401||/jwt.*expired|invalid.*(jwt|token)|session.*(expired|invalid)|session_expired|登录.*(失效|过期)|请先登录/i.test(text))return new BrowserRequestError('session','平台登录已失效，请重新登录后刷新页面列表。',status)
 // A 503 can mean the connector could not reach Supabase. Do not label it as a rejected account.
 if(status===503)return new BrowserRequestError('service',/[㐀-鿿]/.test(message)?message:'本机连接器暂时无法处理请求，请稍后刷新页面列表。',status)
 if(/account[_ -]?expired|access[_ -]?expired|账号.*(到期|过期|期限已到)|账户.*(到期|过期|期限已到)|有效期.*(已过|结束)/i.test(text))return new BrowserRequestError('account-expired','账号使用期限已到，请联系管理员延长有效期。',status)
 if(/access[_ -]?not[_ -]?started|account[_ -]?not[_ -]?started|尚未.*(开始|生效)|未到.*(开始|使用)|未.*开始.*时间/i.test(text))return new BrowserRequestError('account-not-started','账号尚未到开始使用时间，请核对使用期限或联系管理员。',status)
 if(/account[_ -]?(disabled|inactive)|账号.*(禁用|停用|未启用)|账户.*(禁用|停用|未启用)/i.test(text))return new BrowserRequestError('account-disabled','账号当前未启用或已停用，请联系管理员。',status)
 if(status===403&&/设备绑定校验失败/.test(message))return new BrowserRequestError('forbidden',message,status)
 if(status===403&&/设备密钥/.test(message))return new BrowserRequestError('forbidden',message,status)
 if(status===403)return new BrowserRequestError('forbidden','本机连接器拒绝了访问，请检查账号权限及当前平台网址是否在允许范围内。',status)
 if(status===404||status===405||status===426||/incompatible|upgrade_required|版本.*(不匹配|过旧)|仍是旧版/i.test(text))return new BrowserRequestError('incompatible','本机连接器接口或版本不匹配，请检查连接器版本并更新后重试。',status)
 if(object.name==='TimeoutError'||code==='timeout')return new BrowserRequestError('timeout','本机连接器响应超时，请检查运行状态后刷新页面列表。',status)
 if(object.name==='AbortError')return new BrowserRequestError('cancelled','已取消连接器请求。',status)
 // Older connectors wrap page errors in HTTP 500. Preserve the current binding.
 if(status===500&&/单元格未进入编辑状态/.test(message))return new BrowserRequestError('operation',message,status)
 if(error instanceof TypeError||/failed to fetch|networkerror|network request failed|fetch failed|econnrefused/i.test(text))return new BrowserRequestError('network','未能连接本机连接器。请检查连接器是否运行，以及浏览器是否允许此网站访问本地网络，然后刷新页面列表。',status)
 if(status&&status>=500)return new BrowserRequestError('service',/[㐀-鿿]/.test(message)?message:'本机连接器处理失败，请稍后重试。',status)
 if(code==='invalid_response')return new BrowserRequestError('invalid-response','本机连接器返回的数据格式不正确，请检查本机服务及版本后重试。',status)
 return new BrowserRequestError('operation',/[㐀-鿿]/.test(message)?message:'连接器操作失败，请刷新页面列表后重试。',status)
}

export function browserConnectionInfo(status:BrowserStatus|null,failure?:BrowserRequestError,checking=false){
 const labels:Record<BrowserErrorKind,string>={network:'连接器未连接',timeout:'连接器响应超时',cancelled:'连接已取消',session:'平台登录已失效','account-disabled':'账号已停用','account-expired':'账号已到期','account-not-started':'账号尚未生效',forbidden:'连接器拒绝访问',incompatible:'连接器需要更新','invalid-response':'连接器响应异常',service:'连接器服务异常',operation:'连接器操作失败'}
 const version=status?`连接器版本 ${status.connectorVersion||'未提供'} · 接口版本 ${status.diagnosticVersion??'未提供'} · ${status.managed===true?'托管运行':status.managed===false?'手动运行':'运行方式未提供'}`:''
 return {
  label:checking?'正在检查连接器':failure?labels[failure.kind]:status?needsBridgeUpgrade(status)?'连接器需要更新':'连接器已连接':'连接器尚未检查',
  version,
  hint:failure?guidedMessage(failure,'connection'):(status?'连接器负责连接本机南网浏览器，首次使用请手动登录南网平台。':'草稿录入需要本机连接器。请确认连接器已启动后刷新页面列表，资料工作台和数据预检可继续使用。')
 }
}

async function request<T>(path:string,init?:RequestInit,accessToken?:string,operationTimeoutMs=120_000):Promise<T>{
 let token:string|undefined=accessToken
 try{
  if(!token){
  const {data,error}=await requireSupabase().auth.getSession()
  if(error)throw parseBrowserError(error)
  token=data.session?.access_token
  }
 }catch(e){throw parseBrowserError(e)}
 if(!token)throw parseBrowserError({code:'session_expired'})
 const headers=new Headers(init?.headers)
 headers.set('authorization',`Bearer ${token}`)
 const controller=new AbortController(),signal=init?.signal
 let timedOut=false
 const cancel=()=>controller.abort()
 if(signal?.aborted)cancel()
 else signal?.addEventListener('abort',cancel,{once:true})
 // Status authorization can involve two cloud requests. Browser actions may also upload attachments.
 const timer=setTimeout(()=>{timedOut=true;controller.abort()},path==='/api/browser/status'?25000:path==='/api/device/identity'?30000:operationTimeoutMs)
 try{
  const requestInit:LoopbackRequestInit={...init,headers,cache:'no-store',signal:controller.signal,targetAddressSpace:'loopback'}
  const response=await fetch(bridgeUrl+path,requestInit)
  let result:unknown
  try{result=await response.json()}catch(e){
   if(controller.signal.aborted)throw e
   throw parseBrowserError({code:'invalid_response'},response.ok?undefined:response.status)
  }
  const body=result&&typeof result==='object'?result as Record<string,unknown>:{}
  if(!response.ok||body.error)throw parseBrowserError(result,response.status)
  return result as T
 }catch(e){
  if(controller.signal.aborted)throw parseBrowserError({name:timedOut?'TimeoutError':'AbortError'})
  throw parseBrowserError(e)
 }finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel)}
}

export function hasCurrentBridgeCapabilities(status:BrowserStatus){
 return status.diagnosticVersion===2 && status.helperReload===true && typeof status.helperVersion==='string' && status.helperVersion.length>0
}
export function needsBridgeUpgrade(status:BrowserStatus){return !!status.profileDir&&!hasCurrentBridgeCapabilities(status)}
export const legacyHelper='1136217f35770a56ec8258cf6357f758b9e1beadb37ce48902fa7fdce4aa8d72'
export function isKnownLegacy(s:BrowserStatus){return needsBridgeUpgrade(s)&&s.profileDir!==undefined}
function validateBrowserStatus(status:BrowserStatus){
 if(!status||typeof status!=='object'||typeof status.opened!=='boolean'||typeof status.currentPageId!=='string'||!Array.isArray(status.pages)||status.pages.some(p=>!p||typeof p.id!=='string'||typeof p.url!=='string'||typeof p.title!=='string'||typeof p.current!=='boolean'))throw parseBrowserError({code:'invalid_response'})
 if(status.product!==undefined&&status.product!=='nanwang-connector')throw parseBrowserError({code:'upgrade_required'})
 return status
}


export async function probeConnectorHealth(){
 const controller=new AbortController()
 const timer=setTimeout(()=>controller.abort(),3000)
 try{
  const response=await fetch(bridgeUrl+'/health',{cache:'no-store',signal:controller.signal,targetAddressSpace:'loopback'} as LoopbackRequestInit)
  let result:unknown={}
  try{result=await response.json()}catch{if(!response.ok)throw parseBrowserError({code:'invalid_response'},response.status)}
  if(!response.ok)throw parseBrowserError(result,response.status)
  return result as Record<string,unknown>
 }catch(error){
  if(controller.signal.aborted)throw parseBrowserError({name:'TimeoutError'})
  throw parseBrowserError(error)
 }finally{clearTimeout(timer)}
}

export async function saveLoginDiagnosticToConnector(diagnostic:unknown){
 const controller=new AbortController()
 const timer=setTimeout(()=>controller.abort(),8000)
 try{
  const response=await fetch(bridgeUrl+'/api/login-diagnostic',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(diagnostic),cache:'no-store',signal:controller.signal,targetAddressSpace:'loopback'} as LoopbackRequestInit)
  let result:unknown={}
  try{result=await response.json()}catch{if(!response.ok)throw parseBrowserError({code:'invalid_response'},response.status)}
  const body=result&&typeof result==='object'?result as Record<string,unknown>:{}
  if(!response.ok||body.error)throw parseBrowserError(result,response.status)
  return result as {ok:true,filename:string}
 }catch(error){
  if(controller.signal.aborted)throw parseBrowserError({name:'TimeoutError'})
  throw parseBrowserError(error)
 }finally{clearTimeout(timer)}
}

export async function signDeviceChallenge(challenge:string,accessToken?:string){
 if(typeof challenge!=='string'||challenge.length<40||challenge.length>100)throw parseBrowserError({code:'invalid_response'})
 const result=await request<{signature:string}>('/api/device/sign',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({challenge})},accessToken)
 if(typeof result?.signature!=='string'||!/^[A-Za-z0-9_-]{80,100}$/.test(result.signature))throw parseBrowserError({code:'invalid_response'})
 return result.signature
}
export async function getBrowserStatus(options?:{signal?:AbortSignal}){return validateBrowserStatus(await request<BrowserStatus>('/api/browser/status',{signal:options?.signal}))}
export async function openDedicatedBrowser(){return validateBrowserStatus(await request<BrowserStatus>('/api/browser/open',{method:'POST'}))}

async function fileBase64(file:File){
 const bytes=new Uint8Array(await file.arrayBuffer()),parts:string[]=[],chunkSize=0x6000
 for(let offset=0;offset<bytes.length;offset+=chunkSize){
  const slice=bytes.subarray(offset,Math.min(offset+chunkSize,bytes.length));let binary=''
  for(let i=0;i<slice.length;i++)binary+=String.fromCharCode(slice[i])
  parts.push(btoa(binary))
 }
 return parts.join('')
}
async function serialize(value:any,budget:{bytes:number}):Promise<any>{
 if(typeof File!=='undefined'&&value instanceof File){
  budget.bytes+=value.size
  if(budget.bytes>64*1024*1024)throw Error('本批附件总量超过 64 MB，请分批录入。')
  return {__nwFile:true,name:value.name,type:value.type,lastModified:value.lastModified,base64:await fileBase64(value)}
 }
 if(Array.isArray(value))return Promise.all(value.map(item=>serialize(item,budget)))
 if(value&&typeof value==='object'){
  const entries=await Promise.all(Object.entries(value).map(async([key,item])=>[key,await serialize(item,budget)] as const))
  return Object.fromEntries(entries)
 }
 return value
}

export async function sendPlatformMessage(pageId:string,op:string,data:any={},info?:{id?:string,code?:string}){
 // Reject oversized attachments locally before querying or dispatching to the bridge.
 const serializedData=await serialize(data,{bytes:0})
 if(op!=='info'){
  const status=await getBrowserStatus()
  if(needsBridgeUpgrade(status))throw Error('南网浏览器服务仍是旧版。请先核对未保存的内容，在草稿录入页点击“更新浏览器服务”。')
 }
 const payload={pageId,op,data:serializedData,id:info?.id,code:info?.code}
 // Invoice attachments run sequentially (two 10s readiness gates + 90s upload
 // per group). Leave the page its own retry budget; never replay an invoice.
 // Each additional blank-window attempt may wait for close, Edit, grid, row and editor.
 const invoiceTimeout=op==='recognizeInvoice'?120_000+recognitionTiming(data?.timing).intervalSeconds*1000
  :['invoice','beginRecognition','verifyRecognized','completeInvoiceProof','verifyInvoice'].includes(op)?150_000+3*85_000+110_000*Math.min(3,Object.keys(data?.files||{}).length):undefined
 return request<{data:any}>('/api/platform/message',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)},undefined,invoiceTimeout)
}

// Only the dedicated browser is closed, after the user confirms the tab count.
export async function updateBridge(confirmed:BrowserStatus){
 const fallback='请先保存专用浏览器中的内容，再通过原有本机启动方式更新服务；如未安装连接器，请联系管理员。'
 const endpoint='/api/local/upgrade-idle-bridge'
 const check=await fetch(endpoint,{cache:'no-store'})
 if(!check.ok||check.headers.get('x-nw-upgrade')!=='1')throw Error('当前助手未启用在线更新。'+fallback)
 const latest=await getBrowserStatus()
 const tabs=(s:BrowserStatus)=>JSON.stringify(s.pages.map(p=>[p.id,p.url]))
 if(!isKnownLegacy(confirmed)||!isKnownLegacy(latest)||latest.profileDir!==confirmed.profileDir||latest.opened!==confirmed.opened||tabs(latest)!==tabs(confirmed))throw Error('浏览器页面已变化，请核对后再更新')
 if(latest.opened){
  const closed=await request<BrowserStatus>('/api/browser/close',{method:'POST'})
  if(closed.opened||closed.pages.length)throw Error('专用浏览器仍在运行。'+fallback)
 }
 const result=await fetch(endpoint,{method:'POST',headers:{'X-NW-Upgrade':'1'}})
 if(!result.ok)throw Error('旧服务尚未退出或新版启动失败。'+fallback)
 const updated=await getBrowserStatus()
 if(!hasCurrentBridgeCapabilities(updated)||updated.profileDir!==confirmed.profileDir)throw Error('新版服务未通过检查。'+fallback)
}
