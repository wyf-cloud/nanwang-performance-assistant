import {DraftPauseError,draftFailure,type ProgressPhase,type ProgressSink} from './draft-progress'
import {contractLocator} from './contract-identity'
import {recognitionTiming,timingSummary,type RecognitionTiming} from './recognition-timing'
import {linkError,resolveDraftLinks} from './draft-links'
import type {Result} from './model'
import {Decimal} from 'decimal.js'
export type Values=Record<string,string>
export type Invoice={platform?:boolean,timing?:RecognitionTiming,id:string,number:string,code:string,fields:Values,optional?:Values,lines:Values[],files:Record<string,string[]>}
export type Job={ht:string,yj:string,category:string,name:string,fields:Values,optional?:Values,files:Record<string,string[]>,invoices:Invoice[]}
export function buildJobs(o:Result,cat:string,includeAll=false):Job[]{
 if(!o.pass||o.issues.some(i=>i.level!=='WARNING')){
  const issue=o.issues.find(i=>i.level==='ERROR'&&(i.code==='E5001'||i.code==='E6002'))
  throw Error('整表预检尚未通过'+(issue?'：'+linkError(issue):''))
 }
 const {batch,issues}=resolveDraftLinks(o)
 if(issues.length)throw Error(linkError(issues[0]))
 return materializeJobs(batch,cat,includeAll,o.platform?.timing)
}

// Called by the preflight worker before it marks cells and writes the report.
export function prepareDraftJobs(o:Result){
 delete o.preparedJobs
 const {batch,issues}=resolveDraftLinks(o)
 for(const issue of issues)o.issues.push(issue)
 if(!o.issues.some(i=>i.level==='ERROR'))o.preparedJobs=materializeJobs(batch,'',true,o.platform?.timing)
}

function materializeJobs(batch:ReturnType<typeof resolveDraftLinks>['batch'],cat:string,includeAll:boolean,timing?:RecognitionTiming){
 const jobs:Job[]=[]
 for(const {h,j,tag,files,invoices} of batch){
 if(!includeAll&&j.cat!==cat)continue
 const job:Job={ht:h.ht,yj:j.yj,category:cat,name:h.name,fields:{'合同名称':h.name,'产品型号':j.model,'销售数量':j.qty,'计量单位':j.unit,'合同金额（万元）':new Decimal(h.total).toFixed(),'业绩类型':h.type,'业主单位类别':h.ownerType,'业主单位名称':h.owner,'合同签订日期':h.signed,'业主联系人':h.person,'业主联系电话':h.phone,...(h.note?{'备注':h.note}:{})},files,invoices:[]}
 for(const {v,related,files,platform} of invoices){
 if(platform){job.invoices.push({platform:true,timing:recognitionTiming(timing),id:v.fp,number:'',code:'',fields:{'发票类型':v.invoiceType},lines:[],files});continue}
 const lines=related.map(m=>({'货物或应税劳务、服务名称':m.goods,'规格型号':m.spec,'单位':m.unit,'数量':m.qty,'单价（不含税）':m.price,'金额（不含税）':m.net,'税率（%）':m.rate.endsWith('%')?m.rate.slice(0,-1):/^\d/.test(m.rate)?new Decimal(m.rate).times(100).toFixed():m.rate,'税额':m.tax,'金额（含税）':m.gross,...Object.fromEntries(Object.entries(tag.get(m.mx)!).filter(([k,v])=>k.startsWith('tag:')&&v).map(([k,v])=>[k.slice(4),v]))}))
 const iv:Invoice={id:v.fp,number:v.number,code:v.code,fields:{'发票类型':v.invoiceType,...(v.code?{'发票代码':v.code}:{}),'发票号码':v.number,'开票日期':v.date,'开票年份':v.year,'开具金额（不含税/元）':v.net,'开具金额（含税/元）':v.gross,'购买方名称':v.buyer,'销售方名称':v.seller},lines,files}
 job.invoices.push(iv)
 }
 jobs.push(job)
 }return jobs}
