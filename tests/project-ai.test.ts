import {it,expect} from 'vitest'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import {dir,init,bookBytes,replace,write,applyInvoicePaths,cleanupLegacyDirectories} from '../src/library'
import {load,output} from '../src/excel'
import {sampleConfig,fields,tabs,title,dirs,projectDirs,invoiceDirs} from '../src/model'
import {scanProjects,type ProjectDocument} from '../src/project'
import {applyAIRecognitions,previewAIContractNames} from '../src/ai-import'
import type {Recognition} from '../src/ai'
import {listAIModels,recognizeDocuments} from '../src/ai'
import {local} from '../tools/local'

async function buildProject(root:ReturnType<typeof local>,base:string){
 for(const category of dirs)for(const contract of ['HT0001','HT0002'])await dir(root,`${base}/${category}/${contract}`,true)
 for(const [relative,content] of [
  [`${base}/${dirs[0]}/HT0001/合同.pdf`,'%PDF-contract-1'],
  [`${base}/${dirs[0]}/HT0002/合同.pdf`,'%PDF-contract-2'],
  [`${base}/${dirs[1]}/HT0001/FP000001.pdf`,'%PDF-invoice-1'],
  [`${base}/${dirs[1]}/HT0002/FP000002.pdf`,'%PDF-invoice-2'],
  [`${base}/${dirs[1]}/HT0002/不支持.docx`,'unsupported'],
  [`${base}/${dirs[2]}/HT0001/FP000001.png`,'image'],
  [`${base}/${dirs[3]}/HT0001/证明.pdf`,'%PDF-proof'],
 ] as const)await write(root,relative,content)
}

it('扫描项目目录、忽略并列说明文件、回填路径并对重复刷新保持幂等',async()=>{
 const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-project-scan-')),root=local(p),c=sampleConfig()
 try{
  await init(root,c)
  await buildProject(root,'项目甲')
  await fs.writeFile(path.join(p,'附件命名规则.txt'),'说明')
  const scan=await scanProjects(root)
  expect(scan.projects.map(x=>x.path)).toContain('项目甲')
  expect(scan.projects).toHaveLength(1)
  expect(scan.invoices.map(x=>x.name)).toEqual(expect.arrayContaining(['FP000001.pdf','FP000002.pdf']))
  expect(scan.unsupported).toEqual(['项目甲/02_发票附件/HT0002/不支持.docx'])
  expect(scan.files.some(x=>x.name==='FP000001.png'&&x.directory===2)).toBe(true)

  const workbook=await load(await bookBytes(root)),sheet=workbook.getWorksheet(tabs[1])!,defs=fields(c)[1]
  const numberCol=defs.findIndex(f=>f.k==='number')+1
  sheet.getCell(2,numberCol).value='FP000001'
  await replace(root,title,await output(workbook))
  const result=await applyInvoicePaths(root,c,scan.invoices)
  expect(result).toMatchObject({linked:1,added:1,existing:0})
  const refreshed=await load(await bookBytes(root)),invoice=refreshed.getWorksheet(tabs[1])!
  const pathCol=defs.findIndex(f=>f.k==='invoiceFile')+1
  expect(invoice.getCell(2,pathCol).text).toBe('项目甲/02_发票附件/HT0001/FP000001.pdf')
  expect(invoice.getCell(3,pathCol).text).toBe('项目甲/02_发票附件/HT0002/FP000002.pdf')
  expect(await applyInvoicePaths(root,c,scan.invoices)).toMatchObject({added:0,linked:0,existing:2,backup:''})
 }finally{await fs.rm(p,{recursive:true,force:true})}
})

