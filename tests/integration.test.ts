import {it,expect} from 'vitest'
import {buildJobs,execute,type Port,type Job} from '../src/jobs'
import {init,prepare,example as createExample,inspect,audit,bookBytes,saveAudit,recheck,write,replace,hash,digest,configKey} from '../src/library'
import {template,output,load,readRows} from '../src/excel'
import {local} from '../tools/local'
import {sampleRows,sampleConfig,guideOwner,tabs,units,title,demo,blank,dirs} from '../src/model'
import {PDFDocument} from 'pdf-lib'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
it('资料库、真实PDF解析、防覆盖、增量建目录、复检、两品类队列、回读断点恢复',async()=>{
 const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-check-'));const root=local(p);const c=sampleConfig();c.owners=['电力业主'];c.supplier='三江电气有限公司';await init(root,c);await expect(init(root,c)).rejects.toThrow(/已存在/)
 const w=await load(await bookBytes(root));sampleRows(sampleConfig(),true).forEach((rs,i)=>rs.forEach((a,j)=>a.forEach((x,k)=>{if(x!==null)w.getWorksheet(tabs[i])!.getCell(j+2,k+1).value=typeof x==='string'?x.replace(guideOwner,'电力业主').replace('示例','三江').replace('DEMO','X'):x})))
 for(let n=2;n<=4;n++){const cell=w.getWorksheet('发票信息')!.getCell('K'+n);cell.value=cell.text.replace('.png','.pdf')}
 await fs.writeFile(path.join(p,title),await output(w));expect(await prepare(root,c,'folders')).toContain('新建 6');expect(await prepare(root,c,'folders')).toContain('新建 0')
 const pdf=async(n:number)=>{const b=await PDFDocument.create();b.addPage().drawText('TEST '+n);return b.save()};for(let i=1;i<=2;i++)await write(root,dirs[0]+'/HT000'+i+'/合同.pdf',await pdf(i));for(let i=1;i<=3;i++)for(let j=1;j<=2;j++)await write(root,dirs[j]+'/HT000'+(i===3?2:1)+'/FP00000'+i+'.pdf',await pdf(10*j+i))
 const out=await audit(root,c);expect(out.issues).toEqual([]);expect(out.pass).toBe(true);await saveAudit(root,out);expect(out.pass).toBe(true);await recheck(root,c,out)
 const jobs=buildJobs(out,Object.keys(units)[63]);expect(jobs.map(j=>j.invoices.length)).toEqual([2]);expect(jobs[0].invoices[0].lines).toHaveLength(2);expect(jobs[0].fields['合同金额（万元）']).toBe('3.39');expect(buildJobs(out,Object.keys(units)[64])[0].invoices[0].id).toBe('FP000003');expect(jobs[0].invoices[0].fields['购买方名称']).toBe('三江电力有限公司');expect(jobs[0].invoices[0].fields['销售方名称']).toBe(c.supplier)
 expect(jobs[0].invoices[0].fields).not.toHaveProperty('发票代码');expect(jobs[0].invoices[1].fields).toMatchObject({'发票代码':'0000000002','发票号码':'00000002'})
 const written=new Set(),seen=new Set();let name='',paused=false,created=0;const fake:Port={guard(){if(paused)throw Error('paused')},async call(op,d){if(op==='lookup'){name=d.name;return written.has(name)}if(op==='contract'){created++;written.add(name)}if(op==='findInvoice')return seen.has(name);if(op==='confirmInvoice'){seen.add(name);paused=true}if(op==='verifyInvoice')expect(seen.has(name)).toBe(true)},async record(){},async navigate(op){if(op==='save')written.add(name)},async files(){return {}}};await expect(execute(fake,jobs.slice(0,1))).rejects.toThrow(/paused/);paused=false;await execute(fake,jobs.slice(0,1));expect(created).toBe(1)
 await fs.writeFile(path.join(p,dirs[0],'HT0001','合同.pdf'),await pdf(8));await expect(recheck(root,c,out)).rejects.toThrow(/改变/);await fs.writeFile(path.join(p,dirs[0],'HT0001','合同.pdf'),'fake PDF');const invalid=await audit(root,c);expect(invalid.pass).toBe(true);expect(invalid.issues.some(x=>x.code==='E5003')).toBe(false)
},20000)

