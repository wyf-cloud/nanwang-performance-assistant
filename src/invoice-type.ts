import {guideInvoiceTypes,type Config} from './model'

const label=(value:string)=>value.replace(/[（]/g,'(').replace(/[）]/g,')').replace(/\s/g,'')
/** Resolve known invoice titles to a configured platform option. Unknown labels remain errors. */
export function resolveInvoiceType(value:string,code:string,c:Config):string|undefined{
 if(value!==value.trim()||/[\x00-\x1f\x7f\u200b\ufeff]/.test(value))return undefined
 const types=c.dictionaries.invoiceTypes
 if(types.includes(value))return value
 const normalized=label(value)
 const exact=types.filter(type=>label(type)===normalized)
 if(exact.length===1)return exact[0]
 const explicitWithCode=/^电子发票\(含发票代码\)$/.test(normalized)
 const explicitWithoutCode=/^(?:电子发票|数电发票)\(不含发票代码\)$/.test(normalized)
 const electronic=/^(?:电子发票\(增值税(?:专用|普通)发票\)|增值税电子(?:专用|普通)发票|电子(?:专用|普通)发票)$/.test(normalized)
 const digital=/^(?:数电发票|全面数字化(?:的)?电子发票)(?:\(增值税(?:专用|普通)发票\))?$/.test(normalized)
 const paper=/^增值税(?:专用|普通)发票$/.test(normalized)
 if(!explicitWithCode&&!explicitWithoutCode&&!electronic&&!digital&&!paper)return undefined
 const canonical=guideInvoiceTypes[explicitWithoutCode||digital||electronic&&!code.trim()?1:0]
 return types.includes(canonical)?canonical:undefined
}
