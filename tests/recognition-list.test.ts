import {describe,it,expect} from 'vitest'
import {PDFDocument} from 'pdf-lib'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {matchesModel} from '../src/model-match'
import {classifyRecognition,recognizeDocuments,type Recognition} from '../src/ai'
import {applySingleRetry,selectedFailures,filterRecognitions} from '../src/recognition-list'
import {sampleConfig,fields,tabs,dirs} from '../src/model'
import {local} from '../tools/local'
import {init,write,bookBytes} from '../src/library'
import {load} from '../src/excel'
import {applyAIRecognitions} from '../src/ai-import'
import {editContractReview,confirmContractReview} from '../src/contract-review'
import {confirmInvoiceReview} from '../src/invoice-review'
const config=sampleConfig()
const contract={complete:true,contract:{head:{name:'设备合同',owner:'购买方',ownerType:config.owners[0]!,signed:'2022-02-11',type:config.types[0]!,person:'',phone:'',note:''},items:[{model:'SCB13-800/10',qty:'1',unit:'台',totalYuan:'51940.00',note:''}]}}
const invoice={complete:true,invoice:{head:{invoiceType:config.dictionaries.invoiceTypes[0]!,code:'',number:'24532000000014910660',date:'2024-03-13',net:'45964.60',gross:'51940.00',buyer:'购买方',seller:'销售方'},items:[{goods:'干式变压器',model:'SCB13-800/10',qty:'1',unit:'台',price:'45964.60',net:'45964.60',rate:'13%',tax:'5975.40',gross:'51940.00',tags:{}}]}}
function record(kind:'contract'|'invoice'='invoice'):Recognition{const name=kind+'.pdf';return {kind,status:'ready',reason:'',document:{name,path:'项目甲/'+dirs[kind==='contract'?0:1]+'/'+(kind==='contract'?'':'发票_01/01_发票附件/')+name,project:'项目甲',projectPath:'项目甲',contractFolder:'',directory:kind==='contract'?0:1,size:10,file:new File(['fixture'],name,{type:'application/pdf'})},extracted:structuredClone(kind==='contract'?contract:invoice),matchedCount:0,totalCount:0,matchedModels:[]}}
describe('系列与完整规格统一匹配',()=>{
 it.each([
  ['SCB13-800/10','SCB',true],['SCB14-1000/10','SCB',true],['scb13 - 800 / 10',' SCB ',true],['ＳＣＢ１３－８００／１０','scb',true],['SCB13–800/10','SCB13-800/10',true],['SCB13-800/10','SCB13',true],['SCB130-800/10','SCB13',false],['XSCB13-800/10','SCB',false],['SCBH15-800/10','SCB',false],['SGB13-800/10','SCB',false],['SCB13-800/100','SCB13-800/10',false],['SCB13-800/10A','SCB13-800/10',false],['SCB13-800/10.5','SCB13-800/10',false],['干式变压器（SCB13-800/10）','SCB',true],['SCB13-800/10','',false],['','SCB',false],['TARGET-A','target-a',true],['TARGET-AA','TARGET-A',false],['SCB13-800/10','SCB14-800/10',false],['SCB13-800/10','SCB13-800/10',true],['SCB13-800/10-2','SCB13-800/10',false],['ABC(SCB)','ABC(SCB)',true]
 ] as const)('%s 匹配 %s = %s',(model,target,expected)=>expect(matchesModel(model,[target])).toBe(expected))
 it('多个型号命中任一，保留原始完整规格',()=>{const r=classifyRecognition(record(),['KYN28','SCB']);expect(r.status).toBe('ready');expect(r.matchedModels).toEqual(['SCB13-800/10']);expect(r.matchedCount).toBe(1)})
})
it('完整性风险优先于未命中，切换筛选不消除 OCR 风险',()=>{const r=record('contract');r.qualityIssues=['OCR 截断'];expect(classifyRecognition(r,['OTHER']).status).toBe('review');expect(classifyRecognition(classifyRecognition(r,['OTHER']),['SCB']).status).toBe('review')})
it('关键字段缺失优先复核',()=>{const r=record();r.extracted!.invoice!.head.date='';expect(classifyRecognition(r,['OTHER']).status).toBe('review')})
it('抽取未完成不直接导入',()=>{const r=record();r.extracted!.complete=false;expect(classifyRecognition(r,['SCB']).status).toBe('review')})
it('混合发票仍保留全部明细并进入复核',()=>{const r=record();r.extracted!.invoice!.items.push({...invoice.invoice.items[0]!,model:'OTHER'});const result=classifyRecognition(r,['SCB']);expect(result.status).toBe('mixed');expect(result.totalCount).toBe(2);expect(result.extracted!.invoice!.items).toHaveLength(2)})
it('混合发票展开后可确认复核并进入可导入状态，切换目标型号会撤销确认',()=>{const r=record();r.extracted!.invoice!.items.push({...invoice.invoice.items[0]!,model:'OTHER'});const mixed=classifyRecognition(r,['SCB']);const confirmed=confirmInvoiceReview(mixed,['SCB']);expect(confirmed.status).toBe('ready');expect(confirmed.invoiceReview?.confirmed).toBe(true);expect(confirmed.matchedCount).toBe(1);expect(classifyRecognition(confirmed,['SCB']).status).toBe('ready');const changed=classifyRecognition(confirmed,['OTHER']);expect(changed.status).toBe('review');expect(changed.invoiceReview?.confirmed).toBe(false);expect(filterRecognitions([confirmed], '', 'confirmed')).toEqual([confirmed])})
it('混合发票复核只校验命中明细，非目标明细金额缺失不阻断确认',()=>{const r=record();r.extracted!.invoice!.items.push({...invoice.invoice.items[0]!,model:'OTHER',gross:''});const confirmed=confirmInvoiceReview(classifyRecognition(r,['SCB']),['SCB']);expect(confirmed.status).toBe('ready')})
it('命中明细金额异常时提示具体行号、型号和原值',()=>{const r=record();r.extracted!.invoice!.items[0]!.gross='待核实';const mixed=classifyRecognition(r,['SCB']);expect(()=>confirmInvoiceReview(mixed,['SCB'])).toThrow('第 1 行（SCB13-800/10）含税金额需为数字，当前值为“待核实”')})
it('目标明细含税金额为空但不含税金额和税额完整时自动补算',()=>{const r=record();r.extracted!.invoice!.items[0]!.gross='';const confirmed=confirmInvoiceReview(classifyRecognition(r,['SCB']),['SCB']);expect(confirmed.extracted!.invoice!.items[0]!.gross).toBe('51940')})
it('合同命中后仍先待复核，缺字段时列表状态与详情复核一致',()=>{const pending=classifyRecognition(record('contract'),['SCB'],config);expect(pending.status).toBe('review');expect(pending.reason).toContain('待补充');expect(pending.contractReview).toBeUndefined();let r=pending;for(const [key,value] of Object.entries({type:config.types[0]!,ownerType:config.owners[0]!,person:'张三',phone:'0752-12345678'}))r=editContractReview(r,config,['SCB'],key,value);const confirmed=confirmContractReview(r,config,['SCB']);expect(classifyRecognition(confirmed,['SCB'],config).status).toBe('ready');expect(classifyRecognition(confirmed,['OTHER'],config).status).toBe('review');expect(pending.extracted!.contract!.items).toHaveLength(1)})
it('识别失败保留原始错误',()=>{const r=record();r.status='error';r.reason='HTTP error';expect(classifyRecognition(r,['SCB'])).toEqual(r)})
it('列表支持文件、项目、票号和未命中型号检索与组合筛选',()=>{const a=classifyRecognition(record(),['OTHER']),b=classifyRecognition(record(),['SCB']);b.extracted!.invoice!.head.number='99999999999999999999';expect(filterRecognitions([a,b],'14910660')).toEqual([a]);expect(filterRecognitions([a,b],'SCB','no-match','invoice')).toEqual([a]);expect(filterRecognitions([a,b],'项目甲','ready')).toEqual([b]);expect(filterRecognitions([a,b],'missing')).toEqual([])})
async function pdfRecord(){const r=record('contract'),pdf=await PDFDocument.create();pdf.addPage();pdf.addPage();r.document.file=new File([await pdf.save() as BlobPart],'contract.pdf',{type:'application/pdf'});return r}
it('OCR 临时返回空文字时自动重试一次并恢复单文件识别',async()=>{
 const r=record('invoice'),progress:string[]=[];let ocrCalls=0,extractCalls=0
 const out=await recognizeDocuments([r.document],{apiKey:'fixture',model:'fixture'},config,['SCB'],text=>progress.push(text),async url=>{
  if(String(url).endsWith('/ocr')){ocrCalls++;return Response.json({pages:[{text:ocrCalls===1?'':'发票号码 24532000000014910660 SCB13-800/10',finish_reason:'stop'}]})}
  extractCalls++;return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(invoice)}}]})
 })
 expect(ocrCalls).toBe(2);expect(extractCalls).toBe(1);expect(out[0]!.status).toBe('ready');expect(progress.some(x=>x.includes('正在自动重试一次'))).toBe(true)
})
it('OCR 两次均无文字时保留诊断信息并可交由单文件重试',async()=>{
 const r=record('invoice');let calls=0
 const out=await recognizeDocuments([r.document],{apiKey:'fixture',model:'fixture'},config,['SCB'],()=>{},async url=>{calls++;return Response.json({pages:[{text:'',finish_reason:'stop'}]})})
 expect(calls).toBe(2);expect(out[0]!.status).toBe('error');expect(out[0]!.reason).toContain('返回 1 页');expect(out[0]!.reason).toContain('临时异常')
})

