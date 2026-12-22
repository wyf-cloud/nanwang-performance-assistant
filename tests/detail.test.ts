import {describe,it,expect} from 'vitest'
import fs from 'node:fs/promises'
import {template,output,load,migrated} from '../src/excel'
import {sampleConfig,sampleRows,tabs,guide,blank} from '../src/model'
import {validate} from '../src/check'

async function data(){
 const c=sampleConfig();c.supplier='黄山电气有限公司'
 const w=await template(c)
 sampleRows(c).forEach((rows,i)=>rows.forEach((values,n)=>values.forEach((v,j)=>{if(v!==null)w.getWorksheet(tabs[i])!.getCell(n+2,j+1).value=typeof v==='string'?v.replaceAll('示例','黄山'):v})))
 return {c,w}
}
function check(w:Awaited<ReturnType<typeof template>>,c:ReturnType<typeof sampleConfig>){const o=blank();validate(w,c,o);return o}
describe('删除发票明细关联列',()=>{
 it('正式表和样例均物理删除两列，无隐藏的旧关联列',async()=>{
  for(const sample of [false,true]){
   const w=await load(await output(await template(sampleConfig(),sample))),s=w.getWorksheet(tabs[2])!
   const headers=s.getRow(1).values as string[]
   expect(headers.slice(1,10).map(x=>x.replace(/^\*/,''))).toEqual(['货物或应税劳务、服务名称','规格型号','单位','数量','单价（不含税）','金额（不含税）','税率（%）','税额','金额（含税）'])
   expect(headers.join()).not.toMatch(/发票号码|合同名称/)
   expect(s.columns.some(c=>c.hidden)).toBe(false)
   expect(s.columnCount).toBe(10)
   expect(s.getCell('G2').dataValidation.formulae[0]).toContain('G2')
  }
 })
 it('正式表和样例的E列单价均限制最多4位小数，并覆盖新增行',async()=>{
  for(const sample of [false,true]){
   const w=await load(await output(await template(sampleConfig(),sample))),s=w.getWorksheet(tabs[2])!
   const rules=(s as any).dataValidations.model as Record<string,any>
   for(const address of ['E2','E5001']){
    const rule=rules[address]
    expect(rule.type).toBe('custom')
    expect(rule.formulae).toEqual(['AND(ISNUMBER(E2),E2>0,E2=ROUND(E2,4))'])
    expect(rule.errorStyle).toBe('stop')
   }
  }
 })
 it('两合同三张发票四条明细按条数和现有附件路径正确关联',async()=>{
  const {c,w}=await data(),o=check(w,c)
  expect(o.issues).toEqual([])
  expect(o.rows[3].map(r=>r.d.fp)).toEqual(['FP000001','FP000001','FP000002','FP000003'])
  expect(o.rows[2].map(r=>r.d.ht)).toEqual(['HT0001','HT0001','HT0002'])
 })
 it('条数缺失、非整数、超出行数和剩余明细均阻断',async()=>{
  for(const value of [null,0,1.5,'2行',-1,5001,5000,1]){
   const {c,w}=await data();w.getWorksheet(tabs[1])!.getCell('J2').value=value
   expect(check(w,c).issues.some(i=>i.level==='ERROR'),String(value)).toBe(true)
  }
 })
 it('同一业主多合同且没有附件目录归属时报告错误',async()=>{
  const {c,w}=await data();w.getWorksheet(tabs[1])!.getCell('K2').value='发票.pdf'
  expect(check(w,c).issues).toContainEqual(expect.objectContaining({code:'E6002',cell:'K2'}))
 })
 it('明细金额仍逐张核对，错误条数引起的错位会被拦截',async()=>{
  const {c,w}=await data(),s=w.getWorksheet(tabs[1])!;s.getCell('J2').value=1;s.getCell('J3').value=2
  expect(check(w,c).issues).toContainEqual(expect.objectContaining({code:'E4005',level:'WARNING'}))
 })
 it('跨品类合并候选列表后，实际品类标签仍严格校验',async()=>{
  const {c,w}=await data();w.getWorksheet(tabs[2])!.getCell('J2').value='220kV'
  expect(check(w,c).issues).toContainEqual(expect.objectContaining({code:'E7008',cell:'J2'}))
 })
 it('1.6样例转正式表，迁移重排明细且保留附件、金额与前导零',async()=>{
  const c=sampleConfig(),old=await load(new Uint8Array(await fs.readFile('tests/fixtures/legacy-1.6-demo.xlsx')))
  old.subject='正式';old.getWorksheet(guide)!.getCell('B2').value='NW:1.6:DATA'
  const d=old.getWorksheet(tabs[2])!,a=d.getRow(2).values,b=d.getRow(5).values;d.getRow(2).values=b;d.getRow(5).values=a
  const next=await load(await output(await migrated(old,c)))
  expect(next.getWorksheet(tabs[1])!.getCell('J2').value).toBe(2)
  expect(next.getWorksheet(tabs[1])!.getCell('J3').value).toBe(1)
  expect(next.getWorksheet(tabs[2])!.getCell('B5').text).toBe('XGN2-12')
  expect(next.getWorksheet(tabs[1])!.getCell('C2').text).toBe('00000000000000000001')
  expect(next.getWorksheet(tabs[0])!.getCell('E2').value).toBe(3.39)
  expect(next.getWorksheet(tabs[1])!.getCell('K2').text).toBe(old.getWorksheet(tabs[1])!.getCell('J2').text)
  expect(old.getWorksheet(tabs[2])!.getCell('A1').text).toContain('发票号码')
 })
 it('旧表有孤立明细或同票跨合同归属时保留原件并停止迁移',async()=>{
  for(const conflict of [false,true]){
   const old=await load(new Uint8Array(await fs.readFile('tests/fixtures/legacy-1.6-demo.xlsx')))
   old.subject='正式';old.getWorksheet(guide)!.getCell('B2').value='NW:1.6:DATA'
   old.getWorksheet(tabs[2])!.getCell(conflict?'B2':'A2').value=conflict?'其他合同':'99999999999999999999'
   await expect(migrated(old,sampleConfig())).rejects.toThrow(/原表已保留/)
  }
 })
})