it('AI 仅汇总目标合同型号，导入发票明细并保留人工填写字段，重复导入不重复加行',async()=>{
 const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-ai-import-')),root=local(p),c=sampleConfig()
 try{
  await init(root,c)
  const contractPath=`项目甲/${dirs[0]}/HT0001/合同.pdf`,invoicePath=`项目甲/${dirs[1]}/HT0001/FP000001.pdf`
  await dir(root,`${contractPath.slice(0,contractPath.lastIndexOf('/'))}`,true)
  await dir(root,`${invoicePath.slice(0,invoicePath.lastIndexOf('/'))}`,true)
  for(const filePath of [contractPath,invoicePath]){const folder=await dir(root,filePath.slice(0,filePath.lastIndexOf('/')),true),handle=await folder.getFileHandle(filePath.slice(filePath.lastIndexOf('/')+1),{create:true}),w=await handle.createWritable();await w.write('%PDF-fixture');await w.close()}
  const document=(directory:0|1,filePath:string):ProjectDocument=>({project:'项目甲',projectPath:'项目甲',contractFolder:'HT0001',directory,path:filePath,name:filePath.split('/').at(-1)!,size:12,file:new File(['%PDF-fixture'],filePath.split('/').at(-1)!,{type:'application/pdf'})})
  const records:Recognition[]=[
   {document:document(0,contractPath),kind:'contract',status:'ready',reason:'核对后导入',matchedCount:1,totalCount:2,matchedModels:['TARGET-A'],extracted:{complete:true,contract:{head:{name:'项目甲采购合同',owner:'业主甲',ownerType:c.owners[0],signed:'2025-01-06',type:c.types[0],person:'联系人',phone:'010-12345678',note:'合同备注'},items:[{model:'TARGET-A',qty:'2',unit:'台',totalYuan:'10000',note:'命中型号'},{model:'OTHER-B',qty:'9',unit:'台',totalYuan:'90000',note:'排除型号'}]}}},
   {document:document(1,invoicePath),kind:'invoice',status:'ready',reason:'核对后导入',matchedCount:1,totalCount:1,matchedModels:['TARGET-A'],extracted:{complete:true,invoice:{head:{invoiceType:c.dictionaries.invoiceTypes[0],code:'001122',number:'FP000001',date:'2025-02-01',net:'1000',gross:'1130',buyer:'业主甲',seller:'供应商甲'},items:[{goods:'开关设备',model:'TARGET-A',unit:'台',qty:'1',price:'1000',net:'1000',rate:'13%',tax:'130',gross:'1130',tags:{电压等级:'10kV'}}]}}}
  ]
  const first=await applyAIRecognitions(root,c,records,'TARGET-A')
  expect(first).toMatchObject({contractsAdded:1,invoicesAdded:1,detailsAdded:1})
  let workbook=await load(await bookBytes(root)),contract=workbook.getWorksheet(tabs[0])!,invoice=workbook.getWorksheet(tabs[1])!,detail=workbook.getWorksheet(tabs[2])!
  const cf=fields(c)[0],inf=fields(c)[1],df=fields(c)[2]
  expect(contract.getCell(2,cf.findIndex(f=>f.k==='model')+1).text).toBe('TARGET-A')
  expect(contract.getCell(2,cf.findIndex(f=>f.k==='qty')+1).text).toBe('2')
  expect(contract.getCell(2,cf.findIndex(f=>f.k==='total')+1).text).toBe('1')
  expect(invoice.getCell(2,inf.findIndex(f=>f.k==='number')+1).text).toBe('FP000001')
  expect(detail.getCell(2,df.findIndex(f=>f.k==='invoiceNumber')+1).text).toBe('FP000001')
  expect(detail.getCell(2,df.findIndex(f=>f.k==='spec')+1).text).toBe('TARGET-A')
  expect(detail.getCell(3,df.findIndex(f=>f.k==='spec')+1).text).toBe('')

  contract.getCell(2,cf.findIndex(f=>f.k==='owner')+1).value='人工核对业主'
  detail.getCell(2,df.findIndex(f=>f.k==='goods')+1).value='人工核对名称'
  await replace(root,title,await output(workbook))
  const second=await applyAIRecognitions(root,c,records,'TARGET-A')
  expect(second).toMatchObject({contractsAdded:0,contractsMerged:1,invoicesAdded:0,invoicesMerged:1,detailsAdded:0})
  workbook=await load(await bookBytes(root));contract=workbook.getWorksheet(tabs[0])!;invoice=workbook.getWorksheet(tabs[1])!;detail=workbook.getWorksheet(tabs[2])!
  expect(contract.getCell(2,cf.findIndex(f=>f.k==='owner')+1).text).toBe('人工核对业主')
  expect(detail.getCell(2,df.findIndex(f=>f.k==='goods')+1).text).toBe('人工核对名称')
  expect(invoice.getCell(3,inf.findIndex(f=>f.k==='number')+1).text).toBe('')
 }finally{await fs.rm(p,{recursive:true,force:true})}
},30_000)