it('合同初次抽取无明细时定向复核表格，并恢复型号、数量与首轮合同字段',async()=>{
 const r=await pdfRecord(),progress:string[]=[],bodies:string[]=[];let calls=0
 const out=await recognizeDocuments([r.document],{apiKey:'fixture',model:'fixture'},config,['SCB'],x=>progress.push(x),async(url,init)=>{
  if(String(url).endsWith('/ocr'))return Response.json({pages:[{text:'第2页 产品名称 规格型号 单位 数量 单价 总金额\n干式变压器 SCB13-800/10 台 1 51940 51940',finish_reason:'stop'}]})
  if(String(url).endsWith('/chat/completions')){calls++;const body=JSON.parse(String(init?.body));bodies.push(body.messages[1].content);const data=calls===1?{complete:false,contract:{head:{name:'设备合同',owner:'购买方',ownerType:'',signed:'2022-02-11',type:'',person:'',phone:'',note:''},items:[]}}:contract;return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(data)}}]})}
  throw Error('unexpected URL '+String(url))
 })
 expect(calls).toBe(2);expect(bodies[1]).toContain('合同产品明细定向复核');expect(out[0]).toMatchObject({status:'review',matchedCount:1,totalCount:1,matchedModels:['SCB13-800/10']});expect(out[0]!.extracted!.contract!.items[0]).toMatchObject({model:'SCB13-800/10',qty:'1',unit:'台'});expect(out[0]!.extracted!.contract!.head.name).toBe('设备合同');expect(progress.some(x=>x.includes('定向复核产品表格'))).toBe(true)
})

