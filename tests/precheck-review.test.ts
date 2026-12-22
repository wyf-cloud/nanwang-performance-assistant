import {it,expect} from 'vitest'
import {flowBook} from '../tools/flow-fixture'
import {blank,defaults,tabs} from '../src/model'
import {validate} from '../src/check'
import {inspect} from '../src/library'
import {resolveInvoiceType} from '../src/invoice-type'

it('票面电子发票名称按代码识别，括号形式兼容，自定义和未知选项保持边界',()=>{
 const c=defaults(),[paper,digital]=c.dictionaries.invoiceTypes
 for(const value of ['电子发票（增值税专用发票）','电子发票(增值税普通发票)','增值税电子普通发票','数电发票','全面数字化的电子发票'])expect(resolveInvoiceType(value,'',c)).toBe(digital)
 expect(resolveInvoiceType('电子发票（增值税专用发票）','0012345678',c)).toBe(paper)
 expect(resolveInvoiceType('增值税专用发票','',c)).toBe(paper)
 expect(resolveInvoiceType('数电发票（不含发票代码）','',c)).toBe(digital)
 expect(resolveInvoiceType('电子发票（含发票代码）','',c)).toBe(paper)
 expect(resolveInvoiceType('电子发票(不含发票代码)','',c)).toBe(digital)
 for(const value of ['其他票据','电子发票（测试）',' 电子发票（增值税专用发票）','电子发票\n（增值税专用发票）'])expect(resolveInvoiceType(value,'',c)).toBeUndefined()
 c.dictionaries.invoiceTypes=['自定义票种'];expect(resolveInvoiceType('自定义票种','',c)).toBe('自定义票种');expect(resolveInvoiceType('电子发票（增值税专用发票）','',c)).toBeUndefined()
})

it('20位文本号码配票面名称通过，原工作簿名称和号码保持原样',async()=>{
 const c=defaults(),w=await flowBook(c),s=w.getWorksheet(tabs[1])!,value='24532000000014910660'
 s.getCell('A2').value='电子发票（增值税专用发票）';s.getCell('C2').value=value
 const o=blank();validate(w,c,o);expect(o.issues).toEqual([])
 expect(o.rows[2][0].d.invoiceType).toBe(c.dictionaries.invoiceTypes[1]);expect(o.rows[2][0].d.number).toBe(value)
 expect(s.getCell('A2').text).toBe('电子发票（增值税专用发票）');expect(s.getCell('C2').value).toBe(value)
})

it('未知发票类型只提示类型问题，真正的号码类型、字符和位数错误仍分别提示',async()=>{
 const c=defaults(),w=await flowBook(c),s=w.getWorksheet(tabs[1])!
 const run=()=>{const o=blank();validate(w,c,o);return o.issues}
 s.getCell('A2').value='其他票据';expect(run().filter(x=>['A2','C2'].includes(x.cell))).toEqual([expect.objectContaining({code:'E7002',cell:'A2'})])
 s.getCell('A2').value='电子发票（增值税专用发票）'
 for(const [value,why] of [[24532000000014910000,'存为数值'],['2453200000001491066A','非数字字符'],['2453200000001491066','为 19 位']] as const){s.getCell('C2').value=value;expect(run()).toContainEqual(expect.objectContaining({code:'E3001',cell:'C2',why:expect.stringContaining(why)}))}
 s.getCell('C2').value='24532000000014910660';s.getCell('B2').value='123';expect(run()).toContainEqual(expect.objectContaining({code:'E3001',cell:'B2'}))
})

it('发票单价最多保留4位小数，超限及金额小数错误仍拦截',async()=>{
 const c=defaults(),w=await flowBook(c),s=w.getWorksheet(tabs[2])!
 const run=()=>{const o=blank();validate(w,c,o);return o.issues}
 for(const value of [45964.6017,'45964.6017']){s.getCell('E2').value=value;expect(run().filter(x=>x.code==='E2002'&&x.cell==='E2')).toEqual([])}
 for(const value of ['45964.60172','-1','0','1e5']){s.getCell('E2').value=value;expect(run()).toContainEqual(expect.objectContaining({code:'E2002',cell:'E2'}))}
 s.getCell('F2').value=1000.001;expect(run()).toContainEqual(expect.objectContaining({code:'E2002',cell:'F2'}))
})

it('空白查验路径说明同步入口，附件检查不对同一缺项重复计错',async()=>{
 const c=defaults(),w=await flowBook(c);w.getWorksheet(tabs[1])!.getCell('L3').value=null
 const o=blank();validate(w,c,o);await inspect(o,new Map())
 expect(o.issues.filter(x=>x.sheet===tabs[1]&&x.cell==='L3')).toEqual([expect.objectContaining({code:'E3010',why:expect.stringContaining('路径'),fix:expect.stringContaining('同步总表附件路径')})])
})

it('非发票字典错误按对应字段说明，避免混入发票类型操作建议',async()=>{
 const c=defaults(),w=await flowBook(c);w.getWorksheet(tabs[0])!.getCell('F2').value='未知业绩类型'
 const o=blank();validate(w,c,o)
 const issue=o.issues.find(x=>x.code==='E7002'&&x.field==='业绩类型')!
 expect(issue.why).toContain('业绩类型');expect(issue.fix).toContain('下拉列表');expect(issue.fix).not.toContain('发票')
})