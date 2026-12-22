import type {ProjectDocument} from './project'

export const attachmentTypes=['合同','发票','查验截图','更名证明'] as const
const collator=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'})
export function filterAttachmentDocuments(files:ProjectDocument[],query:string,project:string='*',directory:number|null=null){
 const words=query.trim().toLocaleLowerCase('zh-CN').split(/\s+/).filter(Boolean)
 return files.filter(d=>(project==='*'||d.projectPath===project)&&(directory===null||d.directory===directory)&&words.every(word=>`${d.name} ${d.project} ${d.path} ${attachmentTypes[d.directory]}`.toLocaleLowerCase('zh-CN').includes(word)))
  .sort((a,b)=>collator.compare(a.projectPath,b.projectPath)||a.directory-b.directory||collator.compare(a.name,b.name))
}
export function selectAttachmentPage(selected:string[],documents:ProjectDocument[],on:boolean){
 const set=new Set(selected)
 for(const d of documents)if(d.directory<2){if(on)set.add(d.path);else set.delete(d.path)}
 return [...set]
}
