import {describe,it,expect} from 'vitest'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {hasTargetForKind,invoiceTargetKey,matchesInvoiceTarget,normalizeTargetFilters,type TargetFilters} from '../src/target-filters'
import {classifyRecognition,recognizeDocuments,type Recognition,type InvoiceItem} from '../src/ai'
import {confirmInvoiceReview} from '../src/invoice-review'
import {filterRecognitions} from '../src/recognition-list'
import {applyAIRecognitions,previewAIContractNames} from '../src/ai-import'
import {sampleConfig,fields,tabs,dirs} from '../src/model'
import {local} from '../tools/local'
import {init,write,bookBytes} from '../src/library'
import {load} from '../src/excel'

const config=sampleConfig()
const goodsFilters:TargetFilters={contract:['SCB'],invoice:[{field:'goods',value:'变压器'}]}
const modelFilters:TargetFilters={contract:['SCB'],invoice:[{field:'model',value:'SCB'}]}
const item=(goods='*设备*干式变压器',model='SGB13-800/10'):InvoiceItem=>({goods,model,unit:'台',qty:'1',price:'100',net:'100',rate:'13%',tax:'13',gross:'113',tags:{}})
function record(items=[item()]):Recognition{
 const name='发票.pdf'
 return {kind:'invoice',status:'review',reason:'',document:{name,path:`项目甲/${dirs[1]}/发票_01/01_发票附件/${name}`,project:'项目甲',projectPath:'项目甲',contractFolder:'',directory:1,size:10,file:new File(['fixture'],name,{type:'application/pdf'})},extracted:{complete:true,invoice:{head:{invoiceType:config.dictionaries.invoiceTypes[0]!,code:'',number:'24532000000014910660',date:'2024-03-13',net:'200',gross:'226',buyer:'购买方',seller:'销售方'},items}},matchedCount:0,totalCount:0,matchedModels:[]}
}

