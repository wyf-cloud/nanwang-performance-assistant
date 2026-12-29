import type {Recognition} from './ai'

export const importableRecognitionStatuses=['ready','review','mixed'] as const
export function isImportableRecognition(record:Pick<Recognition,'status'>){return (importableRecognitionStatuses as readonly string[]).includes(record.status)}
export const recognitionLabels={ready:'可导入',review:'待复核',mixed:'混合明细','no-match':'未命中',error:'识别失败'} as const
export function filterRecognitions(records:Recognition[],query='',status='',kind=''){
 const term=query.trim().normalize('NFKC').toLocaleLowerCase('en-US')
 return records.filter(r=>(!status||(status==='confirmed'?(r.contractReview?.confirmed===true||r.invoiceReview?.confirmed===true):r.status===status))&&(!kind||r.kind===kind)&&(!term||[r.document.name,r.document.project,r.document.path,r.reason,...r.matchedModels,...(r.extracted?.contract?.items||[]).map(x=>x.model),...(r.extracted?.invoice?.items||[]).flatMap(x=>[x.goods,x.model]),r.extracted?.invoice?.head.number||'',r.extracted?.contract?.head.name||'',...Object.values(r.contractReview?.values||{})].join(' ').normalize('NFKC').toLocaleLowerCase('en-US').includes(term)))
}

// Retrying one failed document must not replace a user's chosen contract or reviewed rows.
export function applySingleRetry(records:Recognition[],selectedPaths:string[],path:string,next:Recognition){
 const index=records.findIndex(r=>r.document.path===path)
 if(index<0||records[index].status!=='error'||next.document.path!==path||records[index].kind!==next.kind)
  throw Error('识别记录已变化，请重新选择需要重试的失败文件。')
 const updated=records.slice()
 updated[index]=next
 const selected=new Set(selectedPaths)
 selected.delete(path)
 const hasContract=next.kind==='contract'&&records.some(r=>r.kind==='contract'&&r.document.projectPath===next.document.projectPath&&selected.has(r.document.path))
 if(next.status==='ready'&&!hasContract)selected.add(path)
 return {records:updated,selectedPaths:[...selected]}
}

export function selectedFailures(records:Recognition[],paths:string[]){
 const remaining=new Set(paths)
 return records.filter(r=>r.status==='error'&&remaining.delete(r.document.path))
}
