import {expect,it} from 'vitest'
import {sampleRows,sampleConfig,tabs,blank} from '../src/model'
import {load,output,template} from '../src/excel'
import {validate} from '../src/check'
import {audit} from '../src/library'
import {flowFixture} from '../tools/flow-fixture'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const cfg={...sampleConfig(),supplier:'测试电气有限公司'}
async function workbook(){
 const w=await template(cfg)
 const rows=sampleRows()
 rows.forEach((rs,i)=>rs.forEach((vals,n)=>vals.forEach((v,j)=>{
  if(v!==null)w.getWorksheet(tabs[i])!.getCell(n+2,j+1).value=typeof v==='string'?v.replaceAll('示例','测试').replace('DEMO-','XS-'):v
 })))
 return load(await output(w))
}

it('整表预检报告数据类型异常，但保留字典值匹配',async()=>{
 const w=await workbook()
 const h=w.getWorksheet(tabs[0])!,v=w.getWorksheet(tabs[1])!,m=w.getWorksheet(tabs[2])!
 h.getCell('A1').value='被修改的表头'
 h.getCell('C2').value='20面'
 h.getCell('D2').value='不存在的单位'
 h.getCell('I2').value='2099-99-99'
 h.getCell('L2').value=''
 v.getCell('C2').value='123456'
 v.getCell('K2').value=''
 m.getCell('D2').value='一面'
 m.getCell('E2').value='100'
 m.getCell('G2').value=-1
 const out=blank();validate(w,cfg,out)
 expect(out.issues.every(x=>['E1010','E3001'].includes(x.code))).toBe(true)
 expect(out.issues.map(x=>x.cell)).toContain('C2')
 expect(out.issues.some(x=>x.cell==='E2')).toBe(false)
 expect(out.issues.map(x=>x.cell)).not.toEqual(expect.arrayContaining(['A1','D2','I2','G2']))
})

it('整表预检保留所有数值字段的小数位和数字位数限制',async()=>{
 const w=await workbook(),h=w.getWorksheet(tabs[0])!,v=w.getWorksheet(tabs[1])!,m=w.getWorksheet(tabs[2])!
 h.getCell('C2').value=1.1234567890123
 h.getCell('E2').value=3.1234567
 v.getCell('C2').value='123'
 v.getCell('F2').value=100.001
 v.getCell('G2').value=100.001
 m.getCell('E2').value=1.23456
 m.getCell('F2').value=100.001
 m.getCell('G2').value=100.001
 m.getCell('H2').value=100.001
 m.getCell('I2').value=100.001
 m.getCell('J2').value=100.001
 const out=blank();validate(w,cfg,out)
 expect(out.issues).toContainEqual(expect.objectContaining({code:'E2001',cell:'C2'}))
 expect(out.issues).toContainEqual(expect.objectContaining({code:'E2002',cell:'E2'}))
 expect(out.issues).toContainEqual(expect.objectContaining({code:'E2001',cell:'E2'}))
 expect(out.issues).toContainEqual(expect.objectContaining({code:'E3001',cell:'C2'}))
 expect(out.issues.filter(x=>x.code==='E2002').map(x=>x.cell)).toEqual(expect.arrayContaining(['E2','F2','G2','H2','I2','J2']))
 expect(h.getCell('E2').dataValidation.formulae[0]).toContain('ROUND(E2,6)')
 expect(v.getCell('F2').dataValidation.formulae[0]).toContain('ROUND(F2,2)')
 expect(v.getCell('G2').dataValidation.formulae[0]).toContain('ROUND(G2,2)')
 expect(m.getCell('E2').dataValidation.formulae[0]).toContain('ROUND(E2,IF(OR(')
 expect(m.getCell('F2').dataValidation.formulae[0]).toContain('ROUND(F2,4)')
})

it('整表预检不检查模板、下拉规则、业务关系和附件条件',async()=>{
 const w=await workbook()
 const h=w.getWorksheet(tabs[0])!,v=w.getWorksheet(tabs[1])!
 h.getCell('A1').value='错误表头'
 h.getCell('F2').value=cfg.types[0]
 h.getCell('L2').value='不存在的合同文件.pdf'
 v.getCell('K2').value='不存在的发票文件.pdf'
 v.getCell('L2').value='不存在的截图.png'
 v.getCell('J2').value=''
 const out=blank();validate(w,cfg,out)
 expect(out.issues).toEqual([])
})

it('合法字典值在下拉规则被覆盖后仍通过',async()=>{
 const w=await workbook(),h=w.getWorksheet(tabs[0])!
 const listRule=((h as any).dataValidations.model['F2:F5001']||(h as any).dataValidations.model.F2);expect(listRule.showErrorMessage).not.toBe(true)
 h.getCell('F2').value=cfg.types[0]
 h.getCell('F2').dataValidation={type:'list',formulae:['"旧选项"']}
 const out=blank();validate(w,cfg,out)
 expect(out.issues).toEqual([])
 expect(out.issues.some(x=>x.code==='E7013')).toBe(false)
})

it('非法字典值仍报告字典匹配错误',async()=>{
 const w=await workbook(),h=w.getWorksheet(tabs[0])!
 h.getCell('F2').value='不存在的业绩类型'
 const out=blank();validate(w,cfg,out)
 expect(out.issues).toContainEqual(expect.objectContaining({code:'E7002',cell:'F2',field:'业绩类型',level:'ERROR'}))
 expect(out.issues.some(x=>x.code==='E7013')).toBe(false)
})

it('重复合同名称和重复发票主记录仍报告重复记录错误',async()=>{
 const w=await workbook(),h=w.getWorksheet(tabs[0])!,v=w.getWorksheet(tabs[1])!
 h.getCell('A3').value=h.getCell('A2').value
 v.getCell('A3').value=v.getCell('A2').value
 v.getCell('B3').value=v.getCell('B2').value
 v.getCell('C3').value=v.getCell('C2').value
 const out=blank();validate(w,cfg,out)
 expect(out.issues).toContainEqual(expect.objectContaining({code:'E6008',cell:'A2',field:'合同名称'}))
 expect(out.issues).toContainEqual(expect.objectContaining({code:'E6008',cell:'A3',field:'合同名称'}))
 expect(out.issues).toContainEqual(expect.objectContaining({code:'E6001',cell:'C3',field:'发票号码'}))
})

it('整表预检在资料库阶段拦截缺失附件',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'nw-type-only-'))
 try{
  const {root,c}=await flowFixture(dir)
  await fs.unlink(path.join(dir,'02_发票附件/HT0001/FP000001.pdf'))
  const out=await audit(root,c)
  expect(out.pass).toBe(false)
  expect(out.issues).toMatchObject([{code:'E5001',cell:'J2',context:{ht:'HT0001',fp:'FP000001',path:'02_发票附件/HT0001/FP000001.pdf'}}])
 }finally{await fs.rm(dir,{recursive:true,force:true})}
})