it('合同定向复核仍无表格行时明确提示并保持待核对',async()=>{
 const r=await pdfRecord();let calls=0;const out=await recognizeDocuments([r.document],{apiKey:'fixture',model:'fixture'},config,['SCB'],()=>{},async url=>{if(String(url).endsWith('/ocr'))return Response.json({pages:[{text:'合同正文',finish_reason:'stop'}]});calls++;return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({complete:false,contract:{head:{},items:[]}})}}]})});expect(calls).toBe(2);expect(out[0]!.status).toBe('review');expect(out[0]!.reason).toContain('定向复核仍未读到表格行')
})
it('PDF 整份 OCR 截断后逐页重试，全部页完整才通过',async()=>{
 const r=await pdfRecord();let calls=0,extractCalls=0;const progress:string[]=[]
 const results=await recognizeDocuments([r.document],{apiKey:'fixture',model:'fixture'},config,['SCB'],s=>progress.push(s),async(url,init)=>{
  if(String(url).endsWith('/ocr')){calls++;const file=(init!.body as FormData).get('file') as File;if(calls>1){expect(file.name).toContain('-page-');expect((await PDFDocument.load(await file.arrayBuffer())).getPageCount()).toBe(1)}return Response.json({pages:[{text:'SCB13-800/10 page '+calls,finish_reason:calls===1?'length':'stop'}]})}
  extractCalls++;expect(JSON.parse(String(init!.body)).messages[1].content).toContain('第 2 页');return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(contract)}}]})
 })
 expect(calls).toBe(3);expect(extractCalls).toBe(1);expect(progress.some(x=>x.includes('逐页重试'))).toBe(true);expect(results[0]!.status).toBe('review')
})
it('逐页 OCR 仍截断时保留复核及命中信息',async()=>{const r=await pdfRecord();const out=await recognizeDocuments([r.document],{apiKey:'fixture',model:'fixture'},config,['SCB'],()=>{},async url=>String(url).endsWith('/ocr')?Response.json({pages:[{text:'SCB',finish_reason:'length'}]}):Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(contract)}}]}));expect(out[0]!.status).toBe('review');expect(out[0]!.matchedCount).toBe(1)})
it('逐页请求失败时保留初始结果与具体复核原因',async()=>{const r=await pdfRecord();let calls=0;const out=await recognizeDocuments([r.document],{apiKey:'fixture',model:'fixture'},config,['SCB'],()=>{},async url=>{if(String(url).endsWith('/ocr')){if(++calls>1)throw Error('page failed');return Response.json({pages:[{text:'SCB',finish_reason:'length'}]})}return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(contract)}}]})});expect(out[0]!.status).toBe('review');expect(out[0]!.reason).toContain('第 1 页重新识别失败，已保留首次结果');expect(out[0]!.reason).toContain('下一步：');expect(out[0]!.reason).not.toContain('page failed')})
it('取消逐页重试不会继续提取',async()=>{const r=await pdfRecord(),controller=new AbortController();let calls=0;await expect(recognizeDocuments([r.document],{apiKey:'fixture',model:'fixture'},config,['SCB'],()=>{},async()=>{if(++calls===2)controller.abort(new DOMException('stop','AbortError'));return Response.json({pages:[{text:'SCB',finish_reason:calls===1?'length':'stop'}]})},controller.signal)).rejects.toThrow();expect(calls).toBe(2)})
it('按 SCB 系列导入合同与整票发票，保持原始型号和金额且重复导入幂等',async()=>{
 const folder=await fs.mkdtemp(path.join(os.tmpdir(),'nw-scb-')),root=local(folder)
 try{await init(root,config);let contractRecord=classifyRecognition(record('contract'),['SCB'],config);for(const [key,value] of Object.entries({type:config.types[0]!,ownerType:config.owners[0]!,person:'张三',phone:'0752-12345678'}))contractRecord=editContractReview(contractRecord,config,['SCB'],key,value);contractRecord=confirmContractReview(contractRecord,config,['SCB']);const records=[contractRecord,classifyRecognition(record(),['SCB'],config)];for(const r of records)await write(root,r.document.path,'fixture');const first=await applyAIRecognitions(root,config,records,'SCB');expect(first).toMatchObject({contractsAdded:1,invoicesAdded:1,detailsAdded:1});const wb=await load(await bookBytes(root)),defs=fields(config);const text=(sheet:number,key:string)=>wb.getWorksheet(tabs[sheet]!)!.getCell(2,defs[sheet]!.findIndex(f=>f.k===key)+1).text;expect(text(0,'model')).toBe('SCB13-800/10');expect(text(2,'spec')).toBe('SCB13-800/10');expect(text(1,'number')).toBe('24532000000014910660');expect(text(1,'gross')).toBe('51940');expect(text(1,'net')).toBe('45964.6');expect(await applyAIRecognitions(root,config,records,'SCB')).toMatchObject({contractsAdded:0,invoicesAdded:0,detailsAdded:0});records[0]!.qualityIssues=['OCR 截断'];expect(await applyAIRecognitions(root,config,records,'SCB')).toMatchObject({contractsAdded:0,contractsMerged:1})
 }finally{await fs.rm(folder,{recursive:true,force:true})}
},15000)