// One destination per batch. Keep the workbook category untouched, including blank cells.
export function buildDraftJobs(out:Result,destination:string):Job[]{
 return buildJobs(out,destination,true)
}
// No workbook, attachments or validation here. Reconnects always start from the same snapshot.
export function bindPreparedJobs(prepared:Job[],destination:string){
 const jobs=structuredClone(prepared)
 for(const job of jobs)job.category=destination
 return jobs
}
// Trial and resume may select a proper subset, but never duplicate or change a job.
export function assertDraftQueue(out:Result,destination:string,selected:Job[]){
 if(!out.pass||!out.preparedJobs)throw Error('缺少有效的录入清单，请重新执行整表预检')
 const batch=out.preparedJobs.map(job=>({...job,category:destination})),remaining=new Map(batch.map(job=>[job.yj,job]))
 if(!selected.length)throw Error('队列与预检结果不一致')
 for(const job of selected){
  const expected=remaining.get(job.yj)
  if(!expected||JSON.stringify(expected)!==JSON.stringify(job))throw Error('队列与预检结果不一致')
  remaining.delete(job.yj)
 }
 return batch
}
export const proofLabel='销售方名称不一致证明材料'
export function hasManualProof(jobs:Job[]){
 return jobs.some(j=>j.invoices.some(v=>!v.platform&&v.files[proofLabel]?.length))
}
export type Info={invoiceProofRepair?:boolean,platformRecognition?:boolean,customRecognitionTiming?:boolean,page:'list'|'edit',category:string,id:string,code:string,editable:boolean,ready?:boolean,readiness?:{documentReady:boolean,titleReady:boolean,actionCount:number,missingFields:string[],ambiguousFields:string[],loadingMarkers:string[],loadingText:boolean}}
export type EventRow={library?:string,time:string,key:string,contract:string,item:string,state:string,detail:string,jobId?:string,runId?:string}
type Ticket={number:string,code:string}
export interface Port{
 progress?:ProgressSink
 previouslySeen?(job:Job,invoice?:Invoice):Promise<boolean>
 knownTicket?(job:Job,invoice:Invoice):Promise<Ticket|undefined>
 rememberTicket?(job:Job,invoice:Invoice,ticket:Ticket):Promise<void>
 call(op:string,data?:any):Promise<any>
 navigate(op:string,data:any,next:string):Promise<void>
 files(group:Record<string,string[]>):Promise<Record<string,File[]>>
 record(j:Job,item:string,state:string,detail?:string):Promise<void>
 guard():void
}

