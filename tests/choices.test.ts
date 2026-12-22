import {describe,it,expect} from 'vitest'
import Excel from 'exceljs'
import {defaults,sampleConfig,performanceTypes,platformOwners,platformUnits,normalizeConfig,tabs,units} from '../src/model'
import {template,output,load,dictionary} from '../src/excel'
import {mergeChoices,mappedChoices,changeChoices,type ReadResult} from '../src/choices'
import {validate} from '../src/check'
import {blank} from '../src/model'

const category=Object.keys(units)[63]

function columnFor(book:Excel.Workbook, header:string){
 const sheet=book.getWorksheet('基础字典')!
 const index=(sheet.getRow(1).values as any[]).slice(1).findIndex((v:any)=>v===header)+1
 if(index<1)throw new Error('字典列不存在：'+header)
 return Array.from({length:sheet.rowCount-1},(_,i)=>sheet.getCell(i+2,index).text).filter(Boolean)
}

describe('平台下拉选项同步与模板一致性',()=>{
 it('保留平台选项的原文和顺序，并在分阶段读取时只更新识别字段',()=>{
  const c=sampleConfig(),other=Object.keys(c.categories)[1]
  c.categories[other].tags[0].options=['35kV']
  const read:ReadResult={page:'业绩统计表',category,options:{'业绩类型':['境外业绩','南网业绩'],'业主单位类别':['省级单位','直属单位'],'合同形式':['框架合同','订单'],'发票类型':['数电发票(不含发票代码)'],'计量单位':['台','套'],'标签：电压等级':['35kV','10kV']},warnings:[]}
  const next=mergeChoices(c,category,read)
  expect(next.types).toEqual(read.options['业绩类型'])
  expect(next.owners).toEqual(read.options['业主单位类别'])
  expect(next.categories[category].unitChoices).toEqual(['台','套'])
  expect(next.categories[category].tags[0].options).toEqual(['35kV','10kV'])
  expect(next.categories[other].tags[0].options).toEqual(['35kV'])
  expect(next.dictionaries.invoiceTypes).toEqual(read.options['发票类型'])
  expect(next.dictionaries.invoiceNumberLengths['纸质发票/电子发票(含发票代码)']).toBeUndefined()
  expect(next.dictionaries.invoiceNumberLengths['数电发票(不含发票代码)']).toEqual([20])
  expect(next.dictionaries.contractForms).toEqual(['框架合同','订单'])
 })

 it('忽略页面品类差异，但仍拒绝空项和重复项',()=>{
  const c=sampleConfig()
  expect(mergeChoices(c,category,{page:'业绩统计表',category:'不同品类',options:{'计量单位':['台']},warnings:[]}).categories[category].unitChoices).toEqual(['台'])
  expect(()=>mergeChoices(c,category,{page:'业绩统计表',options:{'业绩类型':['南网业绩','南网业绩']},warnings:[]})).toThrow(/重复/)
  expect(()=>mergeChoices(c,category,{page:'业绩统计表',options:{'业绩类型':['']},warnings:[]})).toThrow(/为空/)
  const mapped=mappedChoices(c,category)
  expect(mapped.contract['计量单位']).toEqual(platformUnits)
  expect(mapped.detail['电压等级']).toEqual(['10kV'])
  expect(mappedChoices(c,Object.keys(c.categories)[1]).detail['电压等级']).toEqual(['10kV'])
 })

 it('默认业绩类型顺序固定，旧配置升级且未知版本被拒绝',()=>{
  expect(defaults().types).toEqual(performanceTypes)
  expect(sampleConfig().types).toEqual(performanceTypes)
  expect(performanceTypes).toEqual(['南网业绩','其他国内业绩','境外业绩','国网业绩'])
  const legacy={...sampleConfig(),configVersion:1,dropdownRevision:0,types:['示例销售'],owners:['示例业主类别']}
  const upgraded=normalizeConfig(legacy)
  expect(upgraded.types).toEqual(performanceTypes)
  expect(upgraded.owners).toEqual(platformOwners)
  expect(()=>normalizeConfig({...defaults(),configVersion:3})).toThrow(/版本不兼容/)
 })

 it('正式表和填写样例写入同一套选项及精确顺序，含各业务下拉数据验证',async()=>{
  const c=sampleConfig()
  c.types=['境外业绩','南网业绩','国网业绩','其他国内业绩']
  c.owners=['省级单位','直属单位']
  c.dictionaries.contractForms=['框架合同','采购订单']
  c.dictionaries.invoiceTypes=['专用数电票','通用纸票']
  c.dictionaries.invoiceCodePresence={'专用数电票':'不适用','通用纸票':'必填'}
  c.dictionaries.invoiceNumberLengths={'专用数电票':[20],'通用纸票':[8]}
  const names=[await template(c),await template(c,true)]
  for(const raw of names){
   const w=await load(await output(raw))
   expect(columnFor(w,'业绩类型')).toEqual(c.types)
   expect(columnFor(w,'业主单位类别')).toEqual(c.owners)
   expect(columnFor(w,'发票类型')).toEqual(c.dictionaries.invoiceTypes)
   for(const [i,cell] of [[0,'F2'],[0,'G2'],[0,'D2'],[0,'N2'],[1,'A2'],[2,'J2']] as const){
    const dv=w.getWorksheet(tabs[i])!.getCell(cell).dataValidation;expect(dv.type).toBe('list');expect(dv.formulae[0]).toContain('基础字典')
   }
   expect(JSON.stringify(w.worksheets.map(s=>s.getSheetValues())).includes('示例销售')).toBe(false)
  }
 })

 it('配置选项变化或缺项时阻断预检并报告字典或配置错误',async()=>{
  const c=sampleConfig(),w=await template(c)
  w.getWorksheet('基础字典')!.getCell('C2').value='平台选项已变'
  const changed=blank();validate(w,c,changed)
  expect(changed.issues.some(x=>x.code==='E7012'&&x.sheet==='基础字典')).toBe(true)
  const missingConfig={...defaults(),owners:[]},book=await template(missingConfig),missing=blank();validate(book,missingConfig,missing)
  expect(missing.issues.some(x=>x.code==='E7011')).toBe(true)
  const invalid=await template(c);invalid.getWorksheet(tabs[0])!.getCell('F2').value='未配置选项'
  const invalidResult=blank();validate(invalid,c,invalidResult)
  expect(invalidResult.issues.some(x=>x.code==='E7002'&&x.field==='业绩类型')).toBe(true)
 })

 it('填写样例的品类单位与自动带出单位一致，即使平台默认单位排在第二项',async()=>{
  const c=sampleConfig()
  c.categories[category].unitChoices=['台',units[category]]
  const w=await template(c,true),job=w.getWorksheet(tabs[0])!,detail=w.getWorksheet(tabs[2])!
  expect(job.getCell('D2').value).toBe(units[category])
  expect(detail.getCell('C2').text).toBe(units[category])
 })

 it('字典构造处理标签逗号和不同品类选项，多品类候选合并并由预检核对归属',()=>{
  const c=sampleConfig(),cats=Object.keys(c.categories)
  c.categories[cats[0]].tags[0].options=['10kV, 35kV','110kV']
  c.categories[cats[1]].tags[0].options=['35kV','220kV']
  const d=dictionary(c)
  expect(d.formula.get('tag:电压等级')).toContain('基础字典')
  const wPromise=template(c)
  return wPromise.then(w=>{
   const tags=w.getWorksheet(tabs[2])!
   expect(((tags as any).dataValidations.model as any)['J2:J5001']?.type).toBe('list')
   expect(d.columns.flat()).toContain('10kV, 35kV')
   expect(d.columns.flat()).toContain('220kV')
  })
 })
})