describe('合同和发票的独立筛选条件',()=>{
 it('旧版目标型号迁移到两组型号条件，保持所有旧匹配行为',()=>{
  const filters=normalizeTargetFilters('SCB，KYN28A-12;SCB\n XGN2-12')
  expect(filters.contract).toEqual(['SCB','KYN28A-12','XGN2-12'])
  expect(filters.invoice).toEqual(filters.contract.map(value=>({field:'model',value})))
 })
 it('新列表独立保存，清除全部条件不会恢复旧条件',()=>{
  expect(normalizeTargetFilters({contract:[' SCB ','','SCB'],invoice:[{field:'goods',value:' 变压器 '},{field:'model',value:''}]})).toEqual(goodsFilters)
  expect(normalizeTargetFilters({contract:[],invoice:[]})).toEqual({contract:[],invoice:[]})
 })
 it('名称条件只检查项目名称，型号条件只检查规格型号',()=>{
  expect(matchesInvoiceTarget(item('SCB 干式变压器','SGB13'),[{field:'goods',value:'SCB'}])).toBe(true)
  expect(matchesInvoiceTarget(item('SCB 干式变压器','SGB13'),modelFilters.invoice)).toBe(false)
  expect(matchesInvoiceTarget(item('电缆','SCB13'),goodsFilters.invoice)).toBe(false)
  expect(matchesInvoiceTarget(item('电缆','SCB13'),modelFilters.invoice)).toBe(true)
 })
 it('名称支持中文包含匹配、全角与空格归一化',()=>{
  expect(matchesInvoiceTarget(item('*供电*售电',''),[{field:'goods',value:'售电'}])).toBe(true)
  expect(matchesInvoiceTarget(item('设备 ＳＣＢ１３ 干式变压器',''),[{field:'goods',value:'scb 13'}])).toBe(true)
  expect(matchesInvoiceTarget(item(),[{field:'goods',value:' '}])).toBe(false)
 })
 it('一张发票内任意一条条件命中即可，重叠条件只计一次',()=>{
  const filters:TargetFilters={contract:['OTHER'],invoice:[{field:'goods',value:'变压器'},{field:'model',value:'SCB'}]}
  const result=classifyRecognition(record([item('变压器','SCB13'),item('开关柜','SCB14'),item('电缆','OTHER')]),filters,config)
  expect(result).toMatchObject({status:'mixed',matchedCount:2,totalCount:3})
 })
 it('规格型号继续遵循系列及完整规格边界',()=>{
  for(const model of ['SCB130','XSCB13','SCBH15'])expect(matchesInvoiceTarget(item('变压器',model),[{field:'model',value:'SCB13'}])).toBe(false)
  expect(matchesInvoiceTarget(item('变压器','SCB13-800/100'),[{field:'model',value:'SCB13-800/10'}])).toBe(false)
  expect(matchesInvoiceTarget(item('变压器','SCB13-800/10'),modelFilters.invoice)).toBe(true)
 })
 it('发票按名称命中时不受合同 SCB 限制，空规格也能命中名称',()=>{
  expect(classifyRecognition(record(),goodsFilters,config)).toMatchObject({status:'ready',matchedCount:1,matchedModels:['SGB13-800/10']})
  expect(classifyRecognition(record([item('变压器','')]),goodsFilters,config).matchedCount).toBe(1)
  expect(classifyRecognition(record(),modelFilters,config)).toMatchObject({status:'no-match',matchedCount:0})
 })
 it('合同始终只读取合同列表',()=>{
  const invoice=record(),contract:Recognition={...invoice,kind:'contract',extracted:{complete:true,contract:{head:{name:'采购合同',owner:'业主',ownerType:'',signed:'2022-02-11',type:'',person:'',phone:'',note:''},items:[{model:'SCB13-800/10',qty:'1',unit:'台',totalYuan:'113',note:''}]}}}
  expect(classifyRecognition(contract,{contract:['OTHER'],invoice:[{field:'model',value:'SCB'}]},config).matchedCount).toBe(0)
  expect(classifyRecognition(contract,goodsFilters,config).matchedCount).toBe(1)
 })
 it('只选发票可仅设置发票条件，另一组为空不会阻止识别',()=>{
  expect(hasTargetForKind({contract:[],invoice:goodsFilters.invoice},'invoice')).toBe(true)
  expect(hasTargetForKind({contract:[],invoice:goodsFilters.invoice},'contract')).toBe(false)
 })
 it('切换发票字段或关键词会撤销复核，修改合同条件保留发票复核',()=>{
  const filters:TargetFilters={contract:['SCB'],invoice:[{field:'goods',value:'SCB'}]}
  const reviewed=confirmInvoiceReview(record([item('SCB 变压器','SCB13')]),filters)
  expect(classifyRecognition(reviewed,{...filters,contract:['OTHER']},config).invoiceReview?.confirmed).toBe(true)
  expect(classifyRecognition(reviewed,{...filters,invoice:[{field:'model',value:'SCB'}]},config)).toMatchObject({status:'review',invoiceReview:{confirmed:false}})
  expect(classifyRecognition(reviewed,{...filters,invoice:[{field:'goods',value:'变压器'}]},config).invoiceReview?.confirmed).toBe(false)
 })
 it('同一组条件排序与空格大小写变化不会反复撤销复核',()=>{
  const a:TargetFilters={contract:['SCB'],invoice:[{field:'goods',value:'变压器'},{field:'model',value:'SCB'}]}
  const b:TargetFilters={contract:[],invoice:[{field:'model',value:' scb '},{field:'goods',value:'变压器'},{field:'model',value:'SCB'}]}
  expect(invoiceTargetKey(a)).toBe(invoiceTargetKey(b))
  expect(classifyRecognition(confirmInvoiceReview(record(),a),b,config).invoiceReview?.confirmed).toBe(true)
 })
 it('按项目名称搜索可找到对应发票',()=>{
  expect(filterRecognitions([record()],'变压器')).toHaveLength(1)
 })
 it('OCR 提取提示中区分两个字段，名称筛选独立传入',async()=>{
  const source=record();let prompt=''
  const results=await recognizeDocuments([source.document],{apiKey:'fixture-key',model:'fixture-model'},config,{contract:[],invoice:goodsFilters.invoice},()=>{},async(url,request)=>{
   if(String(url).endsWith('/ocr'))return Response.json({pages:[{text:'项目名称 干式变压器 规格型号 SGB13-800/10',finish_reason:'stop'}]})
   prompt=JSON.parse(String(request?.body)).messages[1].content
   return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(source.extracted)}}]})
  })
  expect(results[0]).toMatchObject({status:'ready',matchedCount:1})
  expect(prompt).toContain('项目名称')
  expect(prompt).toContain('规格型号')
  expect(prompt).toContain('变压器')
  expect(prompt).toContain('不要互相填充')
 })
 it('所选资料的筛选条件为空时在调用接口之前报错',async()=>{
  let calls=0
  await expect(recognizeDocuments([record().document],{apiKey:'fixture',model:'fixture'},config,{contract:['SCB'],invoice:[]},()=>{},async()=>{calls++;return Response.json({})})).rejects.toThrow('发票筛选条件')
  expect(calls).toBe(0)
 })
})

it('按项目名称导入只写入命中行并保留原始规格，刷新后复读确认',async()=>{
 const folder=await fs.mkdtemp(path.join(os.tmpdir(),'nw-name-filter-')),root=local(folder)
 try{
  await init(root,config)
  const filters:TargetFilters={contract:[],invoice:goodsFilters.invoice}
  const mixed=classifyRecognition(record([item(),item('电缆','SCB13-800/10')]),filters,config)
  expect(mixed.status).toBe('mixed')
  const reviewed=confirmInvoiceReview(mixed,filters)
  await write(root,reviewed.document.path,'fixture')
  expect(await previewAIContractNames(root,config,[reviewed],filters)).toEqual({renamedContracts:[]})
  expect(await applyAIRecognitions(root,config,[reviewed],filters)).toMatchObject({contractsAdded:0,invoicesAdded:1,detailsAdded:1})
  const workbook=await load(await bookBytes(root)),definitions=fields(config)[2],details=workbook.getWorksheet(tabs[2])!
  const cell=(row:number,key:string)=>details.getCell(row,definitions.findIndex(field=>field.k===key)+1).text
  expect(cell(2,'goods')).toBe('*设备*干式变压器')
  expect(cell(2,'spec')).toBe('SGB13-800/10')
  expect(cell(3,'goods')).toBe('')
  await expect(applyAIRecognitions(root,config,[reviewed],{contract:[],invoice:[{field:'model',value:'SGB'}]})).rejects.toThrow('发票筛选条件已变更')
 }finally{await fs.rm(folder,{recursive:true,force:true})}
})
