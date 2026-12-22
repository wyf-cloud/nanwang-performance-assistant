export function platformChoiceText(value:string){return value.replace(/\s+/gu,' ').trim()}
// This field has used ASCII and full-width parentheses for the same complete labels.
// All other punctuation, case and words remain significant.
export function platformChoiceKey(field:string,value:string){
 const text=platformChoiceText(value)
 return field==='业主单位类别'?text.replace(/\(/g,'（').replace(/\)/g,'）'):text
}
export function matchExactPlatformChoice<T>(choices:T[],requested:string,text:(choice:T)=>string,field:string,expected?:string[]){
 // Workbook dictionaries can contain legacy labels. Unrelated menu changes
 // must not prevent selection of a unique complete name in these fields.
 const byName=field==='计量单位'||field==='业主单位类别'
 assertPlatformList(field,choices.map(text),byName?undefined:expected)
 const target=platformChoiceKey(field,requested)
 if(byName&&expected&&!expected.some(value=>platformChoiceKey(field,value)===target))throw Error(field+' 不在总表'+field+'选项内：'+requested)
 const matches=choices.filter(choice=>platformChoiceKey(field,text(choice))===target)
 if(matches.length!==1)throw Error(`${field} 与平台下拉选项不一致或不唯一：${requested}（匹配 ${matches.length} 项）`)
 return matches[0]
}
export function assertPlatformList(field:string,actual:string[],expected?:string[]){
 const names=actual.map(platformChoiceText),keys=names.map(value=>platformChoiceKey(field,value))
 if(!names.length||names.some(n=>!n)||new Set(keys).size!==names.length)throw Error(field+'：平台选项为空或重复，已暂停')
 if(expected&&(expected.length!==names.length||expected.some((v,i)=>platformChoiceKey(field,v)!==keys[i])))throw Error(field+'：平台选项或顺序已变化，请重新读取选项并迁移总表')
 return names
}
