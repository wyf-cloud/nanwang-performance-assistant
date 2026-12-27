import {it,expect} from 'vitest'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import {PDFDocument} from 'pdf-lib'
import {init,dir,write,replace,bookBytes,file,applyInvoicePaths,syncProjectPaths,audit,example} from '../src/library'
import {load,output} from '../src/excel'
import {sampleConfig,sampleRows,fields,tabs,title,demo,dirs,projectDataDir} from '../src/model'
import {scanProjects} from '../src/project'
import {applyAIRecognitions} from '../src/ai-import'
import type {Recognition} from '../src/ai'
import {local} from '../tools/local'

const c=sampleConfig(),defs=fields(c)
const col=(sheet:number,key:string)=>defs[sheet].findIndex(f=>f.k===key)+1
const base=(name='项目甲')=>projectDataDir+'/'+name
async function project(root:ReturnType<typeof local>,name='项目甲'){
 const p=base(name)
 for(const category of dirs)await dir(root,p+'/'+category+'/HT0001',true)
 for(const [i,name] of ['合同.pdf','FP000001.pdf','FP000001.pdf','证明.pdf'].entries())await write(root,p+'/'+dirs[i]+'/HT0001/'+name,'%PDF-fixture-'+name)
 return p
}
async function temporary(run:(p:string,root:ReturnType<typeof local>)=>Promise<void>){const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-project-container-'));try{const root=local(p);await init(root,c);await run(p,root)}finally{await fs.rm(p,{recursive:true,force:true})}}
function oldPaths(w:Awaited<ReturnType<typeof load>>,name='项目甲'){
 w.getWorksheet(tabs[0])!.getCell(2,col(0,'contractFile')).value=name+'/'+dirs[0]+'/HT0001/'
 for(const [key,i,filename] of [['invoiceFile',1,'FP000001.pdf'],['screenFile',2,'FP000001.pdf'],['proofFile',3,'证明.pdf']] as const)w.getWorksheet(tabs[1])!.getCell(2,col(1,key)).value=name+'/'+dirs[i]+'/HT0001/'+filename
}

it('新库创建 01_项目数据 与连续输出目录，首次及再次生成样例均使用新路径',async()=>temporary(async(p,root)=>{
 for(const name of [projectDataDir,'02_录入结果','03_运行日志','04_备份'])expect((await fs.stat(path.join(p,name))).isDirectory()).toBe(true)
 for(const name of ['01_录入结果','02_运行日志','03_备份'])await expect(fs.stat(path.join(p,name))).rejects.toMatchObject({code:'ENOENT'})
 for(const filename of [demo+'/业绩申报总表示例.xlsx',await example(root,c)]){
  const w=await load(new Uint8Array(await (await file(root,filename)).arrayBuffer()))
  for(const [s,key] of [[0,'contractFile'],[1,'invoiceFile'],[1,'screenFile']] as const){const sheet=w.getWorksheet(tabs[s])!;for(let row=2;row<=(s===0?3:4);row++)expect(sheet.getCell(row,col(s,key)).text).toMatch(/^01_项目数据\/XXX项目1\//)}
  expect(w.getWorksheet('填写说明')!.getCell('B7').text).toContain('01_项目数据/项目名称/')
 }
 expect((await scanProjects(root)).projects).toEqual([])
}))

it('同步已移动项目的四类路径及多附件，保留业务字段、原表备份并支持重复同步',async()=>temporary(async(p,root)=>{
 await project(root)
 await write(root,base()+'/'+dirs[0]+'/HT0001/附件.pdf','%PDF-attachment')
 const w=await load(await bookBytes(root));oldPaths(w)
 w.getWorksheet(tabs[0])!.getCell(2,col(0,'contractFile')).value='项目甲/01_合同附件/HT0001/合同.pdf；项目甲\\01_合同附件\\HT0001\\附件.pdf'
 w.getWorksheet(tabs[0])!.getCell('A2').value='人工合同名称'
 w.getWorksheet(tabs[1])!.getCell(2,col(1,'number')).value='00001234567890123456'
 w.getWorksheet(tabs[2])!.getCell('A2').value='人工物资名称'
 await replace(root,title,await output(w));const original=await bookBytes(root)
 const first=await syncProjectPaths(root,c)
 expect(first).toMatchObject({updated:4,updatedPaths:5});expect(first.backup).toMatch(/^04_备份\//)
 expect(Buffer.from(await (await file(root,first.backup)).arrayBuffer()).equals(Buffer.from(original))).toBe(true)
 const updated=await load(await bookBytes(root))
 expect(updated.getWorksheet(tabs[0])!.getCell(2,col(0,'contractFile')).text).toBe(base()+'/01_合同附件/HT0001/合同.pdf；'+base()+'/01_合同附件/HT0001/附件.pdf')
 for(const key of ['invoiceFile','screenFile','proofFile'])expect(updated.getWorksheet(tabs[1])!.getCell(2,col(1,key)).text).toMatch(/^01_项目数据\/项目甲\//)
 expect(updated.getWorksheet(tabs[0])!.getCell('A2').text).toBe('人工合同名称')
 expect(updated.getWorksheet(tabs[1])!.getCell(2,col(1,'number')).text).toBe('00001234567890123456')
 expect(updated.getWorksheet(tabs[2])!.getCell('A2').text).toBe('人工物资名称')
 expect(await syncProjectPaths(root,c)).toMatchObject({updated:0,updatedPaths:0,backup:''})
}))

it('原项目仍在原位或新位置缺少附件时保留原路径，不猜测迁移目标',async()=>temporary(async(_p,root)=>{
 await project(root);await dir(root,'项目甲',true)
 let w=await load(await bookBytes(root));oldPaths(w);await replace(root,title,await output(w));let original=await bookBytes(root)
 const first=await syncProjectPaths(root,c);expect(first.updated).toBe(1);expect(first.updatedPaths).toBe(1);expect(first.backup).toMatch(/^04_备份\//);expect(Buffer.from(await bookBytes(root)).equals(Buffer.from(original))).toBe(false)
 await project(root,'项目乙');w=await load(await bookBytes(root));w.getWorksheet(tabs[0])!.getCell(3,col(0,'contractFile')).value='项目乙/01_合同附件/HT0001/不存在.pdf';await replace(root,title,await output(w));original=await bookBytes(root)
 const result=await syncProjectPaths(root,c);expect(result.addedContracts).toBeGreaterThan(0);expect(result.addedInvoices).toBeGreaterThan(0)
 const checked=await load(await bookBytes(root));expect(checked.getWorksheet(tabs[0])!.getCell(3,col(0,'contractFile')).text).toBe('项目乙/01_合同附件/HT0001/不存在.pdf')
}))

it('刷新发票路径先同步已移动项目四类路径，已有发票不重复追加',async()=>temporary(async(_p,root)=>{
 await project(root);const w=await load(await bookBytes(root));oldPaths(w);await replace(root,title,await output(w))
 const docs=(await scanProjects(root)).invoices
 expect(await applyInvoicePaths(root,c,docs)).toMatchObject({updated:4,added:0,linked:0,existing:1})
 const updated=await load(await bookBytes(root));expect(updated.getWorksheet(tabs[1])!.getCell(3,col(1,'invoiceFile')).text).toBe('')
 expect(await applyInvoicePaths(root,c,docs)).toMatchObject({updated:0,added:0,linked:0,existing:1,backup:''})
}))

it('两个项目复用 HT0001 和同名发票时按完整项目路径扫描及回填',async()=>temporary(async(_p,root)=>{
 await project(root);await project(root,'项目乙')
 const scan=await scanProjects(root)
 expect(scan.projects.map(x=>x.path)).toEqual([base(),base('项目乙')])
 expect(await applyInvoicePaths(root,c,scan.invoices)).toMatchObject({added:2,linked:0,existing:0})
 const w=await load(await bookBytes(root));expect([2,3].map(row=>w.getWorksheet(tabs[1])!.getCell(row,col(1,'invoiceFile')).text)).toEqual(scan.invoices.map(x=>x.path))
 expect(await applyInvoicePaths(root,c,scan.invoices)).toMatchObject({added:0,existing:2,backup:''})
}))

it('新层级完整 PDF 资料可预检，通过项目和 HT 编号关联合同、发票及物资明细',async()=>temporary(async(_p,root)=>{
 const w=await load(await bookBytes(root));sampleRows(c,true).forEach((rows,s)=>rows.forEach((values,r)=>values.forEach((v,k)=>{if(v!==null)w.getWorksheet(tabs[s])!.getCell(r+2,k+1).value=typeof v==='string'?v.replaceAll('示例','三江'):v})))
 for(const name of ['项目甲','项目乙'])for(const category of dirs)await dir(root,base(name)+'/'+category+'/HT0001',true)
 const pdf=async(text:string)=>{const doc=await PDFDocument.create();doc.addPage().drawText(text);return doc.save()}
 for(const [row,name] of [[2,'项目甲'],[3,'项目乙']] as const){w.getWorksheet(tabs[0])!.getCell(row,col(0,'contractFile')).value=base(name)+'/01_合同附件/HT0001/';await write(root,base(name)+'/01_合同附件/HT0001/合同.pdf',await pdf('contract '+row))}
 for(const row of [2,3,4]){const p=base(row===4?'项目乙':'项目甲'),stem='FP00000'+(row-1);for(const [key,i] of [['invoiceFile',1],['screenFile',2]] as const){const relative=p+'/'+dirs[i]+'/HT0001/'+stem+'.pdf';w.getWorksheet(tabs[1])!.getCell(row,col(1,key)).value=relative;await write(root,relative,await pdf(key+row))}}
 await replace(root,title,await output(w))
 const result=await audit(root,{...c,supplier:'三江电气有限公司'})
 expect(result.issues).toEqual([]);expect(result.pass).toBe(true);expect(result.attachments).toHaveLength(8)
 expect(result.rows[2].map(r=>r.d.ht)).toEqual(['HT0001','HT0001','HT0002'])
 expect(result.rows[3].map(r=>r.d.fp)).toEqual(['FP000001','FP000001','FP000002','FP000003'])
 expect(result.rows[4].map(r=>r.d.yj)).toEqual(['YJ0001','YJ0001','YJ0001','YJ0002'])
}),20000)

it('AI 导入前同步旧路径，同名合同和发票在两个项目中分别关联，重复导入保留人工数据',async()=>temporary(async(_p,root)=>{
 await project(root);await project(root,'项目乙')
 const w=await load(await bookBytes(root));for(const [row,name] of [[2,'项目甲'],[3,'项目乙']] as const){w.getWorksheet(tabs[0])!.getCell(row,col(0,'contractFile')).value=name+'/01_合同附件/HT0001/';w.getWorksheet(tabs[0])!.getCell(row,col(0,'owner')).value='人工业主'+name}
 await replace(root,title,await output(w))
 const scan=await scanProjects(root),records:Recognition[]=[]
 for(const [index,name] of ['项目甲','项目乙'].entries()){
  const contract=scan.contracts.find(x=>x.project===name)!,invoice=scan.invoices.find(x=>x.project===name)!
  records.push({document:contract,kind:'contract',status:'ready',reason:'测试',matchedCount:1,totalCount:1,matchedModels:['TARGET-A'],extracted:{complete:true,contract:{head:{name:name+'采购合同',owner:'人工业主'+name,ownerType:c.owners[0],signed:'2025-01-06',type:c.types[0],person:'联系人',phone:'010-12345678',note:''},items:[{model:'TARGET-A',qty:'1',unit:'台',totalYuan:'113',note:''}]}}})
  records.push({document:invoice,kind:'invoice',status:'ready',reason:'测试',matchedCount:1,totalCount:1,matchedModels:['TARGET-A'],extracted:{complete:true,invoice:{head:{invoiceType:c.dictionaries.invoiceTypes[0],code:'',number:'0000000000000000000'+(index+1),date:'2025-02-01',net:'100',gross:'113',buyer:'人工业主'+name,seller:'供应商甲'},items:[{goods:'设备',model:'TARGET-A',unit:'台',qty:'1',price:'100',net:'100',rate:'13%',tax:'13',gross:'113',tags:{}}]}}})
 }
 expect(await applyAIRecognitions(root,c,records,'TARGET-A')).toMatchObject({updated:2,contractsAdded:0,contractsMerged:2,invoicesAdded:2,detailsAdded:2})
 const imported=await load(await bookBytes(root));expect(imported.getWorksheet(tabs[0])!.getCell(4,col(0,'contractFile')).text).toBe('')
 expect([2,3].map(row=>imported.getWorksheet(tabs[0])!.getCell(row,col(0,'owner')).text)).toEqual(['人工业主项目甲','人工业主项目乙'])
 expect(await applyAIRecognitions(root,c,records,'TARGET-A')).toMatchObject({updated:0,contractsAdded:0,contractsMerged:2,invoicesAdded:0,invoicesMerged:2,detailsAdded:0})
}),20000)
