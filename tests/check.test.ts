import {expect,it} from 'vitest'
import {sampleRows,sampleConfig,tabs,blank,units,fields} from '../src/model'
import {load,output,template,report,log,annotated,updatePreflightAnnotations} from '../src/excel'
import {validate} from '../src/check'
import {inspect,saveAudit} from '../src/library'
import Excel from 'exceljs'

export const cfg=sampleConfig()
const setup={...cfg,supplier:'黄山电气有限公司'}
async function make(){
 const w=await template(setup)
 const rows=sampleRows()
 rows.forEach((rs,i)=>rs.forEach((vals,n)=>vals.forEach((v,j)=>{
  if(v!==null)w.getWorksheet(tabs[i])!.getCell(n+2,j+1).value=typeof v==='string'?v.replaceAll('示例','黄山').replace('DEMO-','XS-'):v
 })))
 return w
}
async function valid(){return load(await output(await make()))}
function run(w:Excel.Workbook){const o=blank();validate(w,setup,o);return o}
function col(sheet:number,key:string){return String.fromCharCode(65+fields(setup)[sheet].findIndex(f=>f.k===key))}

it('生成、回读、复算自动列、保留20位票号及明细号码关联',async()=>{
 const w=await valid(),o=run(w)
 expect(o.issues).toEqual([])
 expect(o.rows.map(a=>a.length)).toEqual([2,2,3,4,4])
 expect(o.rows[2][0].d.number).toBe('00000000000000000001')
 expect(o.rows[2][0].d.year).toBe('2025')
 expect(o.rows[3][0].d.invoiceNumber).toBe('00000000000000000001')
 expect(o.rows[1][0].d.unit).toBe('面')
 expect(Object.keys(units)).toHaveLength(78)
})

it('新版预检聚合数据类型、重复记录、字典值和数字位数问题',async()=>{
 const w=await valid()
 const contract=w.getWorksheet(tabs[0])!,invoice=w.getWorksheet(tabs[1])!,detail=w.getWorksheet(tabs[2])!
 contract.getCell('C3').value='20面'
 contract.getCell('E2').value='125万元'
 invoice.getCell('C2').value=12345678901234567000
 contract.getCell('K3').value=13812345678
 detail.getCell('F2').value=11500.12345
 contract.getCell('I3').value='2025-02-30'
 invoice.getCell('E4').value=2020
 detail.getCell('D5').value={error:'#VALUE!'}
 const o=run(w)
 expect(o.issues.map(i=>i.cell)).toEqual(expect.arrayContaining(['C3','E2','C2','K3','F2','E4','D5']))
 expect(log(o)).not.toContain('13812345678')
 expect(log(o)).toContain('20面')
 expect((await load(await report(o))).worksheets).toHaveLength(5)
 expect((await load(await annotated(await output(w),o.issues))).getWorksheet(tabs[0])!.getCell('C3').note).toBeTruthy()
})

it('E2002 按底层数值精度检查，并解释单元格格式只影响显示',async()=>{
 const w=await valid(),s=w.getWorksheet(tabs[1])!
 s.getCell('F3').value=5228.222
 s.getCell('F3').numFmt='#,##0.00'
 const issue=run(w).issues.find(x=>x.cell==='F3'&&x.code==='E2002')
 expect(issue).toBeDefined()
 expect(issue?.raw).toBe('5228.222')
 expect(issue?.why).toContain('含 3 位小数')
 expect(issue?.why).toContain('只影响显示效果')
 expect(issue?.fix).toContain('修正底层数值')
})

it('重新预检清除无标记记录的遗留红字和批注，只标记当前错误',async()=>{
 const w=await valid(),invoice=w.getWorksheet(tabs[1])!,legacy=invoice.getCell('G2'),current=invoice.getCell('F3')
 legacy.font={...(legacy.font||{}),color:{argb:'FFFF0000'}}
 legacy.note='数据预检错误\n旧版本遗留批注'
 current.value=5228.222;current.numFmt='#,##0.00'
 const firstIssues=run(w).issues.filter(x=>x.cell==='F3')
 const first=await updatePreflightAnnotations(await output(w),firstIssues)
 let saved=await load(first.bytes)
 expect(saved.getWorksheet(tabs[1])!.getCell('F3').font.color?.argb).toBe('FFFF0000')
 expect(saved.getWorksheet(tabs[1])!.getCell('F3').note).toBeTruthy()
 expect(saved.getWorksheet(tabs[1])!.getCell('G2').font.color?.argb).toBe('FF000000')
 expect(saved.getWorksheet(tabs[1])!.getCell('G2').note).toBeUndefined()
 saved.getWorksheet(tabs[1])!.getCell('F3').value=5228.22
 const nextIssues=run(saved).issues.filter(x=>x.cell==='F3')
 const second=await updatePreflightAnnotations(await output(saved),nextIssues,first.marks)
 saved=await load(second.bytes)
 expect(saved.getWorksheet(tabs[1])!.getCell('F3').font.color?.argb).toBe('FF000000')
 expect(saved.getWorksheet(tabs[1])!.getCell('F3').note).toBeUndefined()
 expect(saved.getWorksheet(tabs[1])!.getCell('G2').font.color?.argb).toBe('FF000000')
})