it('AI 导入预览并自动编号同名合同，跳过已占用序号并在写入前复核预览',async()=>{
 const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-ai-duplicate-names-')),root=local(p),c=sampleConfig(),name='电力设备买卖合同书'
 try{
  await init(root,c)
  const workbook=await load(await bookBytes(root)),sheet=workbook.getWorksheet(tabs[0])!,defs=fields(c)[0],nameCol=defs.findIndex(f=>f.k==='name')+1
  sheet.getCell(2,nameCol).value=name;sheet.getCell(3,nameCol).value=name+'_01'
  await replace(root,title,await output(workbook))
  const docs:ProjectDocument[]=[]
  for(const [project,ht] of [['项目甲','HT0001'],['项目乙','HT0002']] as const){
   const filePath=`${project}/${dirs[0]}/${ht}/合同.pdf`;await write(root,filePath,'%PDF-fixture')
   docs.push({project,projectPath:project,contractFolder:ht,directory:0,path:filePath,name:'合同.pdf',size:12,file:new File(['%PDF-fixture'],'合同.pdf',{type:'application/pdf'})})
  }
  const records:Recognition[]=docs.map(document=>({document,kind:'contract',status:'ready',reason:'复核通过',matchedCount:1,totalCount:1,matchedModels:['TARGET-A'],extracted:{complete:true,contract:{head:{name,owner:'业主甲',ownerType:c.owners[0],signed:'2025-01-06',type:c.types[0],person:'联系人',phone:'010-12345678',note:''},items:[{model:'TARGET-A',qty:'1',unit:'台',totalYuan:'10000',note:''}]}}}))
  await expect(previewAIContractNames(root,c,records,'TARGET-A',{autoRenameDuplicates:false,duplicateNamePosition:'suffix'})).rejects.toThrow('请开启 AI 自动编号')
  const preview=await previewAIContractNames(root,c,records,'TARGET-A',{autoRenameDuplicates:true,duplicateNamePosition:'suffix'})
  expect(preview.renamedContracts).toEqual([{from:name,to:name+'_02'},{from:name,to:name+'_03'}])
  const result=await applyAIRecognitions(root,c,records,'TARGET-A',{autoRenameDuplicates:true,duplicateNamePosition:'suffix',expectedNameChanges:preview.renamedContracts})
  expect(result.renamedContracts).toEqual(preview.renamedContracts)
  const saved=await load(await bookBytes(root)),savedSheet=saved.getWorksheet(tabs[0])!
  const names=Array.from({length:savedSheet.actualRowCount-1},(_,i)=>String(savedSheet.getCell(i+2,nameCol).text||'').trim()).filter(Boolean)
  expect(names).toEqual([name,name+'_01',name+'_02',name+'_03'])
  expect(new Set(names.map(x=>x.normalize('NFKC'))).size).toBe(names.length)
 }finally{await fs.rm(p,{recursive:true,force:true})}
},30_000)

