import {DraftPauseError,type ProgressPhase,type ProgressSink} from './draft-progress'
import {contractLocator} from './contract-identity'
import {noteLengthError} from './note-limit'
import {matchingFiles} from './relations'
import type {Data,Result,Row,Config} from './model'
import {dirs} from './model'
import {Decimal} from 'decimal.js'
export type Values=Record<string,string>
export type Invoice={id:string,number:string,code:string,fields:Values,optional?:Values,lines:Values[],files:Record<string,string[]>}
export type Job={ht:string,yj:string,category:string,name:string,fields:Values,optional?:Values,files:Record<string,string[]>,invoices:Invoice[]}
export function buildJobs(o:Result,cat:string,includeAll=false):Job[]{if(!o.pass||o.issues.some(i=>i.level!=='WARNING'))throw Error('整表预检尚未通过')
 for(const row of o.rows[0]){const error=noteLengthError(row.d.note||'');if(error)throw Error('合同信息第 '+row.r+' 行'+error+'，请重新预检')}
 const [hs,js,fs,ms,ts]=o.rows.map(a=>a.map(x=>x.d)),files=o.attachments.map(a=>a.path)
 const needProof=new Set(o.rows[2].filter(r=>r.needsProof).map(r=>r.d.fp))
 const jobs:Job[]=[]
 for(const j of js.filter(x=>includeAll||x.cat===cat)){
 const h=hs.find(a=>a.ht===j.ht)!,tag=new Map(ts.filter(t=>t.yj===j.yj).map(t=>[t.mx,t]))
 const job:Job={ht:h.ht,yj:j.yj,category:cat,name:h.name,fields:{'合同名称':h.name,'产品型号':j.model,'销售数量':j.qty,'计量单位':j.unit,'合同金额（万元）':new Decimal(h.total).toFixed(),'业绩类型':h.type,'业主单位类别':h.ownerType,'业主单位名称':h.owner,'合同签订日期':h.signed,'业主联系人':h.person,'业主联系电话':h.phone,...(h.note?{'备注':h.note}:{})},files:{'销售合同附件':matchingFiles(files,0,h).files},invoices:[]}
 for(const v of fs.filter(x=>x.ht===h.ht)){
 const detail=ms.filter(m=>m.fp===v.fp),related=detail.filter(m=>tag.has(m.mx));if(!related.length)continue
 if(detail.length!==related.length)throw Error(`${v.fp} 含多个品类明细，需先核实平台的票面与明细分配规则，已暂停`)
 const lines=related.map(m=>({'货物或应税劳务、服务名称':m.goods,'规格型号':m.spec,'单位':m.unit,'数量':m.qty,'单价（不含税）':m.price,'金额（不含税）':m.net,'税率（%）':m.rate.endsWith('%')?m.rate.slice(0,-1):/^\d/.test(m.rate)?new Decimal(m.rate).times(100).toFixed():m.rate,'税额':m.tax,'金额（含税）':m.gross,...Object.fromEntries(Object.entries(tag.get(m.mx)!).filter(([k,v])=>k.startsWith('tag:')&&v).map(([k,v])=>[k.slice(4),v]))}))
 const iv:Invoice={id:v.fp,number:v.number,code:v.code,fields:{'发票类型':v.invoiceType,...(v.code?{'发票代码':v.code}:{}),'发票号码':v.number,'开票日期':v.date,'开票年份':v.year,'开具金额（不含税/元）':v.net,'开具金额（含税/元）':v.gross,'购买方名称':v.buyer,'销售方名称':v.seller},lines,files:{'发票附件':matchingFiles(files,1,v).files,'查验结果截图':matchingFiles(files,2,v).files,...(needProof.has(v.fp)?{'销售方名称不一致证明材料':matchingFiles(files,3,v).files}:{})}}
 job.invoices.push(iv)
 }
 if(!job.invoices.length||!job.files['销售合同附件'].length||job.invoices.some(v=>Object.values(v.files).some(a=>!a.length)))throw Error(j.yj+' 附件或发票关联不完整')
 jobs.push(job)
 }return jobs}