it('发票物资明细单价最多保留4位小数',async()=>{
 const w=await valid(),s=w.getWorksheet(tabs[2])!
 s.getCell('F2').value=45964.6017
 expect(run(w).issues.some(i=>i.cell==='F2'&&i.code==='E2002')).toBe(false)
 s.getCell('F2').value=45964.60172
 expect(run(w).issues).toContainEqual(expect.objectContaining({cell:'F2',field:'单价（不含税）',code:'E2002',level:'ERROR'}))
})

it('新版模板保留发票号码关联列并移除旧发票物资明细列',async()=>{
 const w=await load(await output(await template(cfg,true)))
 expect(w.getWorksheet(tabs[1])!.columnCount).toBe(12)
 expect(w.getWorksheet(tabs[2])!.getCell('A1').text.replace(/^\*/, '')).toBe('发票号码')
 expect(w.getWorksheet(tabs[1])!.getCell('J1').text.replace(/^\*/, '')).toBe('发票附件')
})

it('数字字段归一化数值样式文本，并尊重显式文本和日期格式',async()=>{
 const w=await valid(),h=w.getWorksheet(tabs[0])!
 h.getCell('C2').value='37';h.getCell('C2').numFmt='General'
 expect(run(w).issues.some(x=>x.cell==='C2'&&x.code==='E1010')).toBe(false)
 h.getCell('C2').numFmt='@'
 expect(run(w).issues).toContainEqual(expect.objectContaining({cell:'C2',code:'E1010',actual:'文本',expected:'数值'}))
 h.getCell('C2').numFmt='yyyy-mm-dd'
 expect(run(w).issues).toContainEqual(expect.objectContaining({cell:'C2',code:'E1010',actual:'文本'}))
})

it('预检标注先清理旧单元格，再只标记本次错误',async()=>{
 const w=await valid(),h=w.getWorksheet(tabs[0])!,cell=h.getCell('C2')
 cell.value='三十七';cell.note='人工原批注';cell.font={...(cell.font||{}),color:{argb:'FF000000'}}
 const originalFont=JSON.parse(JSON.stringify(cell.font)),firstIssues=run(w).issues.filter(x=>x.cell==='C2')
 const first=await updatePreflightAnnotations(await output(w),firstIssues)
 expect(first.marks).toHaveLength(1)
 let saved=await load(first.bytes),marked=saved.getWorksheet(tabs[0])!.getCell('C2')
 expect(marked.font.color?.argb).toBe('FFFF0000');expect(String(marked.note)).toContain(firstIssues[0].why)
 marked.value='37';saved.getWorksheet(tabs[0])!.getCell('E2').value='金额不明'
 const newIssues=run(saved).issues.filter(x=>x.cell==='E2')
 const second=await updatePreflightAnnotations(await output(saved),newIssues,first.marks)
 saved=await load(second.bytes)
 const restored=saved.getWorksheet(tabs[0])!.getCell('C2'),newMark=saved.getWorksheet(tabs[0])!.getCell('E2')
 expect(restored.font).toEqual(originalFont);expect(restored.note).toBe('人工原批注')
 expect(newMark.font.color?.argb).toBe('FFFF0000');expect(String(newMark.note)).toContain(newIssues[0].why)
 expect(second.marks.map(x=>x.cell)).toEqual(['E2'])
})

it('数字字段依据公式结果识别数值和错误值',async()=>{
 const w=await valid(),cell=w.getWorksheet(tabs[0])!.getCell('C2')
 cell.value={formula:'1+36',result:37}
 expect(run(w).issues.some(x=>x.cell==='C2'&&x.code==='E1010')).toBe(false)
 cell.value={formula:'1+36',result:'37'}
 expect(run(w).issues.some(x=>x.cell==='C2'&&x.code==='E1010')).toBe(false)
 cell.value={formula:'1/0',result:{error:'#DIV/0!'}} as any
 expect(run(w).issues).toContainEqual(expect.objectContaining({cell:'C2',code:'E1010',actual:'公式错误或非预期公式'}))
})

it('税率的数字文本和百分比文本均检查最多两位小数',async()=>{
 const w=await valid(),rate=w.getWorksheet(tabs[2])!.getCell('H2')
 rate.value='0.13';expect(run(w).issues.some(x=>x.cell==='H2'&&x.code==='E2002')).toBe(false)
 rate.value='0.123';expect(run(w).issues).toContainEqual(expect.objectContaining({cell:'H2',code:'E2002',expected:'2位小数'}))
 rate.value='13%';expect(run(w).issues.some(x=>x.cell==='H2'&&x.code==='E2002')).toBe(false)
 rate.value='13.123%';expect(run(w).issues).toContainEqual(expect.objectContaining({cell:'H2',code:'E2002',expected:'2位小数'}))
})

