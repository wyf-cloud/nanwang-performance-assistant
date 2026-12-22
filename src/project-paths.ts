import type Excel from 'exceljs'
import {fields,projectDataDir,tabs,type Config} from './model'
import type {Root} from './library'
import type {ProjectScan} from './project'
import {fileKeys} from './relations'

const clean=(value:string)=>value.trim().replaceAll('\\','/').replace(/^(\.\/)+/,'').split('/').filter(Boolean).join('/')
const key=(value:string)=>clean(value).toLocaleLowerCase('en-US')
async function exists(root:Root,path:string){
 const parts=clean(path).split('/')
 if(!path.trim()||/^[\\/]/.test(path)||parts.some(p=>p==='..')||path.includes(':'))return false
 try{
  for(const part of parts.slice(0,-1))root=await root.getDirectoryHandle(part)
  const name=parts.at(-1)!
  try{await root.getDirectoryHandle(name)}catch(e:any){if(e.name!=='TypeMismatchError'&&e.name!=='NotFoundError')throw e;await root.getFileHandle(name)}
  return true
 }catch(e:any){if(e.name==='NotFoundError'||e.name==='TypeMismatchError')return false;throw e}
}
// Rewrite only a confirmed move from a former root project to the same project
// under 01_项目数据. Never guess by HT number, invoice number, or filename.
export async function refreshWorkbookProjectPaths(root:Root,c:Config,w:Excel.Workbook,scan:ProjectScan){
 const moves:{before:string;after:string}[]=[]
 for(const project of scan.projects){
  if(!project.path.startsWith(projectDataDir+'/'))continue
  const before=project.path.slice(projectDataDir.length+1)
  if(before&&!await exists(root,before))moves.push({before,after:project.path})
 }
 moves.sort((a,b)=>b.before.length-a.before.length)
 let updated=0,updatedPaths=0
 const defs=fields(c),cache=new Map<string,boolean>()
 for(const sheetIndex of [0,1]){
  const sheet=w.getWorksheet(tabs[sheetIndex]);if(!sheet)continue
  const columns=defs[sheetIndex].map((field,index)=>fileKeys.includes(field.k)?index+1:0).filter(Boolean)
  for(let row=2;row<=sheet.rowCount;row++)for(const column of columns){
   const cell=sheet.getCell(row,column)
   if(typeof cell.value!=='string'||!cell.value.trim())continue
   const values=cell.value.split(/([;；])/);let changed=false
   for(let i=0;i<values.length;i+=2){
    const value=clean(values[i]);if(!value||/^[\\/]/.test(values[i].trim())||value.includes(':')||value.split('/').includes('..'))continue
    const move=moves.find(m=>key(value).startsWith(key(m.before)+'/'));if(!move)continue
    const target=move.after+value.slice(move.before.length)
    if(!cache.has(target))cache.set(target,await exists(root,target))
    if(!cache.get(target))continue
    values[i]=target+(/[\\/]$/.test(values[i].trim())?'/':'');changed=true;updatedPaths++
   }
   if(changed){cell.value=values.join('');updated++}
  }
 }
 return {updated,updatedPaths}
}
