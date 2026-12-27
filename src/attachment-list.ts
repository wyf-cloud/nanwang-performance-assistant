import type {ProjectDocument} from './project'

export const attachmentTypes=['合同','发票','查验截图','更名证明'] as const
const collator=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'})
export function filterAttachmentDocuments(files:ProjectDocument[],query:string,project:string='*',directory:number|null=null){
 const words=query.trim().toLocaleLowerCase('zh-CN').split(/\s+/).filter(Boolean)
 return files.filter(d=>(project==='*'||d.projectPath===project)&&(directory===null||d.directory===directory)&&words.every(word=>`${d.name} ${d.project} ${d.path} ${attachmentTypes[d.directory]}`.toLocaleLowerCase('zh-CN').includes(word)))
  .sort((a,b)=>collator.compare(a.projectPath,b.projectPath)||a.directory-b.directory||collator.compare(a.name,b.name))
}
export function selectAttachmentPage(selected:string[],documents:ProjectDocument[],on:boolean,_allDocuments:ProjectDocument[]=documents){
 const set=new Set(selected)
 for(const document of documents){
  if(document.directory>=2)continue
  if(on)set.add(document.path)
  else set.delete(document.path)
 }
 return [...set]
}
export function selectAttachmentDocument(selected:string[],document:ProjectDocument,on:boolean,allDocuments:ProjectDocument[]=[]) {
 return selectAttachmentPage(selected,[document],on,allDocuments)
}