// One destination per batch. Keep the workbook category untouched, including blank cells.
export function buildDraftJobs(out:Result,destination:string):Job[]{
 return buildJobs(out,destination,true)
}
// Trial and resume may select a proper subset, but never duplicate or change a job.
export function assertDraftQueue(out:Result,destination:string,selected:Job[]){
 const batch=buildDraftJobs(out,destination),remaining=new Map(batch.map(job=>[job.yj,job]))
 if(!selected.length)throw Error('队列与预检结果不一致')
 for(const job of selected){
  const expected=remaining.get(job.yj)
  if(!expected||JSON.stringify(expected)!==JSON.stringify(job))throw Error('队列与预检结果不一致')
  remaining.delete(job.yj)
 }
 return batch
}
export type Info={page:'list'|'edit',category:string,id:string,code:string,editable:boolean,ready?:boolean,readiness?:{documentReady:boolean,titleReady:boolean,actionCount:number,missingFields:string[],ambiguousFields:string[],loadingMarkers:string[],loadingText:boolean}}
export type EventRow={library?:string,time:string,key:string,contract:string,item:string,state:string,detail:string,jobId?:string,runId?:string}
export interface Port{progress?:ProgressSink;previouslySeen?(job:Job,invoice?:Invoice):Promise<boolean>;call(op:string,data?:any):Promise<any>;navigate(op:string,data:any,next:string):Promise<void>;files(group:Record<string,string[]>):Promise<Record<string,File[]>>;record(j:Job,item:string,state:string,detail?:string):Promise<void>;guard():void}
// A local history marker triggers one extra read from the live platform.
export async function execute(port:Port,jobs:Job[],verifyOnly=false,batch=jobs,trialDirectReturn=false){
 // Evidence is valid only for this execution. A pre-existing invoice is not a test of persistence.
 const trial=trialDirectReturn&&!verifyOnly
 let proven=false
 for(const job of jobs){let item=job.ht
 const progress=async(phase:ProgressPhase,extra:Parameters<ProgressSink>[0]={})=>{await port.progress?.({phase,jobId:job.yj,invoiceId:item===job.ht?'':item,...extra})}
 try{
 await progress('lookup-contract');port.guard();await port.record(job,item,'核对平台列表')
 // Single retries must still recognise other contracts in the full workbook.
 const locator=contractLocator(job,batch)
 let existing=await port.call('lookup',locator)
 if(!existing&&await port.previouslySeen?.(job))existing=await port.call('lookup',locator)
 if(!existing&&verifyOnly)throw Error('未查到合同，仅核对模式已停止')
 await progress('open-contract');port.guard();await port.navigate('open',{...locator,existing},'edit')
 port.guard()
 if(!existing){
   await progress('fill-contract');await port.record(job,item,'正在新建合同');await port.call('contract',{fields:job.fields,optional:job.optional,files:await port.files(job.files)})
   await progress('save-contract');port.guard();await port.record(job,item,'保存结果待核实');await port.navigate('save',{},'edit')
 }
 if(existing){await progress('verify-contract');await port.call('readContract',{fields:job.fields,optional:job.optional,names:job.files});await port.record(job,item,'已有合同已核对')}
 else await port.record(job,item,'合同已保存')
 await progress(existing?'verify-contract':'save-contract',{contractVerified:true})
 let changed=false
 const probe=trial&&!proven
 for(const v of job.invoices){item=v.id;await progress('lookup-invoice');port.guard()
   let found=await port.call('findInvoice',{number:v.number,code:v.code})
   if(!found&&await port.previouslySeen?.(job,v))found=await port.call('findInvoice',{number:v.number,code:v.code})
   if(!found){
     if(verifyOnly)throw Error('未查到发票，仅核对模式已停止')
     await progress('fill-invoice');await port.record(job,item,'正在填写发票');await port.call('invoice',{contractUnit:job.fields['计量单位'],fields:v.fields,optional:v.optional,lines:v.lines,files:await port.files(v.files)})
     await progress('save-invoice');port.guard();await port.record(job,item,'发票保存待核实')
     const confirmed=await port.call('confirmInvoice',{number:v.number,code:v.code})
     if(trial&&confirmed!==true)throw Error('未收到发票确认结果，已暂停，请核对平台记录')
     changed=true
   }
   if(found){await progress('verify-invoice');await port.call('verifyInvoice',{invoice:v,contractUnit:job.fields['计量单位']})}
   await port.record(job,item,found?'已有发票已核对':'发票已添加');await progress(found?'verify-invoice':'save-invoice',{invoiceVerified:!!found||!probe})
 }
 item=job.ht;port.guard()
 const back=async()=>{await progress('return-list');port.guard();await port.navigate('back',{},'list');port.guard()}
 if(changed&&!trial){
   await progress('save-draft');await port.record(job,item,'整份草稿保存中');port.guard();await port.navigate('save',{},'edit')
 }
 if(changed&&probe)await port.record(job,item,'跳过二次保存，等待重开核对')
 await back()
 if(changed&&probe){
   // Re-enter through the list, never through the create path. Do not replay writes on a failed check.
   try{
     await progress('check-persistence');port.guard()
     if(await port.call('lookup',locator)!==true)throw Error('返回后未找到原合同')
     port.guard();await port.navigate('open',{...locator,existing:true},'edit')
     port.guard()
     if(await port.call('readContract',{fields:job.fields,optional:job.optional,names:job.files})!==true)throw Error('重开后未能核实合同和附件')
     for(const v of job.invoices){
       item=v.id;await progress('check-persistence');port.guard()
       if(await port.call('verifyInvoice',{invoice:v,contractUnit:job.fields['计量单位']})!==true)throw Error('未能核实发票、明细及附件')
       await progress('check-persistence',{invoiceVerified:true})
     }
     item=job.ht;await back()
   }catch(e){
     if(e instanceof DraftPauseError)throw e
     throw Error('跳过二次保存后的回读未通过，请核对原合同和发票，必要时补录。'+(e instanceof Error?e.message:String(e)))
   }
   proven=true
   await port.record(job,item,'重开核对通过，本次后续合同直接返回')
 }else if(changed)await port.record(job,item,trial?'发票已确认，直接返回列表':'整份草稿已保存')
 await port.record(job,item,'已完成');await progress('contract-complete')
 }catch(e:any){await port.progress?.({jobId:job.yj,invoiceId:item===job.ht?'':item,outcome:e instanceof DraftPauseError?'paused':'attention',detail:e.message});await port.record(job,item,'暂停待核实',e.message);throw e}
 }}