it('DeepSeek 模型列表与发票 OCR 抽取请求可由本地响应复现',async()=>{
 const c=sampleConfig(),requests:{url:string;init?:RequestInit}[]=[]
 const response=(body:unknown)=>new Response(JSON.stringify(body),{status:200,headers:{'Content-Type':'application/json'}})
 const fetcher=async(input:RequestInfo|URL,init?:RequestInit)=>{
  const url=String(input);requests.push({url,init})
  if(url.endsWith('/models'))return response({data:[{id:'deepseek-chat'},{id:'deepseek-flash'}]})
  if(url.endsWith('/v1/tools/ocr'))return response({pages:[{text:'本地票据夹具 OCR 文本',finish_reason:'stop'}]})
  if(url.endsWith('/chat/completions'))return response({choices:[{finish_reason:'stop',message:{content:JSON.stringify({complete:true,invoice:{head:{invoiceType:c.dictionaries.invoiceTypes[0],code:'',number:'FP000009',date:'2025-02-01',net:'100',gross:'113',buyer:'业主甲',seller:'供应商甲'},items:[{goods:'设备',model:'TARGET-A',unit:'台',qty:'1',price:'100',net:'100',rate:'13%',tax:'13',gross:'113',tags:{}}]}})}}]})
  throw Error('unexpected URL '+url)
 }
 expect(await listAIModels('fixture-key',fetcher)).toEqual(['deepseek-chat','deepseek-flash'])
 const doc:ProjectDocument={project:'项目甲',projectPath:'项目甲',contractFolder:'HT0001',directory:1,path:'项目甲/02_发票附件/HT0001/FP000009.pdf',name:'FP000009.pdf',size:3,file:new File(['pdf'],'FP000009.pdf',{type:'application/pdf'})}
 const results=await recognizeDocuments([doc],{apiKey:'fixture-key',model:'deepseek-flash'},c,['TARGET-A'],()=>{},fetcher)
 expect(results[0]).toMatchObject({kind:'invoice',status:'ready',matchedModels:['TARGET-A']})
 expect(requests.some(x=>x.url.endsWith('/v1/tools/ocr'))).toBe(true)
 const chat=JSON.parse(String(requests.find(x=>x.url.endsWith('/chat/completions'))?.init?.body))
 expect(chat).toMatchObject({model:'deepseek-flash',response_format:{type:'json_object'}})
 expect(chat.messages[1].content).toContain('TARGET-A')
})



it('新资料库只创建项目样例与输出目录，根目录不创建四类附件目录',async()=>{
 const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-project-layout-')),root=local(p)
 try{
  await init(root,sampleConfig())
  for(const name of dirs)await expect(fs.stat(path.join(p,name))).rejects.toMatchObject({code:'ENOENT'})
  for(const name of ['02_录入结果','03_运行日志','04_备份'])expect((await fs.stat(path.join(p,name))).isDirectory()).toBe(true)
  for(const name of ['05_录入结果','06_运行日志','07_备份'])await expect(fs.stat(path.join(p,name))).rejects.toMatchObject({code:'ENOENT'})
  for(const project of ['XXX项目1','XXX项目2']){for(const name of projectDirs)expect((await fs.stat(path.join(p,'00_填写样例（仅供参考）',project,name))).isDirectory()).toBe(true);for(const name of invoiceDirs)expect((await fs.stat(path.join(p,'00_填写样例（仅供参考）',project,dirs[1],'发票_01',name))).isDirectory()).toBe(true)}
  expect((await scanProjects(root)).projects).toEqual([])
  expect(await fs.readFile(path.join(p,'资料填写说明.txt'),'utf8')).toContain('粘贴到资料库根目录的 01_项目数据 内')
 }finally{await fs.rm(p,{recursive:true,force:true})}
})

it('清理仅删除根目录完全空置的旧目录，保留文件、子目录、项目材料和输出目录',async()=>{
 const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-empty-cleanup-')),root=local(p)
 try{
  await init(root,sampleConfig())
  for(const name of dirs)await dir(root,name,true)
  await write(root,dirs[1]+'/发票.pdf','keep-original')
  await dir(root,dirs[2]+'/HT0001',true)
  await write(root,'项目甲/'+dirs[0]+'/HT0001/合同.pdf','keep-project')
  const original=await bookBytes(root)
  expect(await cleanupLegacyDirectories(root)).toEqual({removed:[dirs[0],dirs[3]],retained:[dirs[1],dirs[2]],errors:[]})
  expect(await fs.readFile(path.join(p,dirs[1],'发票.pdf'),'utf8')).toBe('keep-original')
  expect(await fs.readFile(path.join(p,'项目甲',dirs[0],'HT0001','合同.pdf'),'utf8')).toBe('keep-project')
  expect((await fs.stat(path.join(p,dirs[2],'HT0001'))).isDirectory()).toBe(true)
  expect(Buffer.compare(original,await bookBytes(root))).toBe(0)
  for(const name of ['02_录入结果','03_运行日志','04_备份'])expect((await fs.stat(path.join(p,name))).isDirectory()).toBe(true)
  expect(await cleanupLegacyDirectories(root)).toEqual({removed:[],retained:[dirs[1],dirs[2]],errors:[]})
 }finally{await fs.rm(p,{recursive:true,force:true})}
})

