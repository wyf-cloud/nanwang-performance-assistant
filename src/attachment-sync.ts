import type Excel from 'exceljs'
import {fields,tabs,dirs,invoiceDirs,projectDataDir,type Config} from './model'
import type {Root} from './library'
import type {ProjectDocument,ProjectScan} from './project'
import {refreshWorkbookProjectPaths} from './project-paths'

const clean=(s:string)=>s.trim().replaceAll('\\','/').replace(/^(\.\/)+/,'').split('/').filter(Boolean).join('/')
const key=(s:string)=>clean(s).toLocaleLowerCase('en-US')
const tokens=(s:string)=>s.split(/[;；]/).map(s=>s.trim()).filter(Boolean)
const stem=(s:string)=>key(s).split('/').at(-1)!.replace(/\.[^.]+$/,'')
const normalized=(s:string)=>s.toLocaleLowerCase('en-US').replace(/[\s_\-—（）()，,。./\\]/g,'')
const join=(...s:string[])=>s.filter(Boolean).join('/')
const pathFields=['contractFile','invoiceFile','screenFile','proofFile'] as const

type Group={id:string;kind:0|1;project:string;folder:string;docs:ProjectDocument[];related:ProjectDocument[];row?:number;blocked?:boolean}
function invoiceFolder(d:ProjectDocument){
 const relative=clean(d.path).slice((d.projectPath?clean(d.projectPath).length+1:0)),parts=relative.split('/')
 if(parts[0]!==dirs[1])return ''
 const at=parts.indexOf(invoiceDirs[d.directory-1],1)
 return at>1?join(d.projectPath,...parts.slice(0,at)):''
}
function groupsFor(scan:ProjectScan){
 const groups=new Map<string,Group>()
 for(const d of [...scan.contracts,...scan.invoices]){
  const modern=d.directory===1?invoiceFolder(d):''
  // All contract attachments in one project belong to the single contract row.
  // Invoice folders remain separate groups because each invoice has its own form.
  const folder=d.directory===0?join(d.projectPath,dirs[0]):modern||(d.contractFolder?join(d.projectPath,dirs[d.directory],d.contractFolder):'')
  const id=d.directory===0?'contract:'+key(d.projectPath||folder||d.path):modern?key(modern):key(d.path)
  const group=groups.get(id)||{id,kind:d.directory as 0|1,project:d.projectPath,folder,docs:[],related:[]}
  group.docs.push(d);groups.set(id,group)
 }
 return [...groups.values()].sort((a,b)=>a.id.localeCompare(b.id,'zh-CN'))
}
function belongs(value:string,d:ProjectDocument){
 const a=key(value),b=key(d.path)
 return a===b||/[\\/]$/.test(value)&&b.startsWith(a+'/')
}
function sameIdentity(filename:string,number:string){
 const raw=number.trim().toLocaleLowerCase('en-US');if(!raw)return false
 const name=stem(filename),parts=name.split(/[^\p{L}\p{N}]+/u)
 return name===raw||name==='fp'+raw||parts.includes(raw)
}
async function pathExists(root:Root,path:string){
 const parts=clean(path).split('/');if(!parts.length||path.includes(':')||/^[\\/]/.test(path)||parts.includes('..'))return false
 try{for(const p of parts.slice(0,-1))root=await root.getDirectoryHandle(p)
  if(/[\\/]$/.test(path))await root.getDirectoryHandle(parts.at(-1)!);else await root.getFileHandle(parts.at(-1)!)
  return true
 }catch(e:any){if(e.name==='NotFoundError'||e.name==='TypeMismatchError')return false;throw e}
}

