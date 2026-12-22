import fs from 'node:fs/promises'
import path from 'node:path'
import {chromium} from 'playwright'
import {existsSync} from 'node:fs'
import {local} from './local'
import {audit,bookBytes,digest,index,inspect} from '../src/library'
import {load,output,report,columns} from '../src/excel'
import {blank,defaults,title,ruleVersion,tabs} from '../src/model'
import {validate} from '../src/check'
import {scanProjects} from '../src/project'
import {synchronizeWorkbookAttachments} from '../src/attachment-sync'

const rootPath=process.argv[2]
if(!rootPath)throw Error('请传入资料库绝对路径')
const outPath=path.resolve('artifacts/precheck-review-20261216')
await fs.mkdir(outPath,{recursive:true})
const root=local(rootPath),config=defaults(),before=await bookBytes(root),hash=digest(before)
const executable=chromium.executablePath()
const browser=await chromium.launch({headless:true,executablePath:existsSync(executable)?executable:'C:/Program Files/Google/Chrome/Application/chrome.exe'})
try{
 const decoder=await browser.newPage()
 // Use the browser's real decoder because Node does not implement createImageBitmap.
 globalThis.createImageBitmap=(async(blob:Blob)=>{
  const bytes=Array.from(new Uint8Array(await blob.arrayBuffer()))
  const dimensions=await decoder.evaluate(async bytes=>{
   const image=await createImageBitmap(new Blob([new Uint8Array(bytes)]))
   const size={width:image.width,height:image.height};image.close();return size
  },bytes)
  return {...dimensions,close(){}} as ImageBitmap
 }) as typeof createImageBitmap
const current=await audit(root,config,console.log)
const scan=await scanProjects(root),workbook=await load(before)
const sync=await synchronizeWorkbookAttachments(root,config,workbook,scan,{existingOnly:true})
const simulated=blank();validate(workbook,config,simulated);await inspect(simulated,await index(root));simulated.pass=simulated.issues.every(i=>i.level==='WARNING')
const oldDir=path.join(rootPath,'02_录入结果/数据预检'),oldFiles=(await fs.readdir(oldDir)).filter(n=>/^CHECK-.*\.xlsx$/.test(n)).sort()
const previous=await load(new Uint8Array(await fs.readFile(path.join(oldDir,oldFiles.at(-1)!))))
const oldIssues:any[]=[]
for(const sheet of previous.worksheets){if(sheet.getCell('A1').text===columns[0]&&sheet.getCell('B1').text===columns[1])sheet.eachRow((row,n)=>{if(n>1&&row.getCell(2).text)oldIssues.push(Object.fromEntries(columns.map((k,i)=>[k,row.getCell(i+1).text])))})}
const invoice=workbook.getWorksheet(tabs[1])!
const invoiceRows=[2,3,4].map(n=>({row:n,type:invoice.getCell('A'+n).text,number:invoice.getCell('C'+n).text,numberStorage:typeof invoice.getCell('C'+n).value,numberLength:invoice.getCell('C'+n).text.length,screenBefore:(current.rows[2].find(r=>r.r===n)?.d.screenFile||''),screenAfter:invoice.getCell('L'+n).text}))
if(digest(await bookBytes(root))!==hash)throw Error('源工作簿发生变化')
const data={ruleVersion,rootPath,configuration:'defaults()',sourceWorkbookUnchanged:true,sourceHash:hash,previousReport:oldFiles.at(-1),oldIssues,current:{pass:current.pass,issues:current.issues,attachmentCount:current.attachments.length},syncSimulation:sync,afterPathSyncSimulation:{pass:simulated.pass,issues:simulated.issues,attachmentCount:simulated.attachments.length},invoiceRows,projects:scan.projects}
await fs.writeFile(path.join(outPath,'review.json'),JSON.stringify(data,null,2))
await fs.writeFile(path.join(outPath,'新规则实际总表复核.xlsx'),await report(current))
await fs.writeFile(path.join(outPath,'附件关联模拟复核.xlsx'),await report(simulated))
await fs.writeFile(path.join(outPath,'南网业绩申报总表_附件关联修正版.xlsx'),await output(workbook))
const saved=await load(new Uint8Array(await fs.readFile(path.join(outPath,'南网业绩申报总表_附件关联修正版.xlsx'))))
const original=await load(before),changes:any[]=[]
for(const sheet of original.worksheets){const next=saved.getWorksheet(sheet.name)!;sheet.eachRow((row,n)=>row.eachCell({includeEmpty:true},(cell,col)=>{const other=next.getCell(n,col);if(JSON.stringify(cell.value)!==JSON.stringify(other.value))changes.push({sheet:sheet.name,cell:cell.address,before:cell.value,after:other.value})}))}
if(changes.length!==2||changes.some(change=>change.sheet!==tabs[1]||!['L3','L4'].includes(change.cell)))throw Error('修正版存在预期外的单元格修改')
await fs.writeFile(path.join(outPath,'workbook-changes.json'),JSON.stringify(changes,null,2))
const reread=blank();validate(saved,config,reread);await inspect(reread,await index(root));reread.pass=reread.issues.every(i=>i.level==='WARNING')
if(!reread.pass||reread.issues.length)throw Error('修正版复读全量预检未通过')
await fs.writeFile(path.join(outPath,'修正版总表预检报告.xlsx'),await report(reread))
await fs.writeFile(path.join(outPath,'reread-verification.json'),JSON.stringify({pass:reread.pass,issues:reread.issues,attachments:reread.attachments.length,changedCells:changes.map(x=>x.sheet+'!'+x.cell),sourceWorkbookUnchanged:digest(await bookBytes(root))===hash},null,2))
console.log(JSON.stringify({oldCount:oldIssues.length,currentIssues:current.issues,simulation:sync,afterSyncIssues:simulated.issues,afterSyncPass:simulated.pass,invoiceRows,changes},null,2))
}finally{await browser.close()}