// Three full workbook save/reopen cycles share a runner with other integration tests.
it('重新预检恢复旧标注并只把当前错误写回总表',async()=>{
 const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-preflight-mark-')),root=local(p),c=sampleConfig()
 await init(root,c)
 let w=await load(await bookBytes(root));const cell=w.getWorksheet(tabs[0])!.getCell('C2')
 cell.value='三十七';cell.note='原有人工批注';cell.font={...(cell.font||{}),color:{argb:'FF000000'}}
 const originalFont=JSON.parse(JSON.stringify(cell.font)),originalE2Font=JSON.parse(JSON.stringify(w.getWorksheet(tabs[0])!.getCell('E2').font))
 await replace(root,title,await output(w))
 const first=await audit(root,c)
 expect(first.issues).toContainEqual(expect.objectContaining({cell:'C2',code:'E1010'}))
 expect(digest(await bookBytes(root))).toBe(first.hash)
 w=await load(await bookBytes(root));const marked=w.getWorksheet(tabs[0])!.getCell('C2')
 expect(marked.font.color?.argb).toBe('FFFF0000');expect(String(marked.note)).toContain('单元格数据类型与字段要求不一致')
 expect(marked.value).toBe('三十七')
 marked.value='37';w.getWorksheet(tabs[0])!.getCell('E2').value='金额不明';await replace(root,title,await output(w))
 const second=await audit(root,c)
 expect(second.issues.some(x=>x.cell==='C2'&&x.code==='E1010')).toBe(false)
 expect(second.issues).toContainEqual(expect.objectContaining({cell:'E2',code:'E1010'}))
 w=await load(await bookBytes(root));const restored=w.getWorksheet(tabs[0])!.getCell('C2'),newMark=w.getWorksheet(tabs[0])!.getCell('E2')
 expect(restored.font).toEqual(originalFont);expect(restored.note).toBe('原有人工批注')
 expect(newMark.font.color?.argb).toBe('FFFF0000');expect(String(newMark.note)).toContain('合同金额')
 newMark.value=1.23;restored.value='三十七';await replace(root,title,await output(w))
 const third=await audit(root,c)
 expect(third.issues.some(x=>x.cell==='C2'&&x.code==='E1010')).toBe(true)
 expect(third.issues.some(x=>x.cell==='E2'&&x.code==='E1010')).toBe(false)
 w=await load(await bookBytes(root));const remarked=w.getWorksheet(tabs[0])!.getCell('C2'),e2=w.getWorksheet(tabs[0])!.getCell('E2')
 expect(remarked.font.color?.argb).toBe('FFFF0000');expect(String(remarked.note).match(/数据预检错误/g)).toHaveLength(1)
 expect(e2.note).toBeUndefined();expect(e2.font).toEqual(originalE2Font)
},process.env.GITHUB_ACTIONS==='true'?60000:20000)

it('总表在预检期间发生变化时停止标注写回',async()=>{
 const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-preflight-race-')),root=local(p),c=sampleConfig()
 await init(root,c)
 let w=await load(await bookBytes(root));w.getWorksheet(tabs[0])!.getCell('C2').value='三十七';await replace(root,title,await output(w))
 const changed=await load(await bookBytes(root));changed.getWorksheet(tabs[0])!.getCell('A2').value='预检期间修改';const changedBytes=await output(changed)
 const getFileHandle=root.getFileHandle.bind(root);let workbookReads=0
 ;(root as any).getFileHandle=async(name:string,options?:any)=>{
  const handle=await getFileHandle(name,options)
  if(name===title&&!options?.create){workbookReads++;if(workbookReads>=2)return {...handle,async getFile(){return new File([changedBytes],name)}}}
  return handle
 }
 const out=await audit(root,c)
 expect(out.issues).toContainEqual(expect.objectContaining({code:'E9001'}))
 expect(out.issues.some(x=>x.why.includes('总表在编辑期间发生变化'))).toBe(true)
 ;(root as any).getFileHandle=getFileHandle
 w=await load(await bookBytes(root));expect(w.getWorksheet(tabs[0])!.getCell('A2').value).not.toBe('预检期间修改')
 expect(w.getWorksheet(tabs[0])!.getCell('C2').note).toBeUndefined()
},20000)

