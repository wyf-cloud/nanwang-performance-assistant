// Shared across data libraries in this browser origin. Never include this value in
// workbooks, reports or library configuration exports. Writes are synchronous so
// closing a tab immediately after input does not leave a pending debounce timer.
export const apiKeyStorageName='nanwang:deepseek-api-key'
type CredentialStorage=Pick<Storage,'getItem'|'setItem'|'removeItem'>
export function loadSavedApiKey(storage?:CredentialStorage):{value:string;error:string}{
 try{return {value:(storage??globalThis.localStorage).getItem(apiKeyStorageName)?.trim()||'',error:''}}
 catch{return {value:'',error:'浏览器阻止了本地存储，当前页面内仍可使用密钥。请允许此站点保存数据后重新填写。'}}
}
export function saveApiKey(value:string,storage?:CredentialStorage):{error:string}{
 try{
  const target=storage??globalThis.localStorage,key=value.trim()
  if(key)target.setItem(apiKeyStorageName,key)
  else target.removeItem(apiKeyStorageName)
  return {error:''}
 }catch{return {error:'密钥尚未保存到本机。浏览器存储被阻止或空间已满，请允许此站点保存数据后重新填写。'}}
}
