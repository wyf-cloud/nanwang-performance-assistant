import {describe,it,expect} from 'vitest'
import Excel from 'exceljs'
import {defaults,sampleConfig,guide,tabs,version,units} from '../src/model'
import {migrated,output,load} from '../src/excel'
const fixture=async(demo=false)=>{const w=new Excel.Workbook();await w.xlsx.readFile(`tests/fixtures/legacy-1.5${demo?'-demo':''}.xlsx`);return w}
describe('旧版七表迁移',()=>{
 it('空白正式表迁移后只有五张表，原表保持完整',async()=>{
  const old=await fixture(),next=await migrated(old,defaults())
  expect(next.worksheets.map(s=>s.name)).toEqual([guide,...tabs,'基础字典'])
  expect(next.getWorksheet(guide)!.getCell('B2').text).toBe(`NW:${version}:DATA`)
  expect(old.worksheets.length).toBe(7)
 })
 it('保留金额单位、前导零、附件路径和明细归属',async()=>{
  const old=await fixture(true);old.subject='正式';old.getWorksheet(guide)!.getCell('B2').value='NW:1.5:DATA'
  for(const name of ['合同信息','品类业绩','发票信息','发票物资明细','品类明细及标签']){const sheet=old.getWorksheet(name)!;for(let r=3;r<=sheet.rowCount;r++)sheet.getRow(r).values=[]}
  const w=await load(await output(await migrated(old,sampleConfig())))
  const contract=w.getWorksheet(tabs[0])!,bill=w.getWorksheet(tabs[1])!,detail=w.getWorksheet(tabs[2])!
  expect(contract.getCell('E2').value).toBe(3.39)
  expect(contract.getCell('B2').text).toBe('KYN28A-12')
  expect(contract.getCell('C2').value).toBe(2)
  expect(contract.getCell('D2').text).toBe('面')
  expect(contract.getCell('L2').text).toBe('HT0001/')
  expect(bill.getCell('C2').text).toBe('00000000000000000001')
  expect(bill.getCell('J2').text).toBe('HT0001/FP000001.*')
  expect(bill.getCell('K2').text).toBe('HT0001/FP000001.*')
  expect(detail.getCell('B2').text).toBe('高压开关柜')
  expect(detail.getCell('K2').text).toBe('10kV')
 })
 it('同一合同有多条业绩时停止迁移且保留原件',async()=>{
  const old=await fixture(true);old.subject='正式';old.getWorksheet(guide)!.getCell('B2').value='NW:1.5:DATA'
  const sheet=old.getWorksheet('品类业绩')!;sheet.getCell('B3').value=sheet.getCell('B2').value
  await expect(migrated(old,defaults())).rejects.toThrow(/多条关联/)
  expect(old.worksheets.length).toBe(7)
 })
 it('新版本同步时保留折叠字段和选定品类',async()=>{
  const old=await fixture(),w=await migrated(old,sampleConfig())
  const cat=Object.keys(units)[63]
  w.getWorksheet(guide)!.getCell('B3').value=cat
  w.getWorksheet(tabs[0])!.getCell('N2').value=cat
  w.getWorksheet(tabs[1])!.getCell('B2').value='0000000000'
  const next=await migrated(w,sampleConfig())
  expect(next.getWorksheet(guide)!.getCell('B3').text).toBe(cat)
  expect(next.getWorksheet(tabs[0])!.getCell('N2').text).toBe(cat)
  expect(next.getWorksheet(tabs[1])!.getCell('B2').text).toBe('0000000000')
 })
})
