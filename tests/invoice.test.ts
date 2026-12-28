import {it,expect} from 'vitest'
import fs from 'node:fs/promises'
import {template,output,load,migrated} from '../src/excel'
import {defaults,sampleConfig,sampleRows,tabs,guide,blank,normalizeConfig,platformOwners,platformUnits,unitOptions} from '../src/model'
import {validate} from '../src/check'
import {inspect} from '../src/library'

it('旧规则只补充一次；保留自定义单位、类别和后续同步的选项顺序',()=>{
 const c=sampleConfig(),cat=Object.keys(c.categories)[0];c.categories[cat].unitChoices=['件','台']
 const upgraded=normalizeConfig({...c,dropdownRevision:0,owners:['自定义类别']})
 expect(upgraded.owners).toEqual(['自定义类别',...platformOwners])
 expect(unitOptions(upgraded,cat)).toEqual(['件',...platformUnits])
 upgraded.owners=['机关'];upgraded.categories[cat].unitChoices=['组','台']
 expect(normalizeConfig(upgraded)).toEqual(upgraded)
})

it('正式表和样例：发票代码可见，验证规则引用实际字典，号码与代码均为文本',async()=>{
 for(const demo of [true,false]){
  const w=await load(await output(await template(defaults(),demo))),s=w.getWorksheet(tabs[1])!
  expect(s.columnCount).toBe(12);expect(s.columns.some(c=>c.hidden)).toBe(false)
  const names=w.definedNames.model
  expect(names.find(x=>x.name==='NW_InvoiceCodeRules')?.ranges[0]).toContain('$G$2:$H$3')
  expect(names.find(x=>x.name==='NW_InvoiceCodeLengths')?.ranges[0]).toContain('$I$2:$I$3')
  for(const r of [2,5001]){
   const dv=s.getCell('B'+r).dataValidation
   expect(dv.type).toBe('custom');expect(dv.allowBlank).toBeFalsy();expect(dv.formulae[0]).toContain('NW_InvoiceCodeRules');expect(String(dv.formulae[0]).length).toBeLessThanOrEqual(255)
   expect(s.getCell('B'+r).numFmt).toBe('@');expect(s.getCell('C'+r).numFmt).toBe('@')
  }
  if(demo){expect(s.getCell('B2').text).toBe('');expect(s.getCell('C2').text).toBe('00000000000000000001');expect(s.getCell('B3').text).toBe('0000000002');expect(s.getCell('C3').text).toBe('00000002')}
 }
})

it('新建资料库金额列显示实际小数位，不隐藏两位之后的数值',async()=>{
 const w=await load(await output(await template(defaults()))),invoice=w.getWorksheet(tabs[1])!,detail=w.getWorksheet(tabs[2])!
 for(const cell of ['F2','G2'])expect(invoice.getCell(cell).numFmt).toBe('#,##0.############')
 for(const cell of ['G2','I2','J2'])expect(detail.getCell(cell).numFmt).toBe('#,##0.############')
 invoice.getCell('F3').value=5228.222
 const roundTrip=await load(await output(w))
 expect(roundTrip.getWorksheet(tabs[1])!.getCell('F3').value).toBe(5228.222)
 expect(roundTrip.getWorksheet(tabs[1])!.getCell('F3').numFmt).toBe('#,##0.############')
})

it('纸票代码必须是10或12位纯数字文本；百分号单位可预检，附件定位到K和L',async()=>{
 const c=sampleConfig();c.supplier='黄山电气有限公司';const book=await template(c)
 sampleRows(c,true).forEach((rows,i)=>rows.forEach((a,n)=>a.forEach((x,k)=>{if(x!==null)book.getWorksheet(tabs[i])!.getCell(n+2,k+1).value=typeof x==='string'?x.replaceAll('示例','黄山'):x})))
 const w=await load(await output(book)),v=w.getWorksheet(tabs[1])!
 for(let i=2;i<=3;i++)w.getWorksheet(tabs[0])!.getCell('D'+i).value='%'
 for(let i=2;i<=5;i++)w.getWorksheet(tabs[2])!.getCell('D'+i).value='%'
 const run=()=>{const o=blank();validate(w,c,o);return o}
 for(const code of ['0012345678','001234567890']){v.getCell('B3').value=code;expect(run().issues).toEqual([])}
 const result=run();await inspect(result,new Map());expect(result.issues.map(x=>x.cell)).toEqual(expect.arrayContaining(['J3','K3']))
 for(const code of [1234567890]){v.getCell('B3').value=code;expect(run().issues).toContainEqual(expect.objectContaining({cell:'B3',code:'E1010'}))}
 for(const code of ['012345678','00001234.5','12345678e1','01234A6789']){v.getCell('B3').value=code;expect(run().issues).toContainEqual(expect.objectContaining({cell:'B3',code:'E3001'}))}
})

it('1.7 正式表和带数据的旧布局：M列代码迁到B列，号码、日期、金额、附件和明细不变',async()=>{
 for(const suffix of ['','-demo']){
  const old=await load(new Uint8Array(await fs.readFile(`tests/fixtures/legacy-1.7${suffix}.xlsx`)))
  if(suffix){await expect(migrated(old,defaults())).rejects.toThrow(/正式工作簿/);old.subject='正式';old.getWorksheet(guide)!.getCell('B2').value='NW:1.7:DATA'}
  const src=old.getWorksheet(tabs[1])!;src.getCell('A3').value=defaults().dictionaries.invoiceTypes[0];src.getCell('B3').value='00000888';src.getCell('M3').value='001234567890'
  const next=await load(await output(await migrated(old,defaults()))),target=next.getWorksheet(tabs[1])!
  expect(target.getCell(suffix?'B3':'B2').text).toBe('001234567890');expect(target.getCell(suffix?'C3':'C2').text).toBe('00000888');expect(src.getCell('M3').text).toBe('001234567890')
  if(suffix){expect(next.getWorksheet(tabs[2])!.getCell('B2').text).toBe(old.getWorksheet(tabs[2])!.getCell('A2').text)}
 }
})