it('确认复核后的混合发票只导入命中型号明细',async()=>{const folder=await fs.mkdtemp(path.join(os.tmpdir(),'nw-mixed-invoice-')),root=local(folder)
 try{await init(root,config);const r=record();r.extracted!.invoice!.items.push({...invoice.invoice.items[0]!,model:'OTHER'});const reviewed=confirmInvoiceReview(classifyRecognition(r,['SCB'],config),['SCB']);await write(root,reviewed.document.path,'fixture');const result=await applyAIRecognitions(root,config,[reviewed],'SCB');expect(result).toMatchObject({invoicesAdded:1,detailsAdded:1});const wb=await load(await bookBytes(root)),defs=fields(config),sheet=wb.getWorksheet(tabs[2]!)!;expect(sheet.getCell(2,defs[2]!.findIndex(f=>f.k==='spec')+1).text).toBe('SCB13-800/10');expect(sheet.getCell(3,defs[2]!.findIndex(f=>f.k==='spec')+1).text).toBe('')}finally{await fs.rm(folder,{recursive:true,force:true})}
},15000)

it('逐页重试接收 OCR 明确结束的空白页，仍枚举其余页',async()=>{const r=await pdfRecord();let calls=0;const out=await recognizeDocuments([r.document],{apiKey:'fixture',model:'fixture'},config,['SCB'],()=>{},async url=>{if(String(url).endsWith('/ocr')){calls++;return Response.json({pages:[{text:calls===3?'':'SCB13-800/10',finish_reason:calls===1?'length':'stop'}]})}return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(contract)}}]})});expect(out[0]!.status).toBe('review');expect(calls).toBe(3)})

