import {mkdir,appendFile} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
export const logDir=process.env.NW_LOG_DIR?path.resolve(process.env.NW_LOG_DIR):fileURLToPath(new URL('../artifacts/runtime-logs/',import.meta.url))
const ops=['info','choices','lookup','open','contract','readContract','save','findInvoice','invoice','confirmInvoice','verifyInvoice','completeInvoiceProof','beginRecognition','recognizeInvoice','confirmRecognized','cancelRecognition','verifyRecognized','back','inspectInvoice','openInvoice','cancelInvoice','checkDetailEditor']
const fields=['开票日期','开票年份','开具金额（不含税/元）','开具金额（含税/元）','购买方名称','销售方名称','发票号码','发票代码','合同名称','产品型号','销售数量','计量单位','合同金额（万元）','业绩类型','业主单位类别','发票类型','合同签订日期','业主单位名称','业主联系人','业主联系电话']
const pick=(value,choices)=>choices.includes(value)?value:'other'
const count=n=>Number.isSafeInteger(n)&&n>=0?n:0
const shapes=items=>Array.isArray(items)?items.slice(0,8).map(x=>({chain:Array.isArray(x?.chain)?x.chain.slice(0,6).map(tag=>typeof tag==='string'&&/^(input|select|textarea|label|span|div|td|tr|table|tbody|fieldset|form|th|body|section|main|legend)(\.row)?$/.test(tag)?tag:'other'):[],type:pick(x?.type,['text','date','number','tel','month','search','textarea','select','label','div','span','td','th','legend']),readOnly:x?.readOnly===true,disabled:x?.disabled===true,hint:pick(x?.hint,['开票日期','开票年份',''])})):[]
function sanitize(d){return {field:pick(d.field,fields),stage:pick(d.stage,['match','read','write','inspect']),frame:pick(d.frame,['iframe','main']),dialog:pick(d.dialog,['page','dialog']),labelCount:count(d.labelCount),candidateCount:count(d.candidateCount),labels:shapes(d.labels),candidates:shapes(d.candidates)}}
function sanitizeUi(value){
 const ui={stage:pick(value.stage,ops),dialogCount:count(value.dialogCount),invoiceFrames:count(value.invoiceFrames),detailFrames:count(value.detailFrames),loadingCount:count(value.loadingCount)}
 const cell=value.cell
 if(cell&&typeof cell==='object')ui.cell={attempts:count(cell.attempts),waitMs:count(cell.waitMs),reason:pick(cell.reason,['loading','grid','row','cell','disabled','editor'])}
 if(ui.cell&&cell.reopens!==undefined)ui.cell.reopens=count(cell.reopens)
 return ui
}
export async function traceOperation(body,pageUrl,version,run,dir=logDir){
 const started=Date.now(),ref=randomUUID().slice(0,12),at=new Date(started).toISOString()
 const page=pick(pageUrl?.split(/[?#]/)[0].split('/').pop(),['ResourceSupportingMaterialsPrfEdit.html','SupplierResourceSelfEvaluationEdit.html'])
 const base={ref,op:pick(body?.op,ops),page,helper:version.slice(0,12)}
 async function record(status,diagnostic,ui){try{
  const row={...base,at:new Date().toISOString(),status,ms:Date.now()-started}
  if(diagnostic)row.diagnostic=sanitize(diagnostic)
  if(ui)row.ui=sanitizeUi(ui)
  await mkdir(dir,{recursive:true});await appendFile(path.join(dir,at.slice(0,10)+'.jsonl'),JSON.stringify(row)+'\n','utf8');return true
 }catch{console.warn('本地运行日志写入失败',ref);return false}}
 await record('start')
 try{const result=await run();await record('ok');return result}
 catch(error){
  const logged=await record('error',error?.fieldDiagnostic,error?.uiDiagnostic)
  const failure=Error((error?.message||'本机操作失败')+(logged?' [日志 '+ref+']':' [日志写入失败]'),{cause:error})
  // A live page that did not expose its editor is not a broken connection.
  if(error?.uiDiagnostic?.cell||error?.uiDiagnostic?.stage==='checkDetailEditor')failure.status=422
  throw failure
 }
}
