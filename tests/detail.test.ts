import {describe,it,expect} from 'vitest'
import fs from 'node:fs/promises'
import {template,output,load,migrated,readRows} from '../src/excel'
import {sampleConfig,sampleRows,tabs,guide,blank,fields} from '../src/model'
import {validate} from '../src/check'

async function data(){
 const c=sampleConfig();c.supplier='黄山电气有限公司'
 const w=await template(c)
 sampleRows(c).forEach((rows,i)=>rows.forEach((values,n)=>values.forEach((v,j)=>{if(v!==null)w.getWorksheet(tabs[i])!.getCell(n+2,j+1).value=typeof v==='string'?v.replaceAll('示例','黄山'):v})))
 return {c,w}
}
function check(w:Awaited<ReturnType<typeof template>>,c:ReturnType<typeof sampleConfig>){const o=blank();validate(w,c,o);return o}

describe('发票号码关联物资明细',()=>{
 it('正式表和样例都以发票号码作为明细首列，不保留旧条数列',async()=>{
  for(const sample of [false,true]){
   const w=await load(await output(await template(sampleConfig(),sample))),s=w.getWorksheet(tabs[2])!
   const headers=(s.getRow(1).values as string[]).slice(1).map(x=>x.replace(/^\*/,''))
   expect(headers).toEqual(fields(sampleConfig())[2].map(f=>f.n))
   expect(headers[0]).toBe('发票号码')
   expect(headers.join()).not.toMatch(/合同名称|发票物资明细$/)
   expect(s.columns.some(c=>c.hidden)).toBe(false)
  }
 })
 it('发票物资明细单价列强制最多4位小数，并覆盖新增行',async()=>{
  for(const sample of [false,true]){
   const w=await load(await output(await template(sampleConfig(),sample))),s=w.getWorksheet(tabs[2])!
   const rules=(s as any).dataValidations.model as Record<string,any>
   for(const address of ['F2','F5001']){
    const rule=rules[address]
    expect(rule.type).toBe('custom')
    expect(rule.formulae).toEqual(['AND(ISNUMBER(F2),F2>0,F2=ROUND(F2,4))'])
    expect(rule.errorStyle).toBe('stop')
   }
  }
 })
 it('明细乱序后仍按发票号码关联到正确发票',async()=>{
  const {c,w}=await data(),s=w.getWorksheet(tabs[2])!
  const a=s.getRow(2).values,b=s.getRow(4).values;s.getRow(2).values=b;s.getRow(4).values=a
  const o=check(w,c)
  expect(o.issues).toEqual([])
  expect(new Map(o.rows[3].map(r=>[r.d.invoiceNumber,r.d.fp]))).toEqual(new Map([['00000000000000000001','FP000001'],['00000002','FP000002'],['00000000000000000003','FP000003']]))
 })
 it('明细中的发票号码未匹配时准确定位到明细首列',async()=>{
  const {c,w}=await data();w.getWorksheet(tabs[2])!.getCell('A2').value='99999999999999999999'
  const o=blank();readRows(w,c,o)
  expect(o.issues).toContainEqual(expect.objectContaining({code:'E6002',sheet:tabs[2],cell:'A2',field:'发票号码'}))
 })
 it('明细字典值检查继续保留',async()=>{
  const {c,w}=await data();w.getWorksheet(tabs[0])!.getCell('F2').value='不存在的业绩类型'
  expect(check(w,c).issues).toContainEqual(expect.objectContaining({code:'E7002',cell:'F2',field:'业绩类型'}))
 })

 it('旧版1.6迁移后保留明细发票号码并删除旧条数列',async()=>{
  const c=sampleConfig(),old=await load(new Uint8Array(await fs.readFile('tests/fixtures/legacy-1.6-demo.xlsx')))
  old.subject='正式';old.getWorksheet(guide)!.getCell('B2').value='NW:1.6:DATA'
  const next=await load(await output(await migrated(old,c))),invoice=next.getWorksheet(tabs[1])!,detail=next.getWorksheet(tabs[2])!
  expect(invoice.getRow(1).values).not.toContain('发票物资明细')
  expect(detail.getCell('A2').text).toBe('00000000000000000001')
 })
})
