// No local HT number on the platform. Keep model punctuation and case exact.
export const identityFields=['产品型号','合同签订日期','合同金额（万元）'] as const
export type ContractLocator={name:string,key:string,otherKeys:string[]}
export function contractKey(fields:Record<string,string|undefined>){
 const [model,date,amount]=identityFields.map(k=>fields[k]?.trim()||'')
 const parts=/^(\d{4})([-/])(\d{1,2})\2(\d{1,2})$/.exec(date)
 if(!model||/…|\.\.\.|^[-—]+$/.test(model)||!parts||!/^\d+(?:\.\d+)?$/.test(amount))return ''
 const signed=`${parts[1]}-${parts[3].padStart(2,'0')}-${parts[4].padStart(2,'0')}`
 const total=amount.replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'')
 return JSON.stringify([model,signed,total])
}

type Contract={name:string,fields:Record<string,string>,yj:string}
export function contractLocator(job:Contract,batch:Contract[]):ContractLocator{
 const key=contractKey(job.fields)
 const otherKeys=batch.filter(j=>j.name===job.name&&j.yj!==job.yj).map(j=>contractKey(j.fields))
 if(otherKeys.length&&(!key||otherKeys.includes('')||otherKeys.includes(key)))
  throw Error('总表同名合同的产品型号、签订日期和金额缺失或重复，已暂停。请核对合同原件和关联附件')
 return {name:job.name,key,otherKeys}
}
