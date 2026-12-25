export interface LoginDiagnosticEvent {
 at: string
 phase: string
 result: 'started'|'ok'|'failed'|'skipped'
 durationMs?: number
 details?: Record<string,string|number|boolean|null>
}
export interface LoginDiagnostic {format:string,startedAt:string,finishedAt?:string,events:LoginDiagnosticEvent[]}
let current:LoginDiagnostic|null=null

function cleanText(value:unknown):string|undefined {
 if(typeof value!=='string'||!value)return undefined
 return value
  .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[邮箱已隐藏]')
  .replace(/\b(?:[A-F0-9]{2}[:-]){5}[A-F0-9]{2}\b/gi,'[网卡地址已隐藏]')
  .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,'[令牌已隐藏]')
  .replace(/\b[A-F0-9]{16,}\b/gi,'[硬件标识或密钥已隐藏]')
  .replace(/\b\d{7,}\b/g,'[数字标识已隐藏]')
  .slice(0,240)
}
export function loginDiagnosticError(error:unknown){
 const e=error&&typeof error==='object'?error as Record<string,unknown>:{}
 const context=e.context&&typeof e.context==='object'?e.context as Record<string,unknown>:{}
 const code=typeof e.code==='string'&&/^[a-z0-9_-]{1,64}$/i.test(e.code)?e.code:undefined
 const status=typeof e.status==='number'?e.status:typeof context.status==='number'?context.status:undefined
 const kind=typeof e.kind==='string'&&/^[a-z-]{1,40}$/.test(e.kind)?e.kind:undefined
 return {errorName:typeof e.name==='string'?e.name.slice(0,80):'Error',...(kind?{errorKind:kind}:{}),...(code?{errorCode:code}:{}),...(status?{httpStatus:status}:{})}
}
export function beginLoginDiagnostic(){current={format:'nanwang-login-diagnostic-v1',startedAt:new Date().toISOString(),events:[]};return current}
export function recordLoginDiagnostic(phase:string,result:LoginDiagnosticEvent['result'],details:Record<string,unknown>={},started?:number){
 if(!current)return
 const safe:Record<string,string|number|boolean|null>={}
 for(const [key,value] of Object.entries(details)){
  if(value===null||typeof value==='boolean'||typeof value==='number')safe[key]=value
  else if(typeof value==='string'){const clean=cleanText(value);if(clean)safe[key]=clean}
 }
 current.events.push({at:new Date().toISOString(),phase,result,...(started===undefined?{}:{durationMs:Math.max(0,Date.now()-started)}),...(Object.keys(safe).length?{details:safe}:{})})
}
export function finishLoginDiagnostic(){if(current)current.finishedAt=new Date().toISOString();return current}
export function getLoginDiagnostic(){return current}
export function isLoginDiagnosticActive(){return !!current&&!current.finishedAt}
