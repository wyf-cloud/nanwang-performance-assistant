export type Directory = FileSystemDirectoryHandle

type Failure = {name?:string,message?:string,code?:string|number}
function failureCode(e:unknown){
 const failure=e as Failure
 // DOMException.code is a legacy number (e.g. 8); worker errors use a string code.
 return typeof failure?.code==='string'&&failure.code ? failure.code : failure?.name||'Error'
}
export function isMissing(e:unknown){return failureCode(e)==='NotFoundError'}
export function isCancelled(e:unknown){return e==='cancel'||e==='close'||(e as Failure)?.name==='AbortError'}

// Keep the operation and filename with errors crossing the worker boundary.
export class StorageError extends Error {
 readonly code:string
 constructor(cause:unknown,public stage:string,public target=''){
  const code=failureCode(cause)
  const detail:Record<string,string>={
   NotFoundError:'目录或文件已被移动、重命名或删除，请重新选择现有目录',
   NotAllowedError:'所选目录的读写权限未授予，请重新选择目录并允许读写',
   SecurityError:'浏览器阻止了目录访问，请从按钮重新选择目录并允许读写',
   InvalidStateError:'目录句柄已失效，请重新选择目录',
   NoModificationAllowedError:'文件正在使用或目录只读，请关闭占用文件的程序并检查目录权限',
   QuotaExceededError:'可用存储空间不足，请清理空间后重试',
   TypeMismatchError:'目标位置存在同名的其他类型文件，请换一个目录名',
   AbortError:'文件操作已中断，请核对目标目录后重试'
  }
  super(`${stage}${target?'（'+target+'）':''}失败。${detail[code]||(cause as Failure)?.message||String(cause)}`,{cause})
  this.name='StorageError'
  this.code=code
 }
}
export function storageError(e:unknown,stage:string,target=''){
 return e instanceof StorageError?e:new StorageError(e,stage,target)
}
export async function probeDirectory(h:Directory){
 try{if(!h||h.kind!=='directory')throw Error('请选择一个资料目录')
  // A cached name or a granted permission does not prove the directory still exists.
  for await(const _ of h.entries())break
 }catch(e){throw storageError(e,'检查资料目录',h?.name)}
}
export async function requireDirectoryPermission(h:Directory){
 if(!h)throw Error('最近使用的资料库已失效，请选择“打开已有资料库”重新定位')
 try{if(await h.requestPermission({mode:'readwrite'})!=='granted')throw new DOMException('Permission denied','NotAllowedError')}
 catch(e){throw storageError(e,'获取目录读写权限',h.name)}
 await probeDirectory(h)
}
export function validDirectoryName(name:string){
 return name===name.trim()&&name.length>0&&name.length<=80&&!/[\x00-\x1f/\\:*?"<>|]/.test(name)&&!/[. ]$/.test(name)&&!/^\.{1,2}$/.test(name)&&!/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)
}
export async function emptyDirectory(parent:Directory,name:string){
 if(!validDirectoryName(name))throw Error('请输入有效目录名，避免首尾空格、末尾句点和 Windows 保留名称')
 await probeDirectory(parent)
 let folder:Directory
 try{folder=await parent.getDirectoryHandle(name,{create:true})}
 catch(e){throw storageError(e,'创建资料库目录',parent.name+'/'+name)}
 try{for await(const _ of folder.entries())throw Error('该目录已有文件，请指定一个新目录名称。原有资料已保留')}
 catch(e){throw storageError(e,'检查新目录',name)}
 return folder
}
export async function pickDirectory(kind:'new'|'open',fresh=false){
 if(typeof window.showDirectoryPicker!=='function')throw Error('请使用 Chrome 的本地资料中心或扩展管理中心选择目录')
 // Don't reuse the picker’s last path after a missing-directory error.
 const id=fresh?'nw-'+crypto.randomUUID().slice(0,16):kind==='new'?'nw-library-create-v2':'nw-library-open-v2'
 try{return await window.showDirectoryPicker({mode:'readwrite',id,startIn:fresh?'documents':'desktop'})}
 catch(e){if(isCancelled(e))throw e;throw storageError(e,'选择本地目录')}
}
export function workerError(e:unknown){
 const value=e as Failure & {stage?:string,target?:string}
 return {name:value?.name||'Error',message:value?.message||String(e),code:failureCode(e),stage:value?.stage,target:value?.target}
}
export function fromWorkerError(e:string|ReturnType<typeof workerError>){
 if(typeof e==='string')return Error(e)
 if(e.name==='StorageError'&&e.stage){
  const error=new StorageError(e,e.stage,e.target)
  error.message=e.message
  return error
 }
 return Object.assign(Error(e.message),{name:e.name,code:e.code})
}
