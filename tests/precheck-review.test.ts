import {it,expect} from 'vitest'
import {flowBook} from '../tools/flow-fixture'
import {blank,defaults,tabs} from '../src/model'
import {validate} from '../src/check'
import {resolveInvoiceType} from '../src/invoice-type'

it('发票类型按字典匹配，号码同时检查数据类型、字符和位数',async()=>{
 const c=defaults(),[paper,digital]=c.dictionaries.invoiceTypes
 expect(resolveInvoiceType('电子发票（增值税专用发票）','',c)).toBe(digital)
 expect(resolveInvoiceType('增值税专用发票','',c)).toBe(paper)
 const w=await flowBook(c),s=w.getWorksheet(tabs[1])!
 const run=()=>{const o=blank();validate(w,c,o);return o.issues}
 s.getCell('A2').value='其他票据';expect(run()).toContainEqual(expect.objectContaining({code:'E7002',cell:'A2'}))
 s.getCell('A2').value=digital
 s.getCell('C2').value=24532000000014910000;expect(run()).toContainEqual(expect.objectContaining({code:'E1010',cell:'C2'}))
 s.getCell('C2').value='2453200000001491066A';expect(run()).toContainEqual(expect.objectContaining({code:'E3001',cell:'C2'}))
 s.getCell('C2').value='2453200000001491066';expect(run()).toContainEqual(expect.objectContaining({code:'E3001',cell:'C2'}))
})

it('发票物资明细单价最多4位，小数位规则覆盖金额字段',async()=>{
 const c=defaults(),w=await flowBook(c),s=w.getWorksheet(tabs[2])!
 const run=()=>{const o=blank();validate(w,c,o);return o.issues}
 for(const value of [45964.6017,'45964.6017']){s.getCell('F2').value=value;expect(run().filter(x=>x.code==='E2002'&&x.cell==='F2')).toEqual([])}
 s.getCell('F2').value=45964.60172;expect(run()).toContainEqual(expect.objectContaining({code:'E2002',cell:'F2'}))
 s.getCell('G2').value=1000.001;expect(run()).toContainEqual(expect.objectContaining({code:'E2002',cell:'G2'}))
})

it('附件路径不属于新版整表预检范围',async()=>{
 const c=defaults(),w=await flowBook(c),s=w.getWorksheet(tabs[1])!
 s.getCell('K3').value=null
 const o=blank();validate(w,c,o)
 expect(o.issues.some(x=>x.sheet===tabs[1]&&x.cell==='K3')).toBe(false)
})

it('非发票字典错误仍按对应字段说明',async()=>{
 const c=defaults(),w=await flowBook(c);w.getWorksheet(tabs[0])!.getCell('F2').value='未知业绩类型'
 const o=blank();validate(w,c,o)
 const issue=o.issues.find(x=>x.code==='E7002'&&x.field==='业绩类型')!
 expect(issue.why).toContain('业绩类型');expect(issue.fix).toContain('下拉列表');expect(issue.fix).not.toContain('发票')
})
