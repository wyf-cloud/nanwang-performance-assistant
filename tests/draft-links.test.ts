import {expect,it} from 'vitest'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {flowFixture} from '../tools/flow-fixture'
import {audit,bookBytes,replace} from '../src/library'
import {load,log,output,report} from '../src/excel'
import {assertDraftQueue,bindPreparedJobs,buildDraftJobs} from '../src/jobs'
import {resolveDraftLinks} from '../src/draft-links'
import {tabs,title} from '../src/model'

it('预检一次生成清单；连接、重连和队列核对不读原始表或附件，也不修改预检快照',async()=>{
 const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-prepared-'))
 try{
  const {root,c}=await flowFixture(p),o=structuredClone(await audit(root,c))
  expect(o.pass).toBe(true)
  expect(o.preparedJobs).toHaveLength(2)
  const original=structuredClone(o.preparedJobs!)
  for(const key of ['rows','attachments','issues'])Object.defineProperty(o,key,{get(){throw Error('重复读取了 '+key)}})
  const first=bindPreparedJobs(o.preparedJobs!,'品类一')
  const second=bindPreparedJobs(o.preparedJobs!,'品类二')
  expect(first.map(j=>j.category)).toEqual(['品类一','品类一'])
  expect(second.map(j=>j.category)).toEqual(['品类二','品类二'])
  expect(assertDraftQueue(o,'品类二',[second[0]])).toEqual(second)
  first[0].invoices[0].files['发票附件'].length=0
  expect(()=>assertDraftQueue(o,'品类一',first)).toThrow(/队列/)
  expect(o.preparedJobs).toEqual(original)
  expect(second[0].invoices[0].files['发票附件']).toHaveLength(1)
 }finally{await fs.rm(p,{recursive:true,force:true})}
})

it('备注超长、金额缺失和税率转换失败都在整表预检定位，失败时不生成清单',async()=>{
 const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-preflight-fields-'))
 try{
  const {root,c}=await flowFixture(p),w=await load(await bookBytes(root))
  w.getWorksheet(tabs[0])!.getCell('M2').value='备'.repeat(201)
  w.getWorksheet(tabs[0])!.getCell('E3').value=null
  w.getWorksheet(tabs[2])!.getCell('H2').value='13错误'
  await replace(root,title,await output(w))
  const result=await audit(root,c)
  expect(result.pass).toBe(false)
  expect(result.preparedJobs).toBeUndefined()
  expect(result.issues.map(i=>i.cell).sort()).toEqual(['E3','H2','M2'])
  expect(result.issues.find(i=>i.cell==='M2')?.why).toContain('201')
 }finally{await fs.rm(p,{recursive:true,force:true})}
})

it('一次定位多路径中缺失的合同附件、发票及截图；报告、批注、独立重建清单一致，补齐后恢复',async()=>{
 const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-links-'))
 try{
  const {root,c}=await flowFixture(p),w=await load(await bookBytes(root))
  const invoice=w.getWorksheet(tabs[1])!,number=invoice.getCell('C2').text
  const contract='01_合同附件/HT0001/缺页.pdf',file='02_发票附件/HT0001/补充.pdf'
  const screen='03_发票查验截图/HT0001/'+number+'.png'
  w.getWorksheet(tabs[0])!.getCell('L2').value='HT0001/合同.pdf；'+contract
  invoice.getCell('J2').value+=';'+file
  invoice.getCell('K2').value=screen
  await replace(root,title,await output(w))
  const broken=await audit(root,c)
  expect(broken.pass).toBe(false)
  expect(broken.issues).toHaveLength(3)
  for(const [cell,field,missing] of [['L2','销售合同附件',contract],['J2','发票附件',file],['K2','查验结果截图',screen]]){
   const issue=broken.issues.find(x=>x.cell===cell)!
   expect(issue).toMatchObject({code:'E5001',field,context:{yj:'YJ0001',name:'三江项目1采购合同',path:missing}})
   if(cell!=='L2')expect(issue.context.number).toBe(number)
  }
  const sheet=(await load(await report(broken))).getWorksheet('附件检查结果')!
  const row=sheet.getRows(2,3)!.find(r=>r.getCell(6).text==='K2')!
  expect(row.getCell(19).text).toBe(number)
  expect(row.getCell(20).text).toBe(screen)
  expect(log(broken)).not.toContain(number)
  expect(log(broken)).toContain('***'+number.slice(-4))
  const marked=(await load(await bookBytes(root))).getWorksheet(tabs[1])!.getCell('K2')
  expect(String(marked.note)).toContain(screen)
  expect(String(marked.note)).toContain(number)
  for(const f of [contract,file,screen])await fs.writeFile(path.join(p,f),'fixture')
  const repaired=await audit(root,c)
  expect(repaired.issues).toEqual([])
  expect(buildDraftJobs(repaired,'目标')[0].invoices[0].files['发票附件']).toHaveLength(2)
  expect((await load(await bookBytes(root))).getWorksheet(tabs[1])!.getCell('K2').note).toBeUndefined()
  repaired.attachments=repaired.attachments.filter(a=>a.path!==screen)
  expect(()=>buildDraftJobs(repaired,'目标')).toThrow(/YJ0001.*三江项目1采购合同.*发票号码.*K2.*查验结果截图.*\.png/)
 }finally{await fs.rm(p,{recursive:true,force:true})}
})

