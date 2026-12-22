import {describe,it,expect} from 'vitest'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import {sampleConfig,defaults,fields,tabs,title,type Config} from '../src/model'
import {classifyRecognition,type Recognition} from '../src/ai'
import {contractReviewValues,contractReviewErrors,editContractReview,confirmContractReview,confirmedContractValues} from '../src/contract-review'
import {filterRecognitions} from '../src/recognition-list'
import {applyAIRecognitions} from '../src/ai-import'
import {init,write,bookBytes,replace} from '../src/library'
import {load,output} from '../src/excel'
import {local} from '../tools/local'
const targets=['SCB']
function fixture():Recognition{return {kind:'contract',status:'review',reason:'OCR 结果可能截断',document:{name:'合同.pdf',path:'01_项目数据/项目甲/01_合同附件/合同.pdf',project:'项目甲',projectPath:'01_项目数据/项目甲',contractFolder:'',directory:0,size:12,file:new File(['fixture'],'合同.pdf')},qualityIssues:['OCR 结果可能截断'],matchedModels:['SCB13-800/10'],matchedCount:1,totalCount:1,extracted:{complete:false,contract:{head:{name:'电力电器设备买卖合同',owner:'深圳市万利华电力发展有限公司惠东分公司',ownerType:'',signed:'2022-02-11',type:'',person:'',phone:'',note:''},items:[{model:'SCB13-800/10',qty:'1',unit:'台',totalYuan:'51940.00',note:'含税、不含干变外壳'}]}}}}
function filled(c:Config=sampleConfig()){
 let r=fixture()
 for(const [k,v] of Object.entries({type:c.types[0],ownerType:c.owners[0],person:'张三',phone:'0752-12345678'}))r=editContractReview(r,c,targets,k,v)
 return r
}
describe('合同人工复核',()=>{
 it('按总表合同字段顺序返回全部列，缺失数据保持空白',()=>{
  const c=sampleConfig(),r=fixture(),v=contractReviewValues(r,c,targets)
  expect(Object.keys(v)).toEqual(fields(c)[0].map(f=>f.k))
  expect(v).toMatchObject({total:'5.194',model:'SCB13-800/10',qty:'1',unit:'台',type:'',ownerType:'',person:'',phone:'',cat:'',contractFile:r.document.path})
  expect(Object.keys(contractReviewValues(r,defaults(),targets))).toEqual(fields(defaults())[0].map(f=>f.k))
  expect(v.note).toContain('含税、不含干变外壳')
 })
 it('缺少数量或金额时留空，混合单位留空，未命中型号留空',()=>{
  const r=fixture(),c=sampleConfig();r.extracted!.contract!.items.push({model:'SCB14-800/10',qty:'',unit:'套',totalYuan:'',note:''})
  expect(contractReviewValues(r,c,targets)).toMatchObject({qty:'',unit:'',total:''})
  expect(contractReviewValues(r,c,['OTHER'])).toMatchObject({model:'',qty:'',total:'',unit:''})
 })
 it('多个目标型号汇总且保留完整规格，排除其他型号',()=>{
  const r=fixture(),c=sampleConfig();r.extracted!.contract!.items.push({model:'SCB14-1000/10',qty:'2',unit:'台',totalYuan:'10000',note:'第二项'},{model:'OTHER',qty:'90',unit:'台',totalYuan:'90000',note:''})
  expect(contractReviewValues(r,c,targets)).toMatchObject({model:'SCB13-800/10、SCB14-1000/10',qty:'3',total:'6.194',unit:'台'})
 })
 it('确认前检查全部必填字段并保留识别风险',()=>{
  const c=sampleConfig(),r=fixture()
  expect(Object.keys(contractReviewErrors(contractReviewValues(r,c,targets),c,targets,r.document.path))).toEqual(['type','ownerType','person','phone'])
  expect(()=>confirmContractReview(r,c,targets)).toThrow('业绩类型')
  const reviewed=confirmContractReview(filled(c),c,targets)
  expect(reviewed.status).toBe('ready');expect(reviewed.contractReview?.confirmed).toBe(true)
  expect(reviewed.qualityIssues).toEqual(r.qualityIssues);expect(reviewed.extracted!.complete).toBe(false)
  expect(confirmedContractValues(reviewed,c,targets)?.total).toBe('5.194')
 })
 it.each([
  ['qty','0','正数'],['qty','1.5','正整数'],['qty','1台','正数'],['total','5.1940001','六位'],['total','1e8','正数'],['total','9999999999999999','六位'],['signed','2022-02-30','有效'],['signed','2099-01-01','有效'],['type','猜测类型','字典'],['ownerType','不存在','字典'],['unit','公斤','单位'],['phone','abc','手机号'],['person','1234','姓名'],['model','OTHER','目标型号'],['model','SCB13-800/10、OTHER','目标型号'],['contractFile','别的合同.pdf','原件'],['cat','不存在的品类','字典']
 ])('拦截无效字段 %s=%s',(key,value,message)=>{
  const c=sampleConfig(),r=editContractReview(filled(c),c,targets,key,value)
  expect(()=>confirmContractReview(r,c,targets)).toThrow(message)
 })
 it('编辑撤销确认，切换目标撤销确认，切回原目标仍需重新确认',()=>{
  const c=sampleConfig(),r=confirmContractReview(filled(c),c,targets)
  const edited=editContractReview(r,c,targets,'person','李四')
  expect(edited.status).toBe('review');expect(edited.contractReview?.confirmed).toBe(false)
  expect(()=>confirmedContractValues(edited,c,targets)).toThrow('尚未确认')
  expect(classifyRecognition(r,['scb'],c).status).toBe('ready')
  const changed=classifyRecognition(r,['SCB13'],c);expect(changed.status).toBe('review')
  expect(classifyRecognition(changed,targets,c).status).toBe('review')
  expect(classifyRecognition(r,['OTHER'],c).status).toBe('review')
  expect(()=>confirmedContractValues(r,c,['OTHER'])).toThrow('目标型号已变更')
 })
 it('已复核筛选和搜索使用手工修正值，空提取结果也可手工补全',()=>{
  const c=sampleConfig(),r=confirmContractReview(editContractReview(filled(c),c,targets,'name','人工修订合同'),c,targets)
  expect(filterRecognitions([r,fixture()],'人工修订','confirmed')).toEqual([r])
  const empty=fixture();empty.extracted=undefined;empty.status='error'
  let next=empty
  for(const [k,v] of Object.entries(r.contractReview!.values))next=editContractReview(next,c,targets,k,v)
  expect(confirmContractReview(next,c,targets).status).toBe('ready')
 })
 it('worker 导入已复核合同，逐字段复读、万元仅换算一次、重复导入及已有人工字段保护',async()=>{
  const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-contract-review-')),root=local(p),c=sampleConfig()
  try{
   await init(root,c)
   const r=confirmContractReview(editContractReview(filled(c),c,targets,'cat',Object.keys(c.categories)[1]),c,targets);await write(root,r.document.path,'%PDF-test')
   const first=await applyAIRecognitions(root,c,[r],'SCB');expect(first.contractsAdded).toBe(1);expect(first.backup).toBeTruthy()
   let w=await load(await bookBytes(root)),s=w.getWorksheet(tabs[0])!,defs=fields(c)[0]
   for(const [i,f] of defs.entries())expect(s.getCell(2,i+1).text,f.n).toBe(r.contractReview!.values[f.k])
   expect(s.getCell(2,defs.findIndex(f=>f.k==='total')+1).text).toBe('5.194')
   const person=defs.findIndex(f=>f.k==='person')+1;s.getCell(2,person).value='王五';await replace(root,title,await output(w))
   const second=await applyAIRecognitions(root,c,[r],'SCB');expect(second.contractsAdded).toBe(0);expect(second.contractsMerged).toBe(1)
   w=await load(await bookBytes(root));s=w.getWorksheet(tabs[0])!
   expect(s.getCell(2,person).text).toBe('王五');expect(s.getCell(3,1).text).toBe('')
  }finally{await fs.rm(p,{recursive:true,force:true})}
 },30000)
 it('未确认或伪造确认的合同拦截在写入前，发票沿用完整性检查',async()=>{
  const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-contract-review-reject-')),root=local(p),c=sampleConfig()
  try{
   await init(root,c);const before=await bookBytes(root)
   await expect(applyAIRecognitions(root,c,[{...fixture(),status:'ready'}],'SCB')).rejects.toThrow('完整性风险')
   await expect(applyAIRecognitions(root,c,[{...filled(c),status:'ready'}],'SCB')).rejects.toThrow('尚未确认')
   const reviewed=confirmContractReview(filled(c),c,targets)
   reviewed.contractReview!.values.total=''
   await expect(applyAIRecognitions(root,c,[reviewed],'SCB')).rejects.toThrow('合同金额')
   const invoice={...confirmContractReview(filled(c),c,targets),kind:'invoice' as const}
   await expect(applyAIRecognitions(root,c,[invoice],'SCB')).rejects.toThrow('完整性风险')
   expect(await bookBytes(root)).toEqual(before)
  }finally{await fs.rm(p,{recursive:true,force:true})}
 },30000)
 it('旧 HT 目录多文件的已复核结果合并、单位金额一致且去重',async()=>{
  const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-contract-review-group-')),root=local(p),c=sampleConfig()
  try{
   await init(root,c)
   const one=filled(c),two=filled(c)
   for(const [r,name] of [[one,'主合同.pdf'],[two,'补充合同.pdf']] as const){r.document.contractFolder='HT0001';r.document.path='01_项目数据/项目甲/01_合同附件/HT0001/'+name;r.contractReview!.values.contractFile=r.document.path;await write(root,r.document.path,'%PDF-test')}
   const reviewed=[one,two].map(r=>confirmContractReview(r,c,targets))
   const result=await applyAIRecognitions(root,c,reviewed,'SCB');expect(result.contractsAdded).toBe(1)
   const w=await load(await bookBytes(root)),s=w.getWorksheet(tabs[0])!,defs=fields(c)[0]
   expect(s.getCell(2,defs.findIndex(f=>f.k==='total')+1).text).toBe('5.194')
   expect(s.getCell(2,defs.findIndex(f=>f.k==='contractFile')+1).text.split(';')).toHaveLength(2)
  }finally{await fs.rm(p,{recursive:true,force:true})}
 },30000)
})


