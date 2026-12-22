import fs from 'node:fs/promises'
import path from 'node:path'
import {init,type Root} from '../src/library'
import {defaults} from '../src/model'
export function local(p:string):Root{
 async function ensure(name:string,create:boolean|undefined,directory=false){const f=path.join(p,name);if(create&&directory)await fs.mkdir(f,{recursive:true});try{if(!create||directory){const stat=await fs.stat(f);if(stat.isDirectory()!==directory)throw new DOMException('类型不符','TypeMismatchError')}}catch(e:any){if(e.code==='ENOENT')throw new DOMException(name,'NotFoundError');throw e}return f}
 return {name:path.basename(p),kind:'directory',async getDirectoryHandle(n:string,opts?:any){return local(await ensure(n,opts?.create,true))},async getFileHandle(n:string,opts?:any){const f=await ensure(n,opts?.create);return {kind:'file',name:n,async getFile(){return new File([await fs.readFile(f)],n)},async createWritable(){return {write:(b:any)=>fs.writeFile(f,b),close:async()=>{},abort:async()=>{}}}}},async removeEntry(n:string){await fs.rmdir(path.join(p,n))},async *entries(){for(const entry of await fs.readdir(p,{withFileTypes:true})){yield [entry.name,entry.isDirectory()?local(path.join(p,entry.name)):await (this as any).getFileHandle(entry.name)]}}} as any
}

