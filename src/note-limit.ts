// Match the platform's JavaScript/HTML length limit, including spaces and punctuation.
export const NOTE_MAX_LENGTH=200
export function noteLengthError(value:string){
 return value.length>NOTE_MAX_LENGTH?`备注当前为 ${value.length} 字符，最多 ${NOTE_MAX_LENGTH} 字符，请修改后继续`:''
}
// Keep original extracted notes available. Only the generated form value is shortened.
export function generatedContractNote(values:(string|undefined)[]){
 const note=[...new Set(values.map(value=>(value||'').trim()).filter(Boolean))].join('；')
 if(note.length<=NOTE_MAX_LENGTH)return note
 let prefix=note.slice(0,NOTE_MAX_LENGTH-1)
 // A UTF-16 surrogate pair must remain intact at the truncation boundary.
 if(/[\uD800-\uDBFF]$/.test(prefix))prefix=prefix.slice(0,-1)
 return prefix+'…'
}