describe('合同备注200字符限制',()=>{
 it('合并合同说明和多个物资备注后限长，保留原始识别备注',()=>{
  const c=sampleConfig(),r=fixture();r.extracted!.contract!.head.note='合同说明'.repeat(30)
  r.extracted!.contract!.items[0].note='物资说明'.repeat(30)
  const before=JSON.stringify(r.extracted),v=contractReviewValues(r,c,targets)
  expect(v.note).toHaveLength(200);expect(v.note.endsWith('…')).toBe(true)
  expect(JSON.stringify(r.extracted)).toBe(before)
 })
 it.each([199,200])('人工填写 %i 字符可确认复核',length=>{
  const c=sampleConfig(),r=editContractReview(filled(c),c,targets,'note','备'.repeat(length))
  expect(confirmContractReview(r,c,targets).contractReview?.values.note).toHaveLength(length)
 })
 it('人工填写或历史复核备注超限时提示实际字符数，不自动改写',()=>{
  const c=sampleConfig(),r=editContractReview(filled(c),c,targets,'note','备'.repeat(201))
  expect(()=>confirmContractReview(r,c,targets)).toThrow('备注当前为 201 字符')
  expect(contractReviewValues(r,c,targets).note).toHaveLength(201)
  const confirmed=confirmContractReview(filled(c),c,targets);confirmed.contractReview!.values.note='备'.repeat(201)
  expect(()=>confirmedContractValues(confirmed,c,targets)).toThrow('备注当前为 201 字符')
 })
 it('备注首尾空白也计入平台长度上限',()=>{
  const c=sampleConfig(),r=editContractReview(filled(c),c,targets,'note','备'.repeat(200)+' ')
  expect(()=>confirmContractReview(r,c,targets)).toThrow('备注当前为 201 字符')
 })
})