it('工作台迁移模板及生成样例保留旧数据、更新下拉且不覆盖原件',async()=>{
 const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-sync-')),root=local(p),c=sampleConfig()
 const original=await template(c),s=original.getWorksheet('合同信息')!

 s.getCell('A2').value='已有项目合同';s.getCell('F2').value='国网业绩'
 original.getWorksheet('合同信息')!.getCell('D2').value='套'
 const bytes=await output(original);await write(root,title,bytes)
 c.owners=['第一类','第二类，含分部'];c.categories[Object.keys(c.categories)[0]].unitChoices=['套','面']
 const name=await prepare(root,c,'upgrade'),sample=await createExample(root,c)
 expect(name).toContain('迁移副本_');expect(Buffer.compare(bytes,await bookBytes(root))).toBe(0)
 const updated=await load(await fs.readFile(path.join(p,name))),example=await load(await fs.readFile(path.join(p,sample!)))
 expect(updated.getWorksheet('合同信息')!.getCell('A2').text).toBe('已有项目合同')
 expect(updated.getWorksheet('合同信息')!.getCell('F2').text).toBe('国网业绩')
 expect(updated.getWorksheet('合同信息')!.getCell('D2').text).toBe('套')
 expect(updated.getWorksheet('基础字典')!.getSheetValues()).toEqual(example.getWorksheet('基础字典')!.getSheetValues())
 for(const book of [updated,example]){
  expect(book.getWorksheet('基础字典')!.getCell('D3').text).toBe('第二类，含分部')
  expect(book.getWorksheet('合同信息')!.getCell('G5001').dataValidation.formulae[0]).toContain('$D$2:$D$3')
 }
},20000)

it('在本地临时父目录中新建中文资料库，核对实际落盘内容，拒绝覆盖同名库',async()=>{
 const {emptyDirectory}=await import('../src/directories')
 const {defaults}=await import('../src/model')
 const parent=await fs.mkdtemp(path.join(os.tmpdir(),'nw-library-test-'))
 const name='南网2027年度业绩资料库',folder=path.join(parent,name)
 const target=await emptyDirectory(local(parent),name)
 await init(target,defaults())
 const expected=['02_录入结果/数据预检','02_录入结果/录入报告','02_录入结果/失败记录','03_运行日志/数据校验日志','03_运行日志/平台录入日志','03_运行日志/系统异常日志']
 for(const sub of expected)expect((await fs.stat(path.join(folder,sub))).isDirectory()).toBe(true)
 expect((await fs.stat(path.join(folder,'资料填写说明.txt'))).size).toBeGreaterThan(0)
 const original=await fs.readFile(path.join(folder,title))
 const sample=await fs.readFile(path.join(folder,demo,'业绩申报总表示例.xlsx'))
 for(const [bytes,mark] of [[original,'DATA'],[sample,'DEMO']] as const){
  const workbook=await load(new Uint8Array(bytes))
  expect(workbook.worksheets).toHaveLength(5)
  expect(workbook.getWorksheet('填写说明')!.getCell('B2').value).toBe('NW:1.8:'+mark)
 }
 await expect(emptyDirectory(local(parent),name)).rejects.toThrow(/已有文件/)
 expect(original.equals(await fs.readFile(path.join(folder,title)))).toBe(true)
 expect(sample.equals(await fs.readFile(path.join(folder,demo,'业绩申报总表示例.xlsx')))).toBe(true)
},20000)
