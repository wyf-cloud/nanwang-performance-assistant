import {dirs,projectDirs,invoiceDirs,demo} from './model'
import type {Root} from './library'

export type ProjectDocument={project:string;projectPath:string;contractFolder:string;directory:0|1|2|3;path:string;name:string;size:number;file:File}
export type ProjectSummary={name:string;path:string;invoiceCount:number;contractCount:number;otherAttachmentCount:number}
export type ProjectScan={projects:ProjectSummary[];invoices:ProjectDocument[];contracts:ProjectDocument[];files:ProjectDocument[];unsupported:string[]}
const supported=new Set(['pdf','png','jpg','jpeg'])
const ignored=new Set([demo,'02_录入结果','03_运行日志','04_备份','01_录入结果','02_运行日志','03_备份','05_录入结果','06_运行日志','07_备份','node_modules','dist','.git'])
const clean=(s:string)=>s.replaceAll('\\','/').split('/').filter(Boolean).join('/')
const isContractFolder=(s:string)=>/^HT[0-9]{4,16}$/i.test(s)
async function at(root:Root,path:string){for(const part of path.split('/').filter(Boolean))root=await root.getDirectoryHandle(part);return root}
async function categoryNames(root:Root){const names:string[]=[];for await(const [name,item] of root.entries())if(item.kind==='directory')names.push(name);return names}
async function hasRootAttachments(root:Root,required:string[]){
 for(const category of required){try{const folder=await root.getDirectoryHandle(category);for await(const [name,item] of folder.entries())if(item.kind==='directory'||supported.has(name.split('.').at(-1)!.toLowerCase()))return true}catch(e:any){if(e.name!=='NotFoundError')throw e}}
 return false
}
async function findProjects(root:Root,path:string,depth:number,out:{name:string;path:string}[],rootHandle:Root,required:string[]){
 if(depth>8)return
 const folders=await categoryNames(root),complete=required.every(name=>folders.includes(name))
 if(complete&&(path||await hasRootAttachments(rootHandle,required)))out.push({name:path.split('/').filter(Boolean).at(-1)||rootHandle.name,path:clean(path)})
 for(const name of folders){if(ignored.has(name)||dirs.includes(name))continue;const child=await root.getDirectoryHandle(name);await findProjects(child,path?path+'/'+name:name,depth+1,out,rootHandle,required)}
}
async function walkFiles(handle:Root,base:string,project:{name:string;path:string},contractFolder:string,directory:0|1|2|3,out:ProjectDocument[],unsupported:string[],depth=0){
 if(depth>5)return
 for await(const [name,item] of handle.entries()){
  const lower=name.toLowerCase()
  if(name.startsWith('.')||name.startsWith('~$')||lower==='desktop.ini'||lower==='thumbs.db'||lower.endsWith('.txt'))continue
  const path=base+'/'+name
  if(item.kind==='directory'){
   const nestedCategory=directory===1?invoiceDirs.indexOf(name):-1
   await walkFiles(item,path,project,isContractFolder(name)&&!contractFolder?name:contractFolder,nestedCategory>=0?(nestedCategory+1) as 1|2|3:directory,out,unsupported,depth+1);continue
  }
  const ext=name.includes('.')?name.slice(name.lastIndexOf('.')+1).toLowerCase():''
  if(!supported.has(ext)){if(directory===1)unsupported.push(path);continue}
  const f=await item.getFile();out.push({project:project.name,projectPath:project.path,contractFolder,directory,path,size:f.size,name,file:f})
 }
}
export async function scanProjects(root:Root,{contractOnly=false}:{contractOnly?:boolean}={}):Promise<ProjectScan>{
 const found:{name:string;path:string}[]=[]
 await findProjects(root,'',0,found,root,contractOnly?[dirs[0]]:projectDirs)
 const unique=[...new Map(found.map(p=>[p.path.toLocaleLowerCase('zh-CN'),p])).values()]
 unique.sort((a,b)=>a.path.localeCompare(b.path,'zh-CN'))
 const files:ProjectDocument[]=[],unsupported:string[]=[],projects:ProjectSummary[]=[]
 for(const project of unique){
  const start=files.length
  for(let i=0;i<(contractOnly?1:dirs.length);i++){
   const categoryPath=(project.path?project.path+'/':'')+dirs[i]
   let folder:Root;try{folder=await at(root,categoryPath)}catch(e:any){if(e.name==='NotFoundError')continue;throw e}
   await walkFiles(folder,categoryPath,project,'',i as 0|1|2|3,files,unsupported)
  }
  const own=files.slice(start)
  projects.push({name:project.name,path:project.path,invoiceCount:own.filter(f=>f.directory===1).length,contractCount:own.filter(f=>f.directory===0).length,otherAttachmentCount:own.filter(f=>f.directory>1).length})
 }
 return {projects,invoices:files.filter(f=>f.directory===1),contracts:files.filter(f=>f.directory===0),files,unsupported:[...new Set(unsupported)]}
}
