import type {Job} from './jobs'
import {explainFailure} from './error-guide'

export type ProgressPhase = 'prepare' | 'lookup-contract' | 'open-contract' | 'fill-contract' | 'save-contract' | 'verify-contract' | 'lookup-invoice' | 'fill-invoice' | 'save-invoice' | 'verify-invoice' | 'save-draft' | 'return-list' | 'contract-complete' | 'export-report' | 'completed'
export type ProgressStatus = 'running' | 'pausing' | 'paused' | 'attention' | 'interrupted' | 'completed'
export type ItemStatus = 'queued' | 'running' | 'completed' | 'paused' | 'attention'
export type ProgressUpdate = {phase?:ProgressPhase,jobId?:string,invoiceId?:string,contractVerified?:boolean,invoiceVerified?:boolean,invoiceSkipped?:boolean,outcome?:'paused'|'attention',detail?:string,report?:'writing'|'ready'|'failed'}
export type ProgressSink = (update:ProgressUpdate)=>void|Promise<void>
export class DraftPauseError extends Error { constructor(){super('已暂停，请核对页面后回到合同列表继续');this.name='DraftPauseError'} }
export interface ProgressInvoice {id:string,numberTail:string,status:ItemStatus}
export interface ProgressJob {id:string,contractId:string,name:string,status:ItemStatus,lookupDone:boolean,contractVerified:boolean,invoices:ProgressInvoice[]}
export interface DraftProgress {
 version:1,runId:string,scope:string,mode:string,status:ProgressStatus,phase:ProgressPhase,
 jobs:ProgressJob[],currentJobId:string,currentInvoiceId:string,detail:string,
 startedAt:number,updatedAt:number,phaseStartedAt:number,endedAt?:number,report:'pending'|'writing'|'ready'|'failed',reportError?:string
}
export const phaseLabels:Record<ProgressPhase,string>={
 'prepare':'检查录入准备条件','lookup-contract':'查找平台合同','open-contract':'打开合同编辑页',
 'fill-contract':'填写合同信息及上传合同附件','save-contract':'保存合同并等待平台确认','verify-contract':'核对平台已有合同',
 'lookup-invoice':'查找平台发票','fill-invoice':'填写发票、物资明细及上传附件','save-invoice':'等待发票保存结果确认','verify-invoice':'核对平台已有发票',
 'save-draft':'保存整份草稿','return-list':'等待返回合同列表','contract-complete':'当前合同处理完成','export-report':'生成录入报告','completed':'本次任务已完成'
}
export function draftFailure(error:unknown,phase:ProgressPhase,job?:Job,item?:string){
 const invoice=job?.invoices.find(v=>v.id===item)
 const location=[job?.yj,job?.name,invoice&&invoice.id,invoice?.number&&'发票尾号 '+invoice.number.slice(-4),phaseLabels[phase]].filter(Boolean).join(' · ')
 if(error instanceof DraftPauseError)return location+'：已暂停。\n下一步：请核对平台上的保存情况，回到合同列表，重新预检并连接后再继续。'
 const {reason,action}=explainFailure(error,phase==='export-report'?'report':'draft')
 const uncertain=['save-contract','save-invoice','save-draft','return-list'].includes(phase)
 const next=uncertain
  ?'请先在南网查看'+(phase==='save-invoice'?'这张发票':'这份合同及草稿')+'是否已经保存。结果不明确时不要再次新增或保存。确认后回到合同列表，重新预检并连接，先用“仅核对”检查。'
  :action
 return location+'：'+reason+'。\n下一步：'+next.replace(/。+$/,'')+'。'
}
export const statusLabels:Record<ProgressStatus,string>={running:'正在执行',pausing:'正在暂停',paused:'已暂停',attention:'待核实',interrupted:'上次任务已中断',completed:'已完成'}
export const itemLabels:Record<ItemStatus,string>={queued:'待处理',running:'正在处理',completed:'已完成',paused:'已暂停',attention:'待核实'}
export function createProgress(jobs:Job[],scope:string,mode:string,runId:string,time=Date.now()):DraftProgress {
 return {version:1,runId,scope,mode,status:'running',phase:'prepare',jobs:jobs.map(j=>({id:j.yj,contractId:j.ht,name:j.name,status:'queued',lookupDone:false,contractVerified:false,invoices:j.invoices.map(v=>({id:v.id,numberTail:v.number.slice(-6),status:'queued'}))})),currentJobId:'',currentInvoiceId:'',detail:'正在检查录入锁、资料库配置、文件指纹与申报页。',startedAt:time,updatedAt:time,phaseStartedAt:time,report:'pending'}
}
export function applyProgress(previous:DraftProgress,update:ProgressUpdate,time=Date.now()):DraftProgress {
 const p:DraftProgress={...previous,jobs:previous.jobs.map(j=>({...j,invoices:j.invoices.map(v=>({...v}))})),updatedAt:time}
 if(update.report){p.report=update.report;if(update.report==='failed')p.reportError=update.detail||'报告导出失败';return p}
 const changed=update.phase!==undefined&&(update.phase!==p.phase||update.jobId!==p.currentJobId||update.invoiceId!==p.currentInvoiceId)
 if(changed){p.phase=update.phase!;p.phaseStartedAt=time;p.detail=update.detail||''}
 else if(update.detail!==undefined)p.detail=update.detail
 if(update.jobId!==undefined){p.currentJobId=update.jobId;p.currentInvoiceId=update.invoiceId||''}
 const j=p.jobs.find(j=>j.id===p.currentJobId),v=j?.invoices.find(v=>v.id===p.currentInvoiceId)
 if(j){
  if(j.status!=='completed'&&j.status!=='attention')j.status='running'
  if(update.phase==='open-contract')j.lookupDone=true
  if(update.contractVerified)j.contractVerified=true
  if(v){if(v.status!=='completed')v.status='running';if(update.invoiceVerified)v.status='completed';if(update.invoiceSkipped)v.status='attention'}
  if(update.phase==='contract-complete')j.status=j.invoices.some(i=>i.status==='attention')?'attention':'completed'
 }
 if(update.outcome){p.status=update.outcome;p.endedAt=time;if(j&&j.status!=='completed')j.status=update.outcome;if(v&&v.status!=='completed')v.status=update.outcome}
 return p
}
export function requestProgressPause(previous:DraftProgress,time=Date.now()):DraftProgress {
 return {...previous,status:'pausing',updatedAt:time}
}
export function finishProgress(previous:DraftProgress,time=Date.now()):DraftProgress {
 const skipped=previous.jobs.flatMap(j=>j.invoices).filter(v=>v.status==='attention').length
 if(skipped&&previous.report==='ready')return applyProgress(previous,{outcome:'attention',detail:'有 '+skipped+' 张发票识别失败已跳过。请查看录入报告“待核实”页，核对原件并补录。'},time)
 if(previous.jobs.some(j=>j.status!=='completed')||previous.report!=='ready')return applyProgress(previous,{outcome:'attention',detail:'队列或录入报告尚未完成，请查看任务记录。'},time)
 return {...previous,status:'completed',phase:'completed',detail:'本次队列已处理完成，录入报告已导出。',updatedAt:time,phaseStartedAt:time,endedAt:time}
}
export function progressTotals(p:DraftProgress){
 const contracts=p.jobs.length,completedContracts=p.jobs.filter(j=>j.status==='completed').length
 const invoices=p.jobs.reduce((n,j)=>n+j.invoices.length,0),completedInvoices=p.jobs.reduce((n,j)=>n+j.invoices.filter(v=>v.status==='completed').length,0)
 const confirmed=p.jobs.filter(j=>j.contractVerified).length,units=contracts*2+invoices
 const percent=p.status==='completed'?100:Math.min(99,units?Math.floor((confirmed+completedInvoices+completedContracts)*100/units):0)
 return {contracts,completedContracts,invoices,completedInvoices,percent}
}
export function progressMessage(p:DraftProgress){
 const j=p.jobs.find(j=>j.id===p.currentJobId),v=j?.invoices.find(v=>v.id===p.currentInvoiceId)
 if(p.status==='completed')return p.detail
 const subject=j?`合同 ${j.contractId}「${j.name}」`:'本次队列'
 const invoice=v?`，第 ${j!.invoices.indexOf(v)+1} / ${j!.invoices.length} 张发票（${v.id}）`:''
 return `${subject}${invoice}，${phaseLabels[p.phase]}。`
}
export function progressSteps(p:DraftProgress){
 const j=p.jobs.find(j=>j.id===p.currentJobId)
 const hasInvoices=p.jobs.some(job=>job.invoices.length>0)
 const invoiceActive=['lookup-invoice','fill-invoice','save-invoice','verify-invoice'].includes(p.phase)
 const rows=[
  {label:'检查录入准备条件',done:!!j,active:p.phase==='prepare'},
  {label:'查找并打开合同',done:!!j?.lookupDone&&p.phase!=='open-contract',active:['lookup-contract','open-contract'].includes(p.phase)},
  {label:p.mode==='仅核对'?'核对合同信息及附件':'填写或核对合同信息及附件',done:!!j?.contractVerified,active:['fill-contract','save-contract','verify-contract'].includes(p.phase)},
  ...(hasInvoices?[{label:p.mode==='仅核对'?'逐张核对发票':'逐张录入或核对发票',done:!!j?.contractVerified&&!!j?.invoices.every(v=>v.status==='completed'),active:invoiceActive}]:[]),
  {label:!hasInvoices||p.mode==='仅核对'?'返回合同列表':'保存草稿并返回列表',done:j?.status==='completed',active:['save-draft','return-list'].includes(p.phase)},
  {label:'完成队列并导出报告',done:p.status==='completed',active:['export-report','completed'].includes(p.phase)}
 ]
 return rows.map(r=>({...r,state:r.done?'done':r.active?(p.status==='running'?'active':p.status==='pausing'?'active':'paused'):'pending'}))
}
// Keep snapshots free of attachments and full invoice numbers. Validate persisted data before rendering.
export function restoreProgress(value:unknown):DraftProgress|undefined {
 if(!value||typeof value!=='object')return
 const p=value as DraftProgress
 const string=(v:unknown)=>typeof v==='string'
 const finite=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)
 if(p.version!==1||!string(p.runId)||!string(p.scope)||!string(p.mode)||!Object.hasOwn(statusLabels,p.status)||!Object.hasOwn(phaseLabels,p.phase)||!string(p.currentJobId)||!string(p.currentInvoiceId)||!string(p.detail)||!finite(p.startedAt)||!finite(p.updatedAt)||!finite(p.phaseStartedAt)||!['pending','writing','ready','failed'].includes(p.report)||!Array.isArray(p.jobs)||!p.jobs.length)return
 if(!p.jobs.every(j=>j&&string(j.id)&&string(j.contractId)&&string(j.name)&&Object.hasOwn(itemLabels,j.status)&&typeof j.lookupDone==='boolean'&&typeof j.contractVerified==='boolean'&&Array.isArray(j.invoices)&&j.invoices.every(v=>v&&string(v.id)&&string(v.numberTail)&&Object.hasOwn(itemLabels,v.status))))return
 if((p.endedAt!==undefined&&!finite(p.endedAt))||(p.reportError!==undefined&&!string(p.reportError)))return
 const clone=JSON.parse(JSON.stringify(p)) as DraftProgress
 if(['running','pausing'].includes(clone.status)){
  clone.status='interrupted';clone.endedAt=clone.updatedAt;clone.detail='已恢复上次本地进度。请核对平台现场，重新预检并连接申报页后再开始。'
  clone.jobs.forEach(j=>{if(j.status==='running')j.status='paused';j.invoices.forEach(v=>{if(v.status==='running')v.status='paused'})})
 }
 return clone
}
export function formatElapsed(ms:number){const seconds=Math.max(0,Math.floor(ms/1000));return seconds<60?`${seconds} 秒`:`${Math.floor(seconds/60)} 分 ${seconds%60} 秒`}
