import {describe,it,expect} from 'vitest'
import Excel from 'exceljs'
import {sampleConfig,sampleRows,tabs,fields,blank} from '../src/model'
import {template} from '../src/excel'
import {validate} from '../src/check'
import {matchingFiles} from '../src/relations'

const config=sampleConfig();config.supplier='蟹老板测试电气有限公司'
async function workbook(){
 const book=await template(config),rows=sampleRows(config)
 rows.forEach((sheet,index)=>sheet.forEach((values,row)=>values.forEach((value,col)=>{if(value!==null)book.getWorksheet(tabs[index])!.getCell(row+2,col+1).value=typeof value==='string'?value.replaceAll('示例','蟹老板测试').replace('DEMO-','XS-'):value})))
 return book
}
function scan(book:Excel.Workbook){const result=blank();validate(book,config,result);return result}
describe('附件路径兼容与项目作用域关联',()=>{
 it('保留 HT0001/ 与 HT0001/FP000001.pdf 的旧版相对路径关联',async()=>{
  const result=scan(await workbook())
  expect(result.issues).toEqual([])
  expect(result.rows[2].map(row=>row.d.ht)).toEqual(['HT0001','HT0001','HT0002'])
 })
 it('项目路径相同 HT 编号时按项目文件夹分别关联',async()=>{
  const book=await workbook(),contractField=fields(config)[0].findIndex(field=>field.k==='contractFile')+1,invoiceField=fields(config)[1].findIndex(field=>field.k==='invoiceFile')+1
  const contracts=book.getWorksheet(tabs[0])!,invoices=book.getWorksheet(tabs[1])!
  contracts.getCell(2,contractField).value='项目甲/01_合同附件/HT0001/'
  contracts.getCell(3,contractField).value='项目乙/01_合同附件/HT0001/'
  invoices.getCell(2,invoiceField).value='项目甲/02_发票附件/HT0001/FP000001.pdf'
  invoices.getCell(3,invoiceField).value='项目甲/02_发票附件/HT0001/FP000002.pdf'
  invoices.getCell(4,invoiceField).value='项目乙/02_发票附件/HT0001/FP000003.pdf'
  const result=scan(book)
  expect(result.issues).toEqual([])
  expect(result.rows[2].map(row=>row.d.ht)).toEqual(['HT0001','HT0001','HT0002'])
 })
 it('同一项目的多份合同附件合并在一格后仍能关联发票',async()=>{
  const book=await workbook(),contractField=fields(config)[0].findIndex(field=>field.k==='contractFile')+1,invoiceField=fields(config)[1].findIndex(field=>field.k==='invoiceFile')+1
  const contracts=book.getWorksheet(tabs[0])!,invoices=book.getWorksheet(tabs[1])!
  contracts.getCell(2,contractField).value='01_项目数据/项目甲/01_合同附件/合同A.pdf;01_项目数据/项目甲/01_合同附件/合同B.pdf'
  invoices.getCell(2,invoiceField).value='01_项目数据/项目甲/02_发票附件/发票_01/01_发票附件/发票A.pdf'
  invoices.getCell(3,invoiceField).value='01_项目数据/项目甲/02_发票附件/发票_02/01_发票附件/发票B.pdf'
  const result=scan(book)
  expect(result.issues).toEqual([])
  expect(result.rows[2].slice(0,2).map(row=>row.d.ht)).toEqual(['HT0001','HT0001'])
 })
 it('扫描路径精确区分相邻合同编号并识别完整项目路径',()=>{
  const paths=['项目甲/02_发票附件/HT0001/a.pdf','项目甲/02_发票附件/HT00010/b.pdf','02_发票附件/HT0001/c.pdf']
  expect(matchingFiles(paths,1,{invoiceFile:'项目甲/02_发票附件/HT0001/'}).files).toEqual([paths[0]])
  expect(matchingFiles(paths,1,{invoiceFile:'HT0001/'}).files).toEqual([paths[2]])
 })
})

