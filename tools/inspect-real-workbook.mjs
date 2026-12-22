import fs from 'node:fs/promises'
import Excel from 'exceljs'
const p='C:/Users/wyfhw/Desktop/新建文件夹 (4)/南网2027年度业绩资料库/南网业绩申报总表.xlsx'
const b=await fs.readFile(p)
const w=new Excel.Workbook(); await w.xlsx.load(b)
console.log(JSON.stringify({worksheets:w.worksheets.map(s=>({name:s.name,state:s.state,rowCount:s.rowCount,columnCount:s.columnCount,actualRowCount:s.actualRowCount,actualColumnCount:s.actualColumnCount,merges:s.model.merges?.length||0}))},null,2))
for(const s of w.worksheets){
 console.log('\n### '+s.name)
 const max=Math.min(s.rowCount,8)
 for(let r=1;r<=max;r++){
  const vals=[]
  for(let c=1;c<=Math.min(s.columnCount,20);c++) vals.push(s.getCell(r,c).text)
  console.log(r, JSON.stringify(vals))
 }
}