describe('内置规则与模板迁移',()=>{
 it('默认两份表的业务下拉一致，首行和第5001行均引用有序字典；旧占位值不进入选项',async()=>{
  const c=normalizeConfig({...defaults(),types:['示例销售'],owners:['示例业主类别']})
  const lists=dictionary(c)
  for(const sample of [false,true]){
   const w=await load(await output(await template(c,sample)))
   expect(columnFor(w,'业绩类型')).toEqual(performanceTypes)
   expect(columnFor(w,'申报品类')).toEqual(Object.keys(units))
   expect(columnFor(w,'计量单位')).toEqual(Object.values(units))
   expect(columnFor(w,'业主单位类别')).toEqual(platformOwners)
   expect(columnFor(w,'计量单位选项')).toEqual(platformUnits)
   expect(w.getWorksheet(tabs[0])!.getCell('H2').dataValidation?.type).not.toBe('list')
   expect(w.getWorksheet('填写说明')!.getCell('B9').text).toContain('下拉选项已内置')
   expect(JSON.stringify(w.worksheets.map(s=>s.getSheetValues()))).not.toMatch(/示例销售|示例业主类别/)
   const bindings:[number,string,string][]=[[0,'F','type'],[0,'G','ownerType'],[0,'D','unit'],[1,'A','invoiceType']]
   expect(w.getWorksheet('填写说明')!.getCell('B3').dataValidation.formulae[0]).toBe(lists.formula.get('cat'))
   for(const [idx,col,k] of bindings)for(const n of [2,5001]){
    const rule=w.getWorksheet(tabs[idx])!.getCell(col+n).dataValidation
    expect(rule.type).toBe('list');expect(rule.formulae[0]).toEqual(lists.formula.get(k))
   }
   expect(w.getWorksheet(tabs[0])!.getCell('F2').text).toBe(sample?'南网业绩':'')
   if(sample)expect(w.getWorksheet(tabs[1])!.getCell('C2').text).toBe('00000000000000000001')
  }
 })
 it('识别新标签、独立明细单位和平台品类顺序，按关联 ID 处理明细单位',async()=>{
  const base=sampleConfig(),other=Object.keys(base.categories)[1]
  const c=mergeChoices(base,category,{page:'发票物资明细',category,warnings:[],options:{'申报品类':[other,category],'明细单位':['件','面'],'标签：防护等级':['IP 54','IP65'],'计量单位':['面','套']}})
  expect(mappedChoices(c,category).detail).toEqual({'电压等级':['10kV'],'防护等级':['IP 54','IP65'],'单位':['件','面']})
  expect(mappedChoices(c,other).detail['单位']).toBeUndefined()
  expect(()=>changeChoices(c,'申报品类',category,['批次外的品类'])).toThrow(/未收录/)
  const w=await load(await output(await template(c,true)))
  expect(columnFor(w,'申报品类')).toEqual([other,category])
  expect(columnFor(w,'发票明细单位')).toEqual(['件','面'])
  expect(columnFor(w,'标签选项：防护等级')).toEqual(['IP 54','IP65'])
  const dv=w.getWorksheet(tabs[2])!.getCell('C5001').dataValidation
  expect(dv.formulae[0]).toContain('基础字典')
  expect(w.getWorksheet(tabs[2])!.getCell('K2').dataValidation.formulae[0]).toContain('基础字典')
  const bad=blank();w.getWorksheet(tabs[2])!.getCell('C5').value='箱';validate(w,c,bad)
  expect(bad.issues).toContainEqual(expect.objectContaining({code:'E7014',cell:'C5'}))
 })
 it('预检识别字典正确但中途某行下拉被改写的情况',async()=>{
  const c=sampleConfig(),w=await load(await output(await template(c))),o=blank()
  w.getWorksheet(tabs[0])!.getCell('F256').dataValidation={type:'list',formulae:['"旧选项"']}
  validate(w,c,o);expect(o.issues).toContainEqual(expect.objectContaining({code:'E7013',field:'业绩类型',cell:'F256'}))
 })
})
