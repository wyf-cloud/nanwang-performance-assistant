import type {ProjectDocument} from './project'

export const attachmentTypes=['合同','发票','查验截图','更名证明'] as const
const collator=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'})
export function filterAttachmentDocuments(files:ProjectDocument[],query:string,project:string='*',directory:number|null=null){
 const words=query.trim().toLocaleLowerCase('zh-CN').split(/\s+/).filter(Boolean)
 return files.filter(d=>(project==='*'||d.projectPath===project)&&(directory===null||d.directory===directory)&&words.every(word=>`${d.name} ${d.project} ${d.path} ${attachmentTypes[d.directory]}`.toLocaleLowerCase('zh-CN').includes(word)))
  .sort((a,b)=>collator.compare(a.projectPath,b.projectPath)||a.directory-b.directory||collator.compare(a.name,b.name))
}
export function selectAttachmentPage(selected:string[],documents:ProjectDocument[],on:boolean,allDocuments:ProjectDocument[]=documents){
 const set=new Set(selected)
 if(!on){for(const d of documents)if(d.directory<2)set.delete(d.path);return [...set]}
 const contractProjects=new Set<string>()
 for(const d of documents){
  if(d.directory===1)set.add(d.path)
  else if(d.directory===0&&!contractProjects.has(d.projectPath)){contractProjects.add(d.projectPath);if(!set.has(d.path)){for(const other of allDocuments)if(other.directory===0&&other.projectPath===d.projectPath)set.delete(other.path);set.add(d.path)}}
 }
 return [...set]
}
export function selectAttachmentDocument(selected:string[],document:ProjectDocument,on:boolean,allDocuments:ProjectDocument[]){
 if(document.directory!==0)return selectAttachmentPage(selected,[document],on,allDocuments)
 const set=new Set(selected)
 for(const other of allDocuments)if(other.directory===0&&other.projectPath===document.projectPath)set.delete(other.path)
 if(on)set.add(document.path)
 return [...set]
}