it('空目录检查后新增文件时非递归删除保留新增材料并返回清理错误',async()=>{
 const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-cleanup-race-')),root=local(p)
 try{
  await dir(root,dirs[0],true)
  const remove=root.removeEntry.bind(root)
  root.removeEntry=async name=>{await fs.writeFile(path.join(p,name,'刚放入的合同.pdf'),'keep-new');await remove(name)}
  const result=await cleanupLegacyDirectories(root)
  expect(result.removed).toEqual([])
  expect(result.errors).toHaveLength(1)
  expect(await fs.readFile(path.join(p,dirs[0],'刚放入的合同.pdf'),'utf8')).toBe('keep-new')
 }finally{await fs.rm(p,{recursive:true,force:true})}
})


it('扫描同时跳过新旧输出目录，实际项目内部的附件序号保持不变',async()=>{
 const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-output-numbering-')),root=local(p)
 try{
  await init(root,sampleConfig())
  for(const name of ['02_录入结果','03_运行日志','04_备份','05_录入结果','06_运行日志','07_备份'])await buildProject(root,name+'/项目副本')
  await buildProject(root,'实际项目甲')
  const result=await scanProjects(root)
  expect(result.projects.map(x=>x.path)).toEqual(['实际项目甲'])
  expect(result.contracts[0].path).toContain('实际项目甲/01_合同附件/')
  expect(result.invoices[0].path).toContain('实际项目甲/02_发票附件/')
 }finally{await fs.rm(p,{recursive:true,force:true})}
})


it('AI导入票面发票名称、完整单价并自动关联同票截图，未选票据不新增',async()=>{
 const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-ai-invoice-review-')),root=local(p)
 const {defaults}=await import('../src/model'),c=defaults()
 try{
  await init(root,c)
  for(const project of ['项目甲','项目乙'])for(const folder of projectDirs)await dir(root,`01_项目数据/${project}/${folder}`,true)
  const b='01_项目数据/项目甲/02_发票附件/发票_01',invoicePath=b+'/01_发票附件/原票.pdf',screen=b+'/02_发票查验截图/微信截图.png'
  for(const file of [invoicePath,screen,'01_项目数据/项目乙/02_发票附件/发票_01/01_发票附件/未选原票.pdf'])await write(root,file,'%PDF-fixture')
  const document=(await scanProjects(root)).invoices.find(x=>x.path===invoicePath)!
  const records:Recognition[]=[{document,kind:'invoice',status:'ready',reason:'复核',matchedCount:1,totalCount:1,matchedModels:['TARGET-A'],extracted:{complete:true,invoice:{head:{invoiceType:'电子发票（增值税专用发票）',code:'',number:'24532000000014910660',date:'2024-03-13',net:'45964.60',gross:'51940',buyer:'业主甲',seller:'供应商甲'},items:[{goods:'变压器',model:'TARGET-A',unit:'台',qty:'1',price:'45964.601769911504',net:'45964.60',rate:'13%',tax:'5975.40',gross:'51940',tags:{}}]}}}]
  expect(await applyAIRecognitions(root,c,records,'TARGET-A')).toMatchObject({invoicesAdded:1,detailsAdded:1})
  const w=await load(await bookBytes(root)),s=w.getWorksheet(tabs[1])!,d=w.getWorksheet(tabs[2])!
  expect(s.getCell('A2').text).toBe(c.dictionaries.invoiceTypes[1]);expect(s.getCell('K2').text).toBe(screen)
  expect(s.getCell('C2').value).toBe('24532000000014910660');expect(d.getCell('F2').value).toBe(45964.6018);expect(String(d.getCell('F2').value).split('.')[1]?.length||0).toBeLessThanOrEqual(4)
  expect(s.getCell('K3').text).toBe('');expect(w.getWorksheet(tabs[0])!.getCell('L2').text).toBe('')
  expect(await applyAIRecognitions(root,c,records,'TARGET-A')).toMatchObject({invoicesAdded:0,detailsAdded:0})
  expect((await load(await bookBytes(root))).getWorksheet(tabs[2])!.getCell('F2').value).toBe(45964.6018)
 }finally{await fs.rm(p,{recursive:true,force:true})}
},30_000)