it('即使其他发票有效也拦截孤立明细、无明细发票、归属错误和无票合同',async()=>{
 const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-unlinked-'))
 try{
  const {root,c}=await flowFixture(p),w=await load(await bookBytes(root))
  w.getWorksheet(tabs[2])!.getCell('A4').value='12345678'
  w.getWorksheet(tabs[1])!.getCell('J4').value='HT9999/FP000003.pdf'
  await replace(root,title,await output(w))
  const out=await audit(root,c)
  expect(out.pass).toBe(false)
  const errors=out.issues.filter(x=>x.code==='E6002')
  expect(errors).toHaveLength(4)
  expect(errors.map(x=>x.cell)).toEqual(expect.arrayContaining(['A4','C3','J4','A3']))
  expect(errors.find(x=>x.cell==='C3')?.context).toMatchObject({number:'00000002',yj:'YJ0001'})
  expect(errors.find(x=>x.cell==='A3')?.context.name).toBe('三江项目2采购合同')
 }finally{await fs.rm(p,{recursive:true,force:true})}
})

it('截图路径留空时提示实际逐票目录，证明仅在要求时拦截',async()=>{
 const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-proof-'))
 try{
  const {root,c}=await flowFixture(p),o=await audit(root,c)
  const row=o.rows[2][0],base='01_项目数据/项目甲/02_发票附件/发票_01/'
  row.d.invoiceFile=base+'01_发票附件/票.pdf'
  row.d.screenFile=''
  o.attachments=o.attachments.filter(a=>!a.path.endsWith('FP000001.pdf'))
  o.attachments.push({path:row.d.invoiceFile,size:1,hash:''})
  expect(resolveDraftLinks(o).issues).toMatchObject([{cell:'K2',context:{path:base+'02_发票查验截图/'}}])
  row.d.proofFile=base+'03_销售方名称变更证明/说明.pdf'
  expect(resolveDraftLinks(o).issues).toContainEqual(expect.objectContaining({cell:'L2',field:'销售方名称不一致证明材料'}))
 }finally{await fs.rm(p,{recursive:true,force:true})}
})

it('手动录入以 L 列为准：同一证明可跨票使用，空白跳过，缺少文件精确定位',async()=>{
 const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-proof-path-'))
 try{
  const {root,c}=await flowFixture(p),w=await load(await bookBytes(root))
  const sheet=w.getWorksheet('发票信息')!,proof='04_销售方名称变更证明/HT0001/说明.pdf'
  await fs.mkdir(path.dirname(path.join(p,proof)),{recursive:true})
  await fs.copyFile(path.join(p,'02_发票附件/HT0001/FP000001.pdf'),path.join(p,proof))
  sheet.getCell('L2').value=proof
  sheet.getCell('L3').value=proof
  await replace(root,title,await output(w))
  const ok=await audit(root,c)
  expect(ok.issues).toEqual([])
  const invoices=ok.preparedJobs!.flatMap(j=>j.invoices)
  expect(invoices.map(v=>v.files['销售方名称不一致证明材料'])).toEqual([[proof],[proof],undefined])
  sheet.getCell('L3').value=proof+'；'+proof.replace('说明','未找到')
  await replace(root,title,await output(w))
  const bad=await audit(root,c)
  expect(bad.pass).toBe(false)
  expect(bad.issues).toContainEqual(expect.objectContaining({cell:'L3',code:'E5001',context:expect.objectContaining({path:expect.stringContaining('未找到.pdf'),number:invoices[1].number})}))
  expect(bad.preparedJobs).toBeUndefined()
 }finally{await fs.rm(p,{recursive:true,force:true})}
})