async function enterRecognized(port:Port,job:Job,v:Invoice,verifyOnly:boolean,progress:ProgressSinkPhase){
 const invoiceType=v.fields['发票类型'],source=[job.name,...Object.values(v.files).flat()].join(' · ')
 const record=(state:string,detail:string)=>port.record(job,v.id,state,source+' · '+detail)
 const verify=async(ticket:Ticket)=>{
  await progress('verify-invoice')
  await port.call('verifyRecognized',{...ticket,invoiceType,names:v.files})
  await port.rememberTicket?.(job,v,ticket)
  await record('已有发票已核对','票号 '+ticket.number+'，已核对类型和附件')
  return 'existing' as const
 }
 const prior=await port.knownTicket?.(job,v)
 if(prior&&(await port.call('findInvoice',prior)||await port.call('findInvoice',prior)))return verify(prior)
 if(verifyOnly)throw Error('未找到与当前附件对应的平台票号。仅核对不会上传或识别，请先在南网核对原票：'+source)
 await progress('fill-invoice',{detail:'选择发票类型并上传原件和查验结果截图。'})
 const timing=recognitionTiming(v.timing),{intervalSeconds:seconds,retryCount}=timing
 await record('准备平台识别',invoiceType+' · '+timingSummary(timing))
 const token=await port.call('beginRecognition',{invoiceType,timing,files:await port.files(v.files)})
 const skip=async(reason:string)=>{
  port.guard()
  if(await port.call('cancelRecognition',{token})!==true)throw Error('未确认新增发票窗口已关闭，请核对后再继续。')
  await record('识别失败已跳过','已退出本张发票。'+reason)
  return 'skipped' as const
 }
 for(let attempt=0;attempt<=retryCount;attempt++){
  port.guard()
  const step=attempt?'重试 '+attempt+'/'+retryCount:'首次识别'
  await progress('fill-invoice',{detail:'南网识别填充 · '+step+'，点击后最多等待 '+seconds+' 秒。'})
  const result=await port.call('recognizeInvoice',{token,timing})
  if(result.status==='timeout'){
   const reason=seconds+' 秒内未识别填充完整的发票信息，请核对发票类型、原件清晰度和查验截图。'
   await record('识别填充未通过',step+' · '+reason)
   if(attempt===retryCount)return skip('已尝试 '+(retryCount+1)+' 次（含 '+retryCount+' 次重试）。'+reason)
   continue
  }
  if(result.status==='ready'||result.status==='existing'){
   const ticket={number:result.number,code:result.code}
   if(!ticket.number||prior&&(prior.number!==ticket.number||prior.code!==ticket.code))throw Error('识别出的票号发生变化，请核对发票原件和平台识别结果。')
   if(result.status==='existing')return verify(ticket)
   await progress('save-invoice')
   port.guard()
   await record('发票保存待核实',step+' · 票号 '+ticket.number)
   const status=await port.call('confirmRecognized',{token,...ticket})
   if(status==='saved'){
    await port.rememberTicket?.(job,v,ticket)
    await record('发票已添加',step+' · 票号 '+ticket.number)
    return 'saved'
   }
   if(status!=='missing-model')throw Error('平台未确认发票保存结果，请先检查发票列表。')
   const reason='票号 '+ticket.number+' · 发票物资明细-规格型号不能为空。请核对原票并在南网补充规格型号。'
   await record('识别填充未通过',step+' · '+reason)
   return skip('规格型号为空，不再重试。'+reason)
  }
  throw Error('未收到明确的识别结果，请核对当前发票窗口。')
 }
 throw Error('识别次数异常，请核对录入记录。')
}
type ProgressSinkPhase=(phase:ProgressPhase,extra?:Parameters<ProgressSink>[0])=>Promise<void>
// A local history marker triggers one extra read from the live platform.
export async function execute(port:Port,jobs:Job[],verifyOnly=false,batch=jobs){
 for(const job of jobs){let item=job.ht,stage:ProgressPhase='lookup-contract'
 const progress=async(phase:ProgressPhase,extra:Parameters<ProgressSink>[0]={})=>{stage=phase;await port.progress?.({phase,jobId:job.yj,invoiceId:item===job.ht?'':item,...extra})}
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
 let changed=false,skipped=0
 for(const v of job.invoices){item=v.id;await progress('lookup-invoice');port.guard()
   if(v.platform){
    const status=await enterRecognized(port,job,v,verifyOnly,progress)
    if(status==='saved')changed=true
    if(status==='skipped')skipped++
    await progress(status==='existing'?'verify-invoice':'save-invoice',{invoiceVerified:status!=='skipped',invoiceSkipped:status==='skipped'})
    continue
   }
   let found=await port.call('findInvoice',{number:v.number,code:v.code})
   if(!found&&await port.previouslySeen?.(job,v))found=await port.call('findInvoice',{number:v.number,code:v.code})
   if(!found){
     if(verifyOnly)throw Error('未查到发票，仅核对模式已停止')
     await progress('fill-invoice');await port.record(job,item,'正在填写发票');await port.call('invoice',{contractUnit:job.fields['计量单位'],fields:v.fields,optional:v.optional,lines:v.lines,files:await port.files(v.files)})
     await progress('save-invoice');port.guard();await port.record(job,item,'发票保存待核实');await port.call('confirmInvoice',{number:v.number,code:v.code});changed=true
   }
   if(found){
    await progress('verify-invoice')
    const data={invoice:v,contractUnit:job.fields['计量单位']}
    const proof=v.files[proofLabel]
    if(!verifyOnly&&proof?.length){
     const files=await port.files({[proofLabel]:proof})
     port.guard()
     const result=await port.call('completeInvoiceProof',{...data,files})
     if(result==='uploaded'){
      changed=true
      await port.record(job,item,'已补传销售方证明',job.name+' · 发票号码 '+v.number+' · '+proof.join('；'))
      port.guard()
      await port.call('verifyInvoice',data)
     }else if(result!=='present')throw Error('未确认销售方证明材料状态，请打开修改发票信息核对。')
    }else await port.call('verifyInvoice',data)
   }
   await port.record(job,item,found?'已有发票已核对':'发票已添加');await progress(found?'verify-invoice':'save-invoice',{invoiceVerified:true})
 }
 item=job.ht;port.guard()
 if(changed){
   await progress('save-draft');await port.record(job,item,'整份草稿保存中');await port.navigate('save',{},'edit');await progress('return-list');await port.navigate('back',{},'list');port.guard()
   await port.record(job,item,'整份草稿已保存')
 }
 item=job.ht;if(!changed){await progress('return-list');await port.navigate('back',{},'list')}
 if(skipped)await port.record(job,item,'合同待补录',job.name+' · 已跳过 '+skipped+' 张发票，请查看录入报告的“待核实”页。')
 else await port.record(job,item,'已完成')
 await progress('contract-complete')
 }catch(e){
  const detail=draftFailure(e,stage,job,item)
  await port.progress?.({jobId:job.yj,invoiceId:item===job.ht?'':item,outcome:e instanceof DraftPauseError?'paused':'attention',detail})
  await port.record(job,item,'暂停待核实',detail)
  throw e
 }
 }}