it('数字字段不接受混合文本、范围值或空值',async()=>{
 const w=await valid(),s=w.getWorksheet(tabs[0])!
 for(const v of ['二十','20面','20A','20-30','1,200台','1e2','--']){
  s.getCell('C2').value=v
  expect(run(w).issues.some(i=>i.cell==='C2'&&i.level==='ERROR'),String(v)).toBe(true)
 }
})

it('重复合同、重复发票号码、公式和隐藏行均能定位',async()=>{
 const w=await valid()
 w.getWorksheet(tabs[0])!.getRow(2).hidden=true
 w.getWorksheet(tabs[0])!.getCell('C2').value={formula:'1+1',result:2}
 w.getWorksheet(tabs[1])!.getCell('C4').value='00000000000000000001'
 w.getWorksheet(tabs[0])!.getCell('A3').value=w.getWorksheet(tabs[0])!.getCell('A2').text
 const o=run(w)
 expect(o.issues.map(x=>x.code)).toEqual(expect.arrayContaining(['E6001','E6008']))
 expect(o.issues.some(x=>x.cell==='C2'&&x.code==='E1010')).toBe(false)
})

it('网页字段和新版列顺序保持一致',async()=>{
 const w=await valid()
 expect(w.worksheets.map(s=>s.name)).toEqual(['填写说明','合同信息','发票信息','发票物资明细','基础字典'])
 const headers=(s:Excel.Worksheet)=>Array.from({length:s.columnCount},(_,i)=>s.getColumn(i+1)).filter(col=>!col.hidden).map(col=>s.getCell(1,col.number).text.replace(/^\*/,''))
 const h=w.getWorksheet(tabs[0])!,v=w.getWorksheet(tabs[1])!,d=w.getWorksheet(tabs[2])!
 expect(headers(h)).toEqual('合同名称 产品型号 销售数量 计量单位 合同金额（万元） 业绩类型 业主单位类别 业主单位名称 合同签订日期 业主联系人 业主联系电话 销售合同附件 备注'.split(' '))
 expect(headers(v)).toEqual('发票类型 发票代码 发票号码 开票日期 开票年份 开具金额（不含税/元） 开具金额（含税/元） 购买方名称 销售方名称 发票附件 查验结果截图 销售方名称不一致证明材料'.split(' '))
 expect(headers(d).slice(0,10)).toEqual('发票号码 货物或应税劳务、服务名称 规格型号 单位 数量 单价（不含税） 金额（不含税） 税率（%） 税额 金额（含税）'.split(' '))
 expect(v.getCell('B2').numFmt).toBe('@');expect(v.getCell('C2').numFmt).toBe('@')
 expect(v.getCell('E2').formula).toContain('YEAR(D2)')
 expect(v.getCell('J2').value).toBeTruthy();expect(v.getCell('K2').value).toBeTruthy();expect(h.getCell('E2').value).toBe(3.39)
})

it('纸质票校验代码，数电票不要求代码',async()=>{
 const w=await valid(),v=w.getWorksheet(tabs[1])!
 v.getCell('A3').value=cfg.dictionaries.invoiceTypes[0];v.getCell('B3').value='00000002'
 expect(run(w).issues.some(x=>x.cell==='B3'&&x.code==='E3001')).toBe(true)
 v.getCell('B3').value='0000000000';expect(run(w).issues).toEqual([])
 v.getCell('B2').value='123';expect(run(w).issues.some(x=>x.cell==='B2'&&x.code==='E3001')).toBe(true)
})

it('合同名称重复时所有冲突行均报错',async()=>{
 const w=await valid(),h=w.getWorksheet(tabs[0])!
 h.getCell('A3').value=h.getCell('A2').value
 const o=run(w)
 expect(o.issues.filter(i=>i.code==='E6008'&&i.field==='合同名称').map(i=>i.cell)).toEqual(['A2','A3'])
})

it('预检保留字典值匹配并允许复制粘贴覆盖下拉规则',async()=>{
 const w=await valid(),h=w.getWorksheet(tabs[0])!
 h.getCell('F256').dataValidation={type:'list',formulae:['"旧选项"']}
 const o=run(w);expect(o.issues.some(x=>x.code==='E7013')).toBe(false);expect(o.issues).toEqual([])
 h.getCell('F2').value='未配置选项'
 const bad=run(w);expect(bad.issues.some(x=>x.code==='E7002'&&x.field==='业绩类型')).toBe(true)
})

it('附件检查作为独立流程记录缺失附件，整表预检本身不检查附件内容',async()=>{
 const w=await valid(),o=run(w)
 expect(o.issues).toEqual([])
 await inspect(o,new Map())
 expect(o.issues.filter(x=>x.code==='E5001').length).toBeGreaterThan(0)
 o.pass=true;await saveAudit({} as any,o)
 expect(o.pass).toBe(false);expect(o.issues.at(-1)?.code).toBe('E9002')
})
