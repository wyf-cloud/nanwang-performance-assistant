import {requireSupabase} from './supabase'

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
}

async function request<T>(path:string,init?:RequestInit):Promise<T>{
 const {data,error:sessionError}=await requireSupabase().auth.getSession()
 if(sessionError)throw sessionError
 const token=data.session?.access_token
 if(!token)throw Error('请先登录平台，再连接南网浏览器。')
 const headers=new Headers(init?.headers)
 headers.set('authorization',`Bearer ${token}`)
 let response:Response
 try{response=await fetch(bridgeUrl+path,{...init,headers,cache:'no-store'})}
 catch{throw Error('本机浏览器服务未启动。请关闭后重新运行“启动南网业绩助手.bat”。')}
 let result:any
 try{result=await response.json()}catch{throw Error('本机浏览器服务返回了无效响应，请重新启动助手。')}
 if(!response.ok)throw Error(result?.error||`本机浏览器服务请求失败（${response.status}）`)
 if(result?.error)throw Error(result.error)
 return result as T
}

export function hasCurrentBridgeCapabilities(status:BrowserStatus){
 return status.diagnosticVersion===2 && status.helperReload===true && typeof status.helperVersion==='string' && status.helperVersion.length>0
}
export function needsBridgeUpgrade(status:BrowserStatus){return !!status.profileDir&&!hasCurrentBridgeCapabilities(status)}
export const legacyHelper='1136217f35770a56ec8258cf6357f758b9e1beadb37ce48902fa7fdce4aa8d72'
export function isKnownLegacy(s:BrowserStatus){return needsBridgeUpgrade(s)&&s.profileDir!==undefined}
export function getBrowserStatus(){return request<BrowserStatus>('/api/browser/status')}
export function openDedicatedBrowser(){return request<BrowserStatus>('/api/browser/open',{method:'POST'})}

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
 return request<{data:any}>('/api/platform/message',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)})
}

// Only the dedicated browser is closed, after the user confirms the tab count.
export async function updateBridge(confirmed:BrowserStatus){
 const fallback='请核对未保存内容，关闭专用浏览器后双击“启动南网业绩助手.bat”。'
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
