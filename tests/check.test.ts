import {expect,it,describe} from 'vitest'
import {sampleRows,sampleConfig,tabs,blank,units} from '../src/model'
import {load,output,template,readRows,report,log,annotated} from '../src/excel'
import {validate} from '../src/check'
import {buildJobs} from '../src/jobs'
import {inspect,saveAudit,hash} from '../src/library'
import Excel from 'exceljs'
export const cfg=sampleConfig()
async function make(){const w=await template(setup);const rows=sampleRows();rows.forEach((rs,i)=>rs.forEach((vals,n)=>vals.forEach((v,j)=>{if(v!==null)w.getWorksheet(tabs[i])!.getCell(n+2,j+1).value=typeof v==='string'?v.replaceAll('示例','黄山').replace('DEMO-','XS-'):v})));return w}
const setup={...cfg,supplier:'黄山电气有限公司'}
async function valid(){const w=await make();return load(await output(w))}
function run(w:Excel.Workbook){const o=blank();validate(w,setup,o);return o}
it('生成、回读、复算自动列、保留20位票号及关联',async()=>{const w=await valid(),o=run(w);expect(o.issues).toEqual([]);expect(o.rows.map(a=>a.length)).toEqual([2,2,3,4,4]);expect(o.rows[2][0].d.number).toBe('00000000000000000001');expect(o.rows[2][0].d.year).toBe('2025');expect(o.rows[1][0].d.unit).toBe('面');expect(Object.keys(units)).toHaveLength(78)})
it('错误聚合、精确定位、脱敏日志、报告、标注副本',async()=>{const w=await valid();for(const [s,p,v] of [[0,'C3','20面'],[0,'E2','125万元'],[1,'C2',12345678901234567000],[0,'K3','13812345678a'],[2,'I2',11500],[2,'J4','00'],[0,'I3','2025-02-30'],[1,'E4',2020],[2,'D5',{error:'#VALUE!'}]] as const)w.getWorksheet(tabs[s])!.getCell(p).value=v
 const o=run(w);expect(o.issues.map(i=>i.cell)).toEqual(expect.arrayContaining(['C3','E2','C2','K3','I2','J4','I3','E4','D5']));expect(log(o)).not.toContain('13812345678');expect(log(o)).toContain('20面');expect((await load(await report(o))).worksheets).toHaveLength(5);expect((await load(await annotated(await output(w),o.issues))).getWorksheet(tabs[0])!.getCell('C3').note).toBeTruthy()})
