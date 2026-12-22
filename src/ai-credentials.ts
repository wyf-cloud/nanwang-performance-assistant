// Shared across data libraries within one account. Never include this value in
// workbooks, reports or library configuration exports. Writes are synchronous so
// closing a tab immediately after input does not leave a pending debounce timer.
export const apiKeyStorageName='nanwang:deepseek-api-key'
export function accountApiKeyStorageName(userId:string){
 if(!/^[a-zA-Z0-9-]+$/.test(userId))throw Error('无效的本机账号标识')
 return apiKeyStorageName+':'+userId
}
type CredentialStorage=Pick<Storage,'getItem'|'setItem'|'removeItem'>
export function loadSavedApiKey(storage?:CredentialStorage,storageName=apiKeyStorageName):{value:string;error:string}{
 try{return {value:(storage??globalThis.localStorage).getItem(storageName)?.trim()||'',error:''}}
 catch{return {value:'',error:'浏览器阻止了本地存储，当前页面内仍可使用密钥。请允许此站点保存数据后重新填写。'}}
}
export function saveApiKey(value:string,storage?:CredentialStorage,storageName=apiKeyStorageName):{error:string}{
 try{
  const target=storage??globalThis.localStorage,key=value.trim()
  if(key)target.setItem(storageName,key)
  else target.removeItem(storageName)
  return {error:''}
 }catch{return {error:'密钥尚未保存到本机。浏览器存储被阻止或空间已满，请允许此站点保存数据后重新填写。'}}
}
