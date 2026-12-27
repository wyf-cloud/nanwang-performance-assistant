import fs from 'node:fs/promises'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {PDFDocument} from 'pdf-lib'
import {defaults,sampleRows,tabs,title,dirs,units,guide,fields,type Config} from '../src/model'
import {init,bookBytes,write} from '../src/library'
import {load,output,template} from '../src/excel'
import {local} from './local'

export async function flowBook(c:Config=defaults()){
 const w=await template(c),category=Object.keys(units)[63],unit=units[category]
 w.getWorksheet(guide)!.getCell('B3').value=category
 sampleRows(c,true).forEach((rows,i)=>rows.forEach((values,n)=>values.forEach((v,j)=>{
  if(v!==null)w.getWorksheet(tabs[i])!.getCell(n+2,j+1).value=typeof v==='string'?v.replaceAll('示例','三江').replace('DEMO-','XS-'):v
 })))
 for(const row of [2,3])w.getWorksheet(tabs[0])!.getCell('D'+row).value=unit
 for(const row of [2,3,4,5])w.getWorksheet(tabs[2])!.getCell('C'+row).value=unit
 const screenCol=fields(c)[1].findIndex(f=>f.k==='screenFile')+1
 for(const row of [2,3,4]){const cell=w.getWorksheet(tabs[1])!.getCell(row,screenCol);cell.value=cell.text.replace('.png','.pdf')}
 return load(await output(w))
}
export async function flowFixture(p:string){
 await fs.mkdir(p,{recursive:true});const root=local(p),c=defaults()
 await init(root,c);await fs.writeFile(path.join(p,title),await output(await flowBook(c)));await fs.writeFile(path.join(p,'资料填写说明.txt'),(await fs.readFile(path.join(p,'资料填写说明.txt'),'utf8')).replaceAll('V1.8','V1.9').replace(/请在扩展侧栏[\s\S]*?同名子目录。/, '申报配置已内置在总表，无需单独设置。新建或打开资料库后，选择申报品类、填写总表并整理附件，保存关闭后直接预检。下拉选项见基础字典；更新模板请使用迁移模板并核对另存副本。'))
 const pdf=async(id:string)=>{const doc=await PDFDocument.create();doc.addPage().drawText('LOCAL TEST '+id);return doc.save()}
 for(const h of [1,2])await write(root,`${dirs[0]}/HT000${h}/合同.pdf`,await pdf('contract '+h))
 for(const n of [1,2,3])for(const i of [1,2])await write(root,`${dirs[i]}/HT000${n===3?2:1}/FP00000${n}.pdf`,await pdf('invoice '+n+' attachment '+i))
 return {root,c}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){await flowFixture(process.argv[2]);console.log('已生成本地流程测试资料')}
