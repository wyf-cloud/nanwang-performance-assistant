import type {Recognition} from './ai'

export const importableRecognitionStatuses=['ready','review','mixed'] as const
export function isImportableRecognition(record:Pick<Recognition,'status'>){return (importableRecognitionStatuses as readonly string[]).includes(record.status)}
export const recognitionLabels={ready:'可导入',review:'待复核',mixed:'混合明细','no-match':'未命中',error:'识别失败'} as const
export function filterRecognitions(records:Recognition[],query='',status='',kind=''){
 const term=query.trim().normalize('NFKC').toLocaleLowerCase('en-US')
 return records.filter(r=>(!status||(status==='confirmed'?(r.contractReview?.confirmed===true||r.invoiceReview?.confirmed===true):r.status===status))&&(!kind||r.kind===kind)&&(!term||[r.document.name,r.document.project,r.document.path,r.reason,...r.matchedModels,...(r.extracted?.contract?.items||[]).map(x=>x.model),...(r.extracted?.invoice?.items||[]).flatMap(x=>[x.goods,x.model]),r.extracted?.invoice?.head.number||'',r.extracted?.contract?.head.name||'',...Object.values(r.contractReview?.values||{})].join(' ').normalize('NFKC').toLocaleLowerCase('en-US').includes(term)))
}
