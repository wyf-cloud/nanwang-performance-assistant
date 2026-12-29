import {it,expect} from 'vitest'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import {defaults,blank,tabs,guide,units,title,type Config} from '../src/model'
import {validate} from '../src/check'
import {flowBook,flowFixture} from '../tools/flow-fixture'
import {audit,recheck} from '../src/library'
import {buildJobs,buildDraftJobs,assertDraftQueue} from '../src/jobs'
import {load,output} from '../src/excel'
function check(w:any,c:Config=defaults()){const o=blank();validate(w,c,o);return o}
it('新库无需主体、起始日和启用品类，纸质及数电票直接通过',async()=>{
 const c=defaults();expect(c.supplier).toBe('');expect(c.start).toBe('');expect(c.categories).toEqual({})
 const o=check(await flowBook(c),c);expect(o.issues).toEqual([])
 expect(o.rows[2][0].d.code).toBe('');expect(o.rows[2][0].d.number).toHaveLength(20)
 expect(o.rows[2][1].d.code).toHaveLength(10);expect(o.rows[2][1].d.number).toHaveLength(8)
})
it('计划表 78 个品类均无需手动启用',async()=>{
 const c=defaults(),w=await flowBook(c)
 for(const [name,unit] of Object.entries(units)){
  w.getWorksheet(guide)!.getCell('B3').value=name
  for(const row of [2,3])w.getWorksheet(tabs[0])!.getCell('D'+row).value=unit
  for(const row of [2,3,4,5])w.getWorksheet(tabs[2])!.getCell('D'+row).value=unit
  expect(check(w,c).issues,name).toEqual([])
 }
},15000)
it('原下拉选项与百分号单位保持有效',async()=>{
 const w=await flowBook();for(const row of [2,3])w.getWorksheet(tabs[0])!.getCell('D'+row).value='%'
 for(const row of [2,3,4,5])w.getWorksheet(tabs[2])!.getCell('D'+row).value='%'
 expect(check(w).issues).toEqual([]);expect(defaults().owners).toHaveLength(12)
})
it('新版整表预检忽略业务截止日期，仍检查号码类型和数字位数',async()=>{
 const w=await flowBook();w.getWorksheet(guide)!.getCell('B3').value='未知品类'
 w.getWorksheet(tabs[1])!.getCell('D2').value='2027-01-02'
 w.getWorksheet(tabs[1])!.getCell('B3').value='123'
 w.getWorksheet(tabs[2])!.getCell('F2').value=1.23456
 const issues=check(w).issues
 expect(issues.map(i=>i.code)).toEqual(expect.arrayContaining(['E3001','E2002']))
 expect(issues.map(i=>i.code)).not.toEqual(expect.arrayContaining(['E7005','E4001']))
})
it('供应商、起始日期和业务主体不属于新版整表预检条件',async()=>{
 const w=await flowBook();w.getWorksheet(tabs[1])!.getCell('I3').value='另外一家电气有限公司'
 expect(check(w).issues).toEqual([])
 const c=defaults();c.supplier='三江电气有限公司';c.start='2025-03-02'
 expect(check(w,c).issues).toEqual([])
})
it('旧品类整数规则和标签仍兼容',async()=>{
 const c=defaults(),name=Object.keys(units)[63];c.categories[name]={integer:true,tags:[]}
 const w=await flowBook(c);w.getWorksheet(tabs[0])!.getCell('C2').value=3.5
 expect(check(w,c).issues.some(i=>i.code==='E2001')).toBe(true)
})
it('默认新库实物附件预检、文件复检与队列构建通过，缺附件仍阻断',async()=>{
 const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-no-config-'))
 try{
  const {root,c}=await flowFixture(p),o=await audit(root,c)
  expect(o.issues).toEqual([]);expect(o.pass).toBe(true);await recheck(root,c,o)
  const jobs=buildJobs(o,Object.keys(units)[63]);expect(jobs).toHaveLength(2);expect(jobs.flatMap(j=>j.invoices)).toHaveLength(3)
  await fs.unlink(path.join(p,'02_发票附件/HT0001/FP000001.pdf'))
  const broken=await audit(root,c);expect(broken.pass).toBe(false)
  expect(broken.issues).toContainEqual(expect.objectContaining({code:'E5001',sheet:'发票信息',cell:'J2',field:'发票附件'}))
  expect(()=>buildJobs(broken,Object.keys(units)[63])).toThrow(/预检/)
  // Explicit offline rebuilds still identify a missing path; page binding uses prepared jobs only.
  expect(()=>buildDraftJobs({...broken,pass:true,issues:[]},'目标')).toThrow(/YJ0001.*三江项目1采购合同.*发票号码 00000000000000000001.*J2.*发票附件.*HT0001\/FP000001.pdf/)
 }finally{await fs.rm(p,{recursive:true,force:true})}
},15000)


it('整批队列忽略旧品类和空品类，选中合同和全部合同队列校验合法子集，拒绝空、重复或篡改任务',async()=>{
 const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-draft-queue-'))
 try{
  const {root,c}=await flowFixture(p),file=path.join(p,title)
  const destination=Object.keys(units)[64]
  const legacy=await audit(root,c)
  expect(legacy.rows[1].every(r=>r.d.cat!==destination)).toBe(true)
  expect(buildDraftJobs(legacy,destination)).toHaveLength(2)
  const sheet=await load(await fs.readFile(file))
  sheet.getWorksheet(guide)!.getCell('B3').value=''
  await fs.writeFile(file,await output(sheet))
  const o=await audit(root,c)
  expect(o.pass).toBe(true)
  expect(o.rows[1].map(r=>r.d.cat||'')).toEqual(['',''])
  const before=JSON.stringify(o.rows)
  for(const target of [destination,'']){
   const jobs=buildDraftJobs(o,target)
   expect(jobs.map(j=>j.ht)).toEqual(['HT0001','HT0002'])
   expect(jobs.flatMap(j=>j.invoices)).toHaveLength(3)
   expect(jobs.every(j=>j.category===target)).toBe(true)
   for(const selection of [[jobs[0]],[jobs[1]],jobs])expect(()=>assertDraftQueue(o,target,selection)).not.toThrow()
   for(const invalid of [[],[jobs[0],jobs[0]],[{...jobs[0],name:'更改'}],[{...jobs[1],yj:'UNKNOWN'}]])expect(()=>assertDraftQueue(o,target,invalid)).toThrow(/队列/)
  }
  expect(JSON.stringify(o.rows)).toBe(before)
  await recheck(root,c,o)
 }finally{await fs.rm(p,{recursive:true,force:true})}
},20000)
