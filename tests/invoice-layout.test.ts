import {it,expect} from 'vitest'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import {init,dir,write,file,example,bookBytes,applyInvoicePaths,replace,audit,recheck} from '../src/library'
import {scanProjects} from '../src/project'
import {sampleConfig,sampleRows,defaults,units,fields,tabs,demo,dirs,invoiceDirs,projectDataDir,sampleAttachmentPath,blank,title} from '../src/model'
import {template,load,output,readRows} from '../src/excel'
import {normalizeRows,matchingFiles} from '../src/relations'
import {applyAIRecognitions} from '../src/ai-import'
import type {Recognition} from '../src/ai'
import {local} from '../tools/local'
import {flowBook} from '../tools/flow-fixture'
import {PDFDocument} from 'pdf-lib'
import {buildJobs} from '../src/jobs'
const c=sampleConfig(),defs=fields(c),col=(s:number,key:string)=>defs[s].findIndex(f=>f.k===key)+1
const base=projectDataDir+'/实际项目甲'
async function temp(run:(p:string,root:ReturnType<typeof local>)=>Promise<void>){const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-invoice-layout-'));try{const root=local(p);await init(root,c);await run(p,root)}finally{expect(path.dirname(path.resolve(p))).toBe(path.resolve(os.tmpdir()));await fs.rm(p,{recursive:true,force:true})}}
async function populate(root:ReturnType<typeof local>,prefix=base){
 await write(root,prefix+'/01_合同附件/合同A.pdf','%PDF-contract-A')
 await write(root,prefix+'/01_合同附件/合同B.pdf','%PDF-contract-B')
 for(const n of ['01','02'])for(const [i,category] of invoiceDirs.entries())await write(root,prefix+'/02_发票附件/发票_'+n+'/'+category+'/'+(i===0?'同名发票.pdf':i===1?'查验.png':'证明.pdf'),'%PDF-invoice-'+n+'-'+i)
}
function rows(w:Awaited<ReturnType<typeof template>>){const o=blank();readRows(w,c,o);return o}

it('两个样例项目均为扁平合同和逐票三类附件，省去旧 HT 及并列截图证明目录',async()=>temp(async(p)=>{
 for(const project of ['XXX项目1','XXX项目2']){
  const at=path.join(p,demo,project)
  expect((await fs.readdir(at)).sort()).toEqual(['01_合同附件','02_发票附件'])
  expect((await fs.readdir(path.join(at,dirs[0]),{withFileTypes:true})).every(x=>x.isFile())).toBe(true)
  for(const group of await fs.readdir(path.join(at,dirs[1])))expect((await fs.readdir(path.join(at,dirs[1],group))).sort()).toEqual(invoiceDirs)
 }
 expect(await fs.readFile(path.join(p,demo,'附件命名规则.txt'),'utf8')).toContain('合同文件直接放在 01_合同附件 下')
}))

it('首次与再次生成样例的路径一致，且每个示例文件都有对应说明占位文件',async()=>temp(async(_p,root)=>{
 for(const name of [demo+'/业绩申报总表示例.xlsx',await example(root,c)]){
  const w=await load(new Uint8Array(await (await file(root,name)).arrayBuffer()))
  for(const [si,key,category] of [[0,'contractFile',0],[1,'invoiceFile',1],[1,'screenFile',2]] as const){
   for(let row=2;row<=(si===0?3:4);row++){
    const value=w.getWorksheet(tabs[si])!.getCell(row,col(si,key)).text
    expect(value).toBe(sampleAttachmentPath(category,row-1))
    const placeholder=demo+'/'+value.slice((projectDataDir+'/').length)+'.txt'
    expect((await file(root,placeholder)).size).toBeGreaterThan(0)
   }
  }
  const result=rows(w)
  expect(result.issues.map(x=>x.code)).toEqual(['E1000'])
  expect(result.rows[2].map(x=>x.d.ht)).toEqual(['HT0001','HT0001','HT0002'])
 }
}))

it('复制空白项目后无需 HT 目录即可扫描，截图和证明按类别区分，样例始终跳过',async()=>temp(async(p,root)=>{
 await fs.cp(path.join(p,demo,'XXX项目2'),path.join(p,base),{recursive:true})
 await populate(root)
 await write(root,base+'/02_发票附件/发票_01/01_发票附件/不支持.docx','unsupported')
 const scan=await scanProjects(root)
 expect(scan.projects).toEqual([{name:'实际项目甲',path:base,invoiceCount:2,contractCount:2,otherAttachmentCount:4}])
 expect(scan.invoices.every(x=>x.path.includes('/01_发票附件/'))).toBe(true)
 expect(scan.files.filter(x=>x.directory===2)).toHaveLength(2)
 expect(scan.files.filter(x=>x.directory===3)).toHaveLength(2)
 expect(scan.files.every(x=>x.contractFolder==='')).toBe(true)
 expect(scan.unsupported).toEqual([base+'/02_发票附件/发票_01/01_发票附件/不支持.docx'])
}))

it('新结构四类完整路径均可匹配，精确区分同名文件及发票分组',async()=>temp(async(_p,root)=>{
 await populate(root);const scan=await scanProjects(root),paths=scan.files.map(x=>x.path)
 for(let i=0;i<4;i++){
  const item=scan.files.find(x=>x.directory===i)!,key=['contractFile','invoiceFile','screenFile','proofFile'][i]
  expect(matchingFiles(paths,i,{[key]:item.path})).toEqual({files:[item.path],missing:[]})
  const folder=item.path.slice(0,item.path.lastIndexOf('/')+1)
  expect(matchingFiles(paths,i,{[key]:folder}).files).toContain(item.path)
 }
 expect(matchingFiles(paths,1,{invoiceFile:base+'/02_发票附件/发票_01/01_发票附件/同名发票.pdf'}).files).toHaveLength(1)
}))

it('扫描写入发票路径后复读一致，重复写入保持两行，原始附件内容不变',async()=>temp(async(p,root)=>{
 await populate(root);const scan=await scanProjects(root),before=await fs.readFile(path.join(p,scan.invoices[0].path))
 expect(await applyInvoicePaths(root,c,scan.invoices)).toMatchObject({added:2})
 expect(await applyInvoicePaths(root,c,scan.invoices)).toMatchObject({added:0,existing:2})
 const w=await load(await bookBytes(root)),sheet=w.getWorksheet(tabs[1])!
 expect([2,3].map(row=>sheet.getCell(row,col(1,'invoiceFile')).text).sort()).toEqual(scan.invoices.map(x=>x.path).sort())
 expect(await fs.readFile(path.join(p,scan.invoices[0].path))).toEqual(before)
}))

it('同名买方跨项目分别关联合同，新旧目录可同时存在',async()=>{
 const w=await template(c),data=sampleRows(c)
 for(let si=0;si<3;si++)for(let r=0;r<data[si].length;r++)for(let k=0;k<data[si][r].length;k++)w.getWorksheet(tabs[si])!.getCell(r+2,k+1).value=data[si][r][k] as any
 const hs=w.getWorksheet(tabs[0])!,vs=w.getWorksheet(tabs[1])!
 hs.getCell(2,col(0,'contractFile')).value='项目甲/01_合同附件/合同A.pdf'
 hs.getCell(3,col(0,'contractFile')).value='项目乙/01_合同附件/合同B.pdf'
 for(const [r,project] of [[2,'项目甲'],[3,'项目甲'],[4,'项目乙']] as const)vs.getCell(r,col(1,'invoiceFile')).value=project+'/02_发票附件/发票_01/01_发票附件/发票.pdf'
 expect(rows(w).rows[2].map(x=>x.d.ht)).toEqual(['HT0001','HT0001','HT0002'])
 hs.getCell(3,col(0,'contractFile')).value='项目乙/01_合同附件/HT0001/合同B.pdf'
 vs.getCell(4,col(1,'invoiceFile')).value='项目乙/02_发票附件/HT0001/发票.pdf'
 const result=rows(w);expect(result.issues).toEqual([]);expect(result.rows[2].map(x=>x.d.ht)).toEqual(['HT0001','HT0001','HT0002'])
})

it('同项目同买方的多合同保持归属待核对，不会自动合并',async()=>{
 const w=await template(c,true),hs=w.getWorksheet(tabs[0])!,vs=w.getWorksheet(tabs[1])!
 hs.getCell(3,col(0,'owner')).value=hs.getCell(2,col(0,'owner')).value
 vs.getCell(4,col(1,'buyer')).value=hs.getCell(2,col(0,'owner')).value
 const result=rows(w)
 expect(result.issues.filter(x=>x.code==='E6002')).toHaveLength(3)
})

it('同项目多份合同 AI 合并为一行，字段只取一个合同且附件全部保留',async()=>temp(async(_p,root)=>{
 await populate(root);const scan=await scanProjects(root)
 const records:Omit<Recognition,'document'>[]=[]
 const docs=scan.contracts
 for(const [i,document] of docs.entries())records.push({document,kind:'contract',status:'ready',matchedModels:['TARGET-A'],reason:'',extracted:{complete:true,contract:{head:{name:'合同'+i,owner:'业主'+i,ownerType:c.owners[0],signed:'2025-01-01',type:c.types[0],person:'联系人',phone:'010-12345678',note:''},items:[{model:'TARGET-A',qty:String(i+1),unit:'台',totalYuan:String((i+1)*10000),note:''}]}}} as any)
 const first=await applyAIRecognitions(root,c,records as Recognition[],'TARGET-A');expect(first).toMatchObject({contractsAdded:1,contractsMerged:0})
 const second=await applyAIRecognitions(root,c,records as Recognition[],'TARGET-A');expect(second).toMatchObject({contractsAdded:0,contractsMerged:1})
 const w=await load(await bookBytes(root)),sheet=w.getWorksheet(tabs[0])!,contractFiles=sheet.getCell(2,col(0,'contractFile')).text
 expect(sheet.getCell(2,col(0,'name')).text).toBe('合同0')
 expect(sheet.getCell(2,col(0,'qty')).text).toBe('1')
 expect(sheet.getCell(2,col(0,'total')).text).toBe('1')
 expect(contractFiles.split(';').sort()).toEqual(docs.map(x=>x.path).sort())
 expect(matchingFiles(docs.map(x=>x.path),0,{contractFile:contractFiles}).files.sort()).toEqual(docs.map(x=>x.path).sort())
 expect(sheet.getCell(3,col(0,'name')).text).toBe('')
}),30_000)

it('真实 PDF 逐票目录经整表预检和附件复核通过，可构造完整草稿任务',async()=>temp(async(_p,root)=>{
 const qc=defaults(),qdefs=fields(qc),qcol=(s:number,key:string)=>qdefs[s].findIndex(f=>f.k===key)+1
 const w=await flowBook(qc),hs=w.getWorksheet(tabs[0])!,vs=w.getWorksheet(tabs[1])!
 hs.getCell(3,qcol(0,'owner')).value='三江电力乙有限公司';vs.getCell(4,qcol(1,'buyer')).value='三江电力乙有限公司'
 const pdf=async(label:string)=>{const doc=await PDFDocument.create();doc.addPage().drawText(label);return doc.save()}
 for(let n=1;n<=2;n++){const at=sampleAttachmentPath(0,n).replace('XXX项目1','实际项目甲');hs.getCell(n+1,qcol(0,'contractFile')).value=at;await write(root,at,await pdf('contract '+n))}
 for(let n=1;n<=3;n++)for(const [key,category] of [['invoiceFile',1],['screenFile',2]] as const){const at=sampleAttachmentPath(category,n).replace('XXX项目1','实际项目甲').replace('.png','.pdf');vs.getCell(n+1,qcol(1,key)).value=at;await write(root,at,await pdf('invoice '+n+' category '+category))}
 await replace(root,title,await output(w))
 const result=await audit(root,qc)
 expect(result.issues).toEqual([]);expect(result.pass).toBe(true);expect(result.attachments).toHaveLength(8)
 await recheck(root,qc,result)
 const jobs=buildJobs(result,Object.keys(units)[63]);expect(jobs).toHaveLength(2);expect(jobs.map(j=>j.invoices.length)).toEqual([2,1])
 expect(jobs.every(j=>j.files['销售合同附件'].every(p=>p.includes('/01_合同附件/')&&!p.includes('/HT000')))).toBe(true)
}))
