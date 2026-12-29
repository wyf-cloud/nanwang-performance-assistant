import {requireRecognitionTiming} from './recognition-timing'
import {guidedMessage} from './error-guide'
import {DraftPauseError,type ProgressSink} from './draft-progress'
import {PAGE_TRANSITION_POLL_MS,PAGE_TRANSITION_STABLE_SAMPLES,PAGE_TRANSITION_TIMEOUT_MS,waitForStablePage,readNavigationPage} from './page-transition'
import {contractKey} from './contract-identity'
import {mappedChoices} from './choices'
import Dexie,{type Table} from 'dexie'
import {probeDirectory,emptyDirectory,isMissing,storageError,requireDirectoryPermission} from './directories'
import type {Info,Job,Port,EventRow,Invoice} from './jobs'
import {assertDraftQueue,execute,hasManualProof} from './jobs'
import {units,now,stamp,defaults,normalizeConfig,type Config,type Result} from './model'
import {file,hash,recheck,write,reports,logs,digest,configKey,type Root} from './library'
import {grid,output,log} from './excel'
import Excel from 'exceljs'
import {getBrowserStatus,sendPlatformMessage} from './browser-client'
export class LocalDB extends Dexie{
 settings!:Table<{key:string,value:any},string>;events!:Table<EventRow & {n?:number},number>
 constructor(name='nanwang-v12'){super(name);this.version(1).stores({settings:'key',events:'++n,key,time'})}
 async read(k:string){return (await this.settings.get(k))?.value}
 async keep(key:string,value:any){await this.settings.put({key,value})}
}
export const db=new LocalDB()
export type Binding={s:Info,pageId:string}
export function accountDatabaseName(userId:string){
 if(!/^[a-zA-Z0-9-]+$/.test(userId))throw Error('无效的本机账号标识')
 return 'nanwang-account-'+userId
}
export async function importLegacyLocalData(target:LocalDB,source=db){
 if(target.name===source.name)throw Error('请选择独立的账号数据库')
 const [settings,events]=await source.transaction('r',source.settings,source.events,async()=>Promise.all([source.settings.toArray(),source.events.toArray()]))
 await target.transaction('rw',target.settings,target.events,async()=>{
  if(await target.settings.count()||await target.events.count())throw Error('当前账号已有本机记录，保留现有数据并停止导入')
  if(settings.length)await target.settings.bulkAdd(settings)
  if(events.length)await target.events.bulkAdd(events)
 })
 return {settings:settings.length,events:events.length}
}
export function createLocalRuntime(db:LocalDB){
// Read handles one at a time. An unreadable old handle must not block a new library.
async function librarySelection(h:Root){
 const keys=await db.settings.where('key').startsWith('handle:').primaryKeys()
 let id=''
 for(const key of keys){
  let prior
  try{prior=await db.read(key)}catch(e){if(isMissing(e))continue;throw e}
  if(prior&&await h.isSameEntry(prior).catch(()=>false)){id=key.slice(7);break}
 }
 if(!id)id=crypto.randomUUID()
 return {id,settings:normalizeConfig(await db.read('config:'+id)||defaults())}
}
async function rememberLibrary(h:Root,id:string){
 await db.transaction('rw',db.settings,async()=>{
  await db.keep('handle:'+id,h)
  await db.keep('root',h)
 })
}
async function selectLibrary(h:Root){
 return navigator.locks.request('nw-libraries',async()=>{
  await probeDirectory(h)
  const selected=await librarySelection(h)
  await rememberLibrary(h,selected.id)
  return selected
 })
}
async function createLibrary(parent:Root,name:string,initialize:(h:Root,c:Config)=>Promise<unknown>){
 return navigator.locks.request('nw-libraries',async()=>{
  const root=await emptyDirectory(parent,name)
  const selected=await librarySelection(root)
  try{
   await initialize(root,selected.settings)
   await probeDirectory(root)
  }catch(e){
   const failure=storageError(e,'生成资料库',name)
   failure.message+='。新建尚未完成。请检查“'+name+'”，如已有文件，请换一个目录名重试'
   throw failure
  }
  try{await rememberLibrary(root,selected.id)}catch(e){
   throw Error('资料库“'+name+'”已生成，但保存最近目录失败。请用“打开已有资料库”选择该目录，无需重复新建',{cause:e})
  }
  return {root,...selected}
 })
}
async function recentLibrary(requestAccess=false){
 return navigator.locks.request('nw-libraries',async()=>{
  let root:Root|undefined
  try{
   root=await db.read('root')
   if(!root)return {name:''}
   if(requestAccess)await requireDirectoryPermission(root)
   else{
    if(await root.queryPermission({mode:'readwrite'})!=='granted')return {name:root.name}
    await probeDirectory(root)
   }
   return {name:root.name,root}
  }catch(e){
   if(!isMissing(e))throw storageError(e,'恢复上次资料库',root?.name)
   // Keep per-library configuration, history and duplicate guards intact.
   await db.settings.delete('root')
   return {name:'',warning:'上次资料库目录已失效。请选择“打开已有资料库”重新定位，或点击“新建资料库”。原有资料与任务记录已保留。'}
  }
 })
}
async function lastLibrary(){
 const {root}=await recentLibrary(true)
 if(root)return root
 throw new DOMException('最近使用的资料库已失效，请选择“打开已有资料库”重新定位','NotFoundError')
}
async function checkSettings(id:string,c:Config){
 if(!id||configKey(await db.read('config:'+id)||defaults())!==configKey(c))throw Error('资料库规则已变化，请重新打开资料库并预检')
}
const batchKey=(out:Result)=>digest(JSON.stringify([out.hash,out.config,...(out.contractOnly?['contract-only']:out.platform?[out.platform]:[]),out.attachments.map(f=>[f.path,f.hash])]))
function legacyGuardKey(b:Binding,j:Job,v?:Invoice){
 // Keep duplicate protection even after a library switch or renumbering.
 return 'guard:'+digest(JSON.stringify([b.s.id,b.s.code,j.category,j.name,v?.code,v?.number]))
}
function guardKey(b:Binding,j:Job,v?:Invoice){
 // Keep invoice-number protection independent of contract corrections.
 const key=contractKey(j.fields)
 return v||!key?legacyGuardKey(b,j,v):'guard:'+digest(JSON.stringify([b.s.id,b.s.code,j.category,j.name,key]))
}
const categories=Object.keys(units)
async function send(pageId:string,op:string,data:any={},info?:Info){
 const res=await sendPlatformMessage(pageId,op,data,{id:info?.id,code:info?.code})
 if(!res)throw Error('页面未回应，请先核对保存结果')
 return res.data
}
async function connect(requestedPageId?:string){
 const browser=await getBrowserStatus()
 const platformPages=browser.pages.filter(p=>{try{return ['www.bidding.csg.cn','bidding.csg.cn'].includes(new URL(p.url).hostname)}catch{return false}})
 const pageId=requestedPageId||(platformPages.some(p=>p.id===browser.currentPageId)?browser.currentPageId:undefined)||platformPages.find(p=>p.current)?.id||platformPages[0]?.id
 if(!browser.opened||!pageId)throw Error('请先打开南网专用浏览器，登录平台并进入合同业绩列表页')
 if(!platformPages.some(p=>p.id===pageId))throw Error('请选择专用浏览器中的南网业绩申报页面')
 let s:Info
 try{s=await send(pageId,'info',{categories})}catch(e:any){if(/尚未就绪|刷新当前平台页面/.test(e.message))throw Error(e.message);throw e}
 if(s.page!=='list')throw Error('请回到合同业绩汇总列表后再连接')
 if(!s.editable)throw Error('当前合同业绩汇总列表未处于可编辑状态，或页面上的“新增”入口不可用')
 if(!s.id)throw Error('页面未提供当前申请标识，请从供应商业绩汇总列表重新打开')
 // Bind operations to the application id. Category codes are informational only.
 return {s,pageId}
}
const scopeKey=(b:Binding,c:Config)=>digest(JSON.stringify([b.s.id,b.s.code,b.s.category,c.batch,c.supplier]))
async function eventReport(root:Root,events:EventRow[]){const w=new Excel.Workbook();for(const [name,arr] of [['录入流水',events],['待核实',events.filter(x=>['暂停待核实','识别失败已跳过','合同待补录'].includes(x.state))]] as const){const s=grid(w,name,['时间','合同ID','关联编号','进度','说明']);s.getColumn(1).width=26;s.getColumn(5).width=66;arr.forEach(e=>s.addRow([e.time,e.contract,e.item,e.state,e.detail]))}
 const id=stamp();await write(root,reports+'/录入报告/录入结果_'+id+'.xlsx',await output(w));await write(root,logs+'/平台录入日志/录入_'+id+'.log','\ufeff'+events.map(x=>[x.time,x.contract,x.item,x.state,x.detail].join(' | ')).join('\r\n'))}
async function run(root:Root,c:Config,out:Result,b:Binding,jobs:Job[],paused:()=>boolean,onEvent:(e:EventRow)=>void,library:string,verifyOnly:boolean,onProgress?:ProgressSink,runId?:string){
 const choices=mappedChoices(c,b.s.category),key=scopeKey(b,c),batch=batchKey(out);let current=b.pageId;const rows:EventRow[]=[]
 const fingerprints=new Map(out.attachments.map(a=>[a.path,a.hash]))
 const ticketKey=(j:Job,v:Invoice)=>'recognized:'+digest(JSON.stringify([library,key,j.name,contractKey(j.fields),v.fields,Object.values(v.files).flat().map(path=>[path,fingerprints.get(path)])]))
 const port:Port={progress:onProgress,
  async knownTicket(j,v){return db.read(ticketKey(j,v))},
  async rememberTicket(j,v,ticket){await db.keep(ticketKey(j,v),ticket);await db.keep(guardKey(b,j,{...v,...ticket}),true)},
  async previouslySeen(j,v){
  const id=guardKey(b,j,v)
  return !!await db.read(id)||(!v&&!!await db.read(legacyGuardKey(b,j)))
  },guard(){if(paused())throw new DraftPauseError()},async record(job,item,state,detail=''){
  const row={library,key,time:now(),contract:job.ht,item,state,detail,jobId:job.yj,runId};rows.push(row);await db.events.add(row);onEvent(row)
  if(['保存结果待核实','发票保存待核实','合同已保存','已有合同已核对','已有发票已核对','发票已添加'].includes(state)){
   const invoice=item===job.ht?undefined:job.invoices.find(v=>v.id===item)
   if(!invoice?.platform)await db.keep(guardKey(b,job,invoice),true)
  }
  if(state==='核对平台列表')await db.settings.delete('done:'+key+job.yj)
  if(state==='已完成')await db.keep('done:'+key+job.yj,batch)
  },async files(group){const result:Record<string,File[]>={};for(const [k,paths] of Object.entries(group)){result[k]=[];for(const p of paths){const f=await file(root,p);const expected=out.attachments.find(x=>x.path===p)?.hash;if(expected&&await hash(f)!==expected)throw Error('附件已改变（'+k+'）：'+p);result[k].push(f)}}return result},
  async call(op,data={}){
   port.guard()
   if(op==='beginRecognition'){
    const rules=c.dictionaries,type=data.invoiceType
    data={...data,needsCode:rules.invoiceCodePresence[type]==='必填',numberLengths:rules.invoiceNumberLengths[type],codeLengths:rules.invoiceCodeLengths}
   }
   return send(current,op,{...data,choices},b.s)},
  async navigate(op,data,next){
    port.guard();const old=current;try{await port.call(op,data)}catch(e:any){if(!/channel closed|port closed|tab was closed|execution context was destroyed|most likely because of a navigation/i.test(e.message))throw e}
    const expected={page:next as Info['page'],id:b.s.id}
    const ready=await waitForStablePage(async()=>{
     port.guard()
     const browser=await getBrowserStatus()
     return readNavigationPage(browser.pages,old,b.pageId,expected,id=>send(id,'info',{categories}))
    },expected,{timeoutMs:PAGE_TRANSITION_TIMEOUT_MS,intervalMs:PAGE_TRANSITION_POLL_MS,stableSamples:PAGE_TRANSITION_STABLE_SAMPLES})
    current=String(ready.tabId)
   }
  }
  await navigator.locks.request('nanwang-draft',{ifAvailable:true},async l=>{
   if(!l)throw Error('其他窗口正在录入')
   let failure:unknown
   try{
    await onProgress?.({phase:'prepare',detail:'正在复检资料库配置、文件指纹与申报页。'})
    port.guard();await checkSettings(library,c);await recheck(root,c,out);port.guard()
    const live=await connect(b.pageId);if(live.s.id!==b.s.id||live.pageId!==b.pageId)throw Error('当前申请已改变，重新连接后再试')
    if(out.platform)requireRecognitionTiming(live.s)
    if(!verifyOnly&&hasManualProof(jobs)&&!live.s.invoiceProofRepair)throw Error('本批次有销售方证明材料，请安装 1.15.5 或更高版本连接器，重新连接申报页后再录入。')
    const allJobs=assertDraftQueue(out,b.s.category,jobs);await execute(port,jobs,verifyOnly,allJobs)
   }catch(e){failure=e}
   if(rows.length){
    if(!failure)await onProgress?.({phase:'export-report',detail:'队列处理完成，正在生成录入结果和操作日志。'})
    await onProgress?.({report:'writing'})
    try{await eventReport(root,rows);await onProgress?.({report:'ready'})}
    catch(e:any){await onProgress?.({report:'failed',detail:guidedMessage(e,'report')});if(!failure)failure=e}
   }
   if(failure)throw failure
  })
}

 return {db,selectLibrary,createLibrary,recentLibrary,lastLibrary,checkSettings,batchKey,guardKey,send,connect,scopeKey,eventReport,run}
}
// Legacy API stays available for migration tools and existing isolated tests.
export const {selectLibrary,createLibrary,recentLibrary,lastLibrary,checkSettings,batchKey,guardKey,send,connect,scopeKey,eventReport,run}=createLocalRuntime(db)