it('发票物资明细单价最多保留4位小数',async()=>{const w=await valid(),s=w.getWorksheet(tabs[2])!;s.getCell('E2').value=45964.6017;expect(run(w).issues.some(i=>i.cell==='E2'&&i.code==='E2002'&&i.level==='ERROR')).toBe(false);s.getCell('E2').value=45964.60172;expect(run(w).issues).toContainEqual(expect.objectContaining({cell:'E2',field:'单价（不含税）',code:'E2002',level:'ERROR',fix:'核对原票，单价必须大于0，最多保留4位小数'}))})
it('禁止示例及表头篡改，空白模板不可通过',async()=>{const w=await load(await output(await template(cfg,true)));expect(run(w).issues.some(x=>x.code==='E1000')).toBe(true);w.getWorksheet(tabs[2])!.getCell('A1').value='错误列';expect(run(w).issues.some(x=>x.code==='E1001')).toBe(true);expect(run(await template(setup)).issues[0].code).toBe('E1004')})
it('数字不截取、含中文英文范围等逐条拒绝',async()=>{const w=await valid(),s=w.getWorksheet(tabs[0])!;for(const v of ['二十','20面',' 20','20A','20-30',-1,0,20.5,'1,200台','1e2','--',null]){s.getCell('C2').value=v;expect(run(w).issues.some(i=>i.cell==='C2'&&i.sheet===tabs[0]&&i.level==='ERROR'),String(v)).toBe(true)}})
it('重复、跨合同明细、票号冲突、公式、隐藏行都检查',async()=>{const w=await valid();w.getWorksheet(tabs[0])!.getRow(2).hidden=true;w.getWorksheet(tabs[0])!.getCell('C2').value={formula:'1+1',result:2};w.getWorksheet(tabs[1])!.getCell('J2').value=5000;w.getWorksheet(tabs[1])!.getCell('C4').value='00000000000000000001';expect(run(w).issues.map(x=>x.code)).toEqual(expect.arrayContaining(['E1011','E6001','E1010','E6002']))})
it('自动关联无需补编号；缺失附件及日志保存失败时整表阻断',async()=>{const w=await valid();const o=run(w);expect(o.rows[0][0].d.ht).toBe('HT0001');await inspect(o,new Map());expect(o.issues.filter(x=>x.code==='E5001')).toHaveLength(8);o.pass=true;await saveAudit({} as any,o);expect(o.pass).toBe(false);expect(o.issues.at(-1)?.code).toBe('E9002')})
it('网页字段、顺序、单位、长票号以及自动计算列',async()=>{
 const w=await valid();expect(w.worksheets.map(s=>s.name)).toEqual(['填写说明','合同信息','发票信息','发票物资明细','基础字典'])
 const headers=(s:Excel.Worksheet)=>Array.from({length:s.columnCount},(_,i)=>s.getColumn(i+1)).filter(col=>!col.hidden).map(col=>s.getCell(1,col.number).text.replace(/^\*/,''))
 const h=w.getWorksheet('合同信息')!,v=w.getWorksheet('发票信息')!
 expect(headers(h)).toEqual('合同名称 产品型号 销售数量 计量单位 合同金额（万元） 业绩类型 业主单位类别 业主单位名称 合同签订日期 业主联系人 业主联系电话 销售合同附件 备注'.split(' '))
 expect(headers(v)).toEqual('发票类型 发票代码 发票号码 开票日期 开票年份 开具金额（不含税/元） 开具金额（含税/元） 购买方名称 销售方名称 发票物资明细 发票附件 查验结果截图 销售方名称不一致证明材料'.split(' '))
 expect(v.getCell('B2').numFmt).toBe('@');expect(v.getCell('C2').numFmt).toBe('@');expect(v.getColumn(2).hidden).toBeFalsy();expect(v.getCell('E2').formula).toContain('YEAR(D2)');expect(v.getCell('J2').value).toBe(2);expect(h.getCell('E2').value).toBe(3.39)
 h.getCell('E2').value=3.390001;expect(run(w).issues.map(x=>x.code)).toEqual(['W2001']);expect(run(w).issues).toContainEqual(expect.objectContaining({code:'W2001',level:'WARNING'}));h.getCell('E2').value=3.3900001;expect(run(w).issues.some(x=>x.code==='E2002')).toBe(true)
})
it('销售数量差异显示合同总量与已关联明细数量，并可人工复核',async()=>{const w=await valid(),h=w.getWorksheet(tabs[0])!;h.getCell('C2').value=4;const issue=run(w).issues.find(x=>x.code==='E7009');expect(issue?.level).toBe('WARNING');expect(issue?.fix).toContain('合同销售数量 4');expect(issue?.fix).toContain('关联明细数量合计 3')})
it('纸质票校验代码；数电票不要求代码，按条数关联明细',async()=>{
 const w=await valid(),v=w.getWorksheet('发票信息')!,m=w.getWorksheet('发票物资明细')!;v.getCell('A3').value=cfg.dictionaries.invoiceTypes[0];v.getCell('C3').value='00000002'
 expect(run(w).issues.some(x=>x.cell==='B3'&&x.code==='E3002')).toBe(true);v.getCell('B3').value='0000000000';expect(run(w).issues).toEqual([])
 v.getCell('B2').value='0000000000';expect(run(w).issues.some(x=>x.cell==='B2'&&x.code==='E3002')).toBe(true)
})


it('合同名称重复时所有冲突行均报错并阻止预检通过',async()=>{const w=await valid(),h=w.getWorksheet(tabs[0])!;h.getCell('A3').value=h.getCell('A2').value;const o=run(w);expect(o.issues.some(i=>i.level==='ERROR')).toBe(true);expect(o.issues.filter(i=>i.code==='E6008'&&i.field==='合同名称').map(i=>i.cell)).toEqual(['A2','A3'])})
it('合同名称按首尾全角空格归一后查重',async()=>{const w=await valid(),h=w.getWorksheet(tabs[0])!;h.getCell('A3').value='　'+h.getCell('A2').text+'　';const o=run(w);expect(o.issues.filter(i=>i.code==='E6008'&&i.field==='合同名称').map(i=>i.cell)).toEqual(['A2','A3'])})


it.each([0,199,200])('合同备注 %i 字符允许通过长度预检',async length=>{
 const w=await valid(),h=w.getWorksheet(tabs[0])!;h.getCell('M2').value='备'.repeat(length)
 expect(run(w).issues).toEqual([])
})
it.each([201,501])('合同备注 %i 字符定位单元格并作为错误阻断队列',async length=>{
 const w=await valid(),h=w.getWorksheet(tabs[0])!;h.getCell('M2').value='备'.repeat(length)
 const o=run(w),issue=o.issues.find(x=>x.code==='E1012')
 expect(issue).toMatchObject({sheet:'合同信息',cell:'M2',field:'备注',level:'ERROR',expected:'不超过 200 字符'})
 expect(issue?.why).toContain(String(length));expect(issue?.fix).toContain('重新预检')
 o.pass=true
 expect(()=>buildJobs(o,Object.keys(units)[63])).toThrow('整表预检尚未通过')
 o.issues=[]
 expect(()=>buildJobs(o,Object.keys(units)[63])).toThrow(/第 2 行备注当前为/)
 expect(h.getCell('M2').text).toHaveLength(length)
})
it('总表备注输入验证采用200字符上限，并允许留空',async()=>{
 const w=await valid(),h=w.getWorksheet(tabs[0])!
 for(const address of ['M2','M5001'])expect(h.getCell(address).dataValidation).toMatchObject({type:'textLength',operator:'lessThanOrEqual',formulae:[200],allowBlank:true,errorStyle:'stop'})
})