it('继续导入待复核记录时保留已识别字段并将缺失字段留空',async()=>{
 const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-ai-partial-import-')),root=local(p),c=sampleConfig()
 try{
  await init(root,c)
  const contractPath=`项目甲/${dirs[0]}/HT0003/合同.pdf`,invoicePath=`项目甲/${dirs[1]}/HT0003/FP000003.pdf`
  for(const filePath of [contractPath,invoicePath]){
   const folder=await dir(root,filePath.slice(0,filePath.lastIndexOf('/')),true),handle=await folder.getFileHandle(filePath.slice(filePath.lastIndexOf('/')+1),{create:true}),w=await handle.createWritable();await w.write('%PDF-partial');await w.close()
  }
  const document=(directory:0|1,filePath:string):ProjectDocument=>({project:'项目甲',projectPath:'项目甲',contractFolder:'HT0003',directory,path:filePath,name:filePath.split('/').at(-1)!,size:12,file:new File(['%PDF-partial'],filePath.split('/').at(-1)!,{type:'application/pdf'})})
  const records:Recognition[]=[
   {document:document(0,contractPath),kind:'contract',status:'review',reason:'待补全',matchedCount:1,totalCount:1,matchedModels:['TARGET-A'],qualityIssues:['字段缺失'],extracted:{complete:false,contract:{head:{name:'待复核合同',owner:'',ownerType:'',signed:'',type:'',person:'',phone:'',note:''},items:[{model:'TARGET-A',qty:'',unit:'台',totalYuan:'',note:'已识别备注'}]}}},
   {document:document(1,invoicePath),kind:'invoice',status:'review',reason:'待补全',matchedCount:1,totalCount:1,matchedModels:['TARGET-A'],qualityIssues:['字段缺失'],extracted:{complete:false,invoice:{head:{invoiceType:c.dictionaries.invoiceTypes[0],code:'',number:'FP000003',date:'',net:'',gross:'',buyer:'',seller:''},items:[{goods:'开关设备',model:'TARGET-A',unit:'台',qty:'',price:'',net:'',rate:'13%',tax:'',gross:'',tags:{}}]}}}
  ]
  const result=await applyAIRecognitions(root,c,records,'TARGET-A')
  expect(result).toMatchObject({contractsAdded:1,invoicesAdded:1,detailsAdded:1})
  const workbook=await load(await bookBytes(root)),contract=workbook.getWorksheet(tabs[0])!,invoice=workbook.getWorksheet(tabs[1])!,detail=workbook.getWorksheet(tabs[2])!,cf=fields(c)[0],inf=fields(c)[1],df=fields(c)[2]
  expect(contract.getCell(2,cf.findIndex(f=>f.k==='name')+1).text).toBe('待复核合同')
  expect(contract.getCell(2,cf.findIndex(f=>f.k==='qty')+1).text).toBe('')
  expect(contract.getCell(2,cf.findIndex(f=>f.k==='total')+1).text).toBe('')
  expect(invoice.getCell(2,inf.findIndex(f=>f.k==='number')+1).text).toBe('FP000003')
  expect(detail.getCell(2,df.findIndex(f=>f.k==='invoiceNumber')+1).text).toBe('FP000003')
  expect(detail.getCell(2,df.findIndex(f=>f.k==='goods')+1).text).toBe('开关设备')
  expect(detail.getCell(2,df.findIndex(f=>f.k==='qty')+1).text).toBe('')
  expect(detail.getCell(2,df.findIndex(f=>f.k==='rate')+1).text).toBe('13%')
 }finally{await fs.rm(p,{recursive:true,force:true})}
},30000)