/** Match every scanned attachment to a workbook row, preserving business cells and live manual paths. */
export async function synchronizeWorkbookAttachments(root:Root,c:Config,w:Excel.Workbook,scan:ProjectScan,options:{existingOnly?:boolean}={}){
 const defs=fields(c),sheets=[w.getWorksheet(tabs[0])!,w.getWorksheet(tabs[1])!]
 const column=(kind:number,name:string)=>defs[kind].findIndex(f=>f.k===name)+1
 const text=(kind:number,row:number,name:string)=>sheets[kind].getCell(row,column(kind,name)).text.trim()
 const before=new Map<string,string>(),notes=new Set<string>(),allGroups=groupsFor(scan)
 for(const [kind,sheet] of sheets.entries())sheet.eachRow((r,n)=>{if(n>1)for(const field of kind===0?[pathFields[0]]:pathFields.slice(1))before.set(`${kind}/${n}/${field}`,r.getCell(column(kind,field)).text)})
 await refreshWorkbookProjectPaths(root,c,w,scan)
 const validity=new Map<string,boolean>()
 const exists=async(p:string)=>{const k=key(p)+(p.endsWith('/')?'/':'');if(!validity.has(k))validity.set(k,await pathExists(root,p));return validity.get(k)!}
 const usedRelated=new Set<string>()
 // Invoice folders are explicit groups in the new layout. In the legacy layout,
 // companion filenames identify the invoice, with a single-invoice folder fallback.
 for(const d of scan.files.filter(d=>d.directory>1)){
  const modern=invoiceFolder(d)
  const scoped=allGroups.filter(g=>g.kind===1&&key(g.project)===key(d.projectPath)&&(modern?g.id===key(modern):g.docs.some(x=>key(x.contractFolder)===key(d.contractFolder))))
  const named=scoped.filter(g=>g.docs.some(x=>stem(x.name)===stem(d.name)||x.name.match(/\d{8,}/g)?.some(n=>sameIdentity(d.name,n))))
  const matches=modern?scoped:named.length?named:scoped.length===1?scoped:[]
  if(matches.length===1){matches[0].related.push(d);usedRelated.add(key(d.path))}
 }
 const stats={addedContracts:0,addedInvoices:0,linkedContracts:0,linkedInvoices:0,existingContracts:0,existingInvoices:0}
 for(const kind of [0,1] as const){
  const groups=allGroups.filter(g=>g.kind===kind),sheet=sheets[kind],own=pathFields[kind],usedRows=new Set<number>()
  const rows:number[]=[]
  sheet.eachRow((r,n)=>{if(n>1&&defs[kind].some((f,i)=>f.t!=='自动'&&r.getCell(i+1).text.trim()))rows.push(n)})
  const refs=(row:number)=>tokens(text(kind,row,own))
  const scoped=(row:number,g:Group)=>{
   const paths=kind===0?refs(row):pathFields.slice(1).flatMap(f=>tokens(text(kind,row,f)))
   const knownProjects=paths.flatMap(p=>{
    const parts=clean(p).split('/'),at=parts.findIndex(x=>dirs.includes(x)),source=parts.slice(0,at).join('/')
    return scan.projects.filter(x=>key(p).startsWith(key(x.path)+'/')||at>0&&(key(x.path)===key(source)||key(x.path)===key(projectDataDir+'/'+source))).map(x=>key(x.path))
   })
   return !knownProjects.length||knownProjects.includes(key(g.project))
  }
  const setMatches=(candidates:Map<Group,number[]>,explicit=false)=>{
   const byRow=new Map<number,Group[]>()
   for(const [g,rs] of candidates)for(const row of rs)byRow.set(row,[...(byRow.get(row)||[]),g])
   for(const [g,rs] of candidates){
    if(rs.length===1&&(explicit||byRow.get(rs[0])!.length===1)){g.row=rs[0];usedRows.add(rs[0])}
    else if(rs.length){g.blocked=true;notes.add(`${g.docs[0].path} 对应多条记录或多个附件组，请核对${kind===0?'合同':'发票'}归属`)}
   }
  }
  // Exact paths take precedence, including directory references retained from older workbooks.
  setMatches(new Map(groups.map(g=>[g,rows.filter(row=>g.docs.some(d=>refs(row).some(p=>belongs(p,d))))])),true)
  // Reconnect moved/renamed-layout files only when both row and group have a unique match.
  const candidates=new Map<Group,number[]>()
  for(const g of groups.filter(g=>!g.row&&!g.blocked)){
   const matches:number[]=[]
   for(const row of rows.filter(r=>!usedRows.has(r))){
    if(!scoped(row,g))continue
    const paths=refs(row),live=[] as string[]
    for(const p of paths)if(await exists(p))live.push(p)
    if(live.length)continue
    const sameName=paths.some(p=>g.docs.some(d=>stem(p)===stem(d.name))||/[\\/]$/.test(p)&&Boolean(g.folder)&&key(g.folder).endsWith('/'+key(p)))
    if(sameName){
     for(const p of paths){const parts=clean(p).split('/'),at=parts.indexOf(dirs[kind]),source=parts.slice(0,at).join('/');if(at>0&&key(source)!==key(g.project)&&await exists(source+'/')){g.blocked=true;notes.add(`${g.docs[0].path} 的原项目目录仍存在，请核对与总表旧路径的对应关系`)}}
     if(g.blocked)continue
    }
    const companion=kind===1&&g.related.some(d=>tokens(text(kind,row,pathFields[d.directory])).some(p=>belongs(p,d)))
    const identity=kind===1?g.docs.some(d=>sameIdentity(d.name,text(kind,row,'number'))):g.docs.some(d=>{
     const name=normalized(text(kind,row,'name')),filename=normalized(stem(d.name));return name.length>=4&&(filename===name||filename.includes(name))
    })
    if(sameName||companion||identity)matches.push(row)
   }
   if(!g.blocked)candidates.set(g,matches)
  }
  setMatches(candidates)
  const blank=(row:number)=>defs[kind].every((f,i)=>f.t==='自动'||!sheet.getCell(row,i+1).text.trim())
  let next=2
  for(const g of groups){
   if(g.blocked)continue
   const wasMatched=Boolean(g.row)
   if(!g.row&&options.existingOnly)continue
   if(!g.row){while(next<=5001&&!blank(next))next++;if(next>5001)throw Error(`${tabs[kind]}已超过 5000 行模板范围，请先整理现有数据`);g.row=next++}
   const row=g.row,current=text(kind,row,own),hasOwn=current&&g.docs.every(d=>tokens(current).some(p=>belongs(p,d)))
   // A matched legacy contract row may reference a whole HT folder.
   if(!hasOwn){const values=tokens(current),kept=[] as string[];for(const p of values)if(await exists(p))kept.push(p)
    sheet.getCell(row,column(kind,own)).value=[...new Set([...kept,...g.docs.map(d=>d.path)])].join(';')
    if(wasMatched){if(kind===0)stats.linkedContracts++;else stats.linkedInvoices++}
    else if(kind===0)stats.addedContracts++;else stats.addedInvoices++
   }else if(kind===0)stats.existingContracts++;else stats.existingInvoices++
   if(kind===1){
    const year=column(1,'year'),date=column(1,'date');if(year&&!sheet.getCell(row,year).value){const dateCol=sheet.getColumn(date).letter;sheet.getCell(row,year).value={formula:`IF(${dateCol}${row}="","",IF(ISNUMBER(${dateCol}${row}),YEAR(${dateCol}${row}),LEFT(${dateCol}${row},4)))`}}
    for(const category of [2,3] as const){
     const documents=g.related.filter(d=>d.directory===category),field=pathFields[category],cell=sheet.getCell(row,column(1,field)),old=tokens(cell.text)
     if(!documents.length){if(category===2&&!old.length)notes.add(`${g.docs[0].path} 尚未找到对应的查验截图`);continue}
     // Preserve explicit manual links and include all files in the same invoice group.
     const kept=[] as string[];for(const p of old)if(await exists(p))kept.push(p)
     const missing=documents.filter(d=>!kept.some(p=>belongs(p,d))).map(d=>d.path)
     if(missing.length)cell.value=[...kept,...missing].join(';')
    }
   }
  }
 }
 for(const row of new Set(allGroups.filter(g=>g.kind===1&&g.row&&!g.blocked).map(g=>g.row!)))if(tokens(text(1,row,'screenFile')).length>1)notes.add(`${tabs[1]}第 ${row} 行关联了多张查验截图，录入时每张发票对应 1 张截图，请核对`)
 const counts={contractFile:0,invoiceFile:0,screenFile:0,proofFile:0};let updated=0,updatedPaths=0
 for(const [kind,sheet] of sheets.entries())sheet.eachRow((r,n)=>{if(n>1)for(const field of kind===0?[pathFields[0]]:pathFields.slice(1)){
  const cell=r.getCell(column(kind,field)),value=cell.text
  if(value!==(before.get(`${kind}/${n}/${field}`)||'')){updated++;counts[field]++;updatedPaths+=tokens(value).length}
 }})
 for(const d of scan.files.filter(d=>d.directory>1))if(!usedRelated.has(key(d.path)))notes.add(`${d.path} 尚未确定对应发票，请按逐票目录整理或核对文件名`)
 for(const g of allGroups.filter(g=>g.blocked))for(const d of g.related)notes.add(`${d.path} 因发票归属存在歧义，本次未写入`)
 return {updated,updatedPaths,...stats,counts,scanned:scan.files.length,warnings:[...notes]}
}