describe('失败文件单条重新识别',()=>{
 function failed(kind:'invoice'|'contract'='invoice'){
  const r=record(kind);r.status='error';r.reason='识别失败';r.extracted=undefined
  return r
 }
 it('只替换选中的完整路径，同名文件、已复核结果和原导入选择保留',()=>{
  const a=failed(),b=failed(),reviewed=record('contract')
  b.document.path=b.document.path.replace('项目甲','项目乙')
  const next=record()
  const old=[b,reviewed,a],selected=[reviewed.document.path]
  const result=applySingleRetry(old,selected,a.document.path,next)
  expect(result.records[0]).toBe(b);expect(result.records[1]).toBe(reviewed)
  expect(result.records[2]).toBe(next);expect(old[2].status).toBe('error')
  expect(result.selectedPaths).toEqual([...selected,next.document.path])
  expect(()=>applySingleRetry(old,selected,b.document.path,next)).toThrow('记录已变化')
  expect(()=>applySingleRetry(result.records,selected,a.document.path,next)).toThrow('记录已变化')
 })
 it('同项目已有选中合同时重试成功不抢占原来的单选',()=>{
  const a=failed('contract'),other=record('contract')
  other.document.path+='-副本.pdf'
  const result=applySingleRetry([a,other],[other.document.path],a.document.path,record('contract'))
  expect(result.selectedPaths).toEqual([other.document.path])
 })
 it.each(['error','review','mixed','no-match'] as const)('重试结果为 %s 时不自动加入导入',status=>{
  const a=failed(),next=record();next.status=status
  const result=applySingleRetry([a],[],a.document.path,next)
  expect(result.records[0]).toBe(next);expect(result.selectedPaths).toEqual([])
 })
})

it('批量重试只处理已选失败路径，重名不串行、重复不重跑，部分失败可继续',()=>{
 const items=['甲','乙','丙','丁','戊'].map((name,i)=>{
  const r=record(i===1?'contract':'invoice')
  r.document.path=name+'/'+r.document.name
  if(i!==2)r.status='error'
  return r
 })
 const paths=items.slice(0,4).map(r=>r.document.path)
 const queue=selectedFailures(items,[...paths,paths[0],'已删除.pdf'])
 expect(queue).toEqual([items[0],items[1],items[3]])
 let state={records:items,selectedPaths:[paths[2]]}
 for(const item of queue){
  state=applySingleRetry(state.records,state.selectedPaths,item.document.path,{...item,status:item===items[1]?'error':'ready'})
 }
 expect(selectedFailures(state.records,paths)).toEqual([items[1]])
 expect(state.selectedPaths).toEqual([paths[2],paths[0],paths[3]])
 expect(state.records[2]).toBe(items[2]);expect(state.records[4]).toBe(items[4])
})
