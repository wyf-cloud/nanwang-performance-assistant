import 'fake-indexeddb/auto'
import {beforeEach,afterEach,expect,it,vi} from 'vitest'
import {db,createLibrary,selectLibrary,recentLibrary,lastLibrary} from '../src/runner'
import {defaults} from '../src/model'
import {emptyDirectory,probeDirectory,requireDirectoryPermission,validDirectoryName,pickDirectory,isCancelled,StorageError,workerError,fromWorkerError} from '../src/directories'
import type {Root} from '../src/library'

class FixtureDirectory {
 kind='directory' as const
 children=new Map<string,FixtureDirectory>()
 files:string[]=[]
 exists=true
 permission:PermissionState='granted'
 constructor(public name:string,public identity=name){}
 async isSameEntry(other:any){return this.identity===other.identity}
 async queryPermission(){return this.permission}
 async requestPermission(){return this.permission}
 async *entries():AsyncGenerator<[string,any]>{
  if(!this.exists)throw new DOMException('Directory deleted','NotFoundError')
  for(const name of this.files)yield [name,{kind:'file',name}]
  for(const [name,h] of this.children)yield [name,h]
 }
 async getDirectoryHandle(name:string){
  if(!this.exists)throw new DOMException('Parent deleted','NotFoundError')
  if(!this.children.has(name))this.children.set(name,new FixtureDirectory(name,this.identity+'/'+name))
  return this.children.get(name)!
 }
}
const asRoot=(h:FixtureDirectory)=>h as unknown as Root
const read=db.read.bind(db)
beforeEach(async()=>{
 await db.settings.clear()
 vi.stubGlobal('navigator',{locks:{request:async(_name:string,fn:()=>Promise<unknown>)=>fn()}})
})
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals()})

it('first creation remembers the library only after initialization succeeds',async()=>{
 const parent=new FixtureDirectory('parent')
 const created=await createLibrary(asRoot(parent),'新资料库',async(h,c)=>{
  expect(await db.read('root')).toBeUndefined()
  expect(await db.settings.where('key').startsWith('handle:').count()).toBe(0)
  expect(h.name).toBe('新资料库')
  expect(c).toEqual(defaults())
 })
 expect((await db.read('root')).identity).toBe('parent/新资料库')
 expect(await db.read('handle:'+created.id)).toBeDefined()
})
it('a deleted directory is rejected before the current library can change',async()=>{
 const old=new FixtureDirectory('现有资料库')
 await selectLibrary(asRoot(old))
 const dead=new FixtureDirectory('已删除');dead.exists=false
 await expect(selectLibrary(asRoot(dead))).rejects.toMatchObject({code:'NotFoundError',stage:'检查资料目录'})
 expect((await db.read('root')).identity).toBe(old.identity)
})
it('a stale recent directory is forgotten while configuration, audits and duplicate guards remain',async()=>{
 const dead=new FixtureDirectory('已删除')
 const selected=await selectLibrary(asRoot(dead))
 await db.keep('config:'+selected.id,{...defaults(),supplier:'原主体'})
 await db.keep('audits:'+selected.id,[{id:'旧检查'}])
 await db.keep('guard:old','原记录')
 dead.exists=false
 vi.spyOn(db,'read').mockImplementation(k=>k==='root'?Promise.resolve(dead):read(k))
 expect(await recentLibrary()).toMatchObject({name:'',warning:expect.stringContaining('已失效')})
 expect(await db.settings.get('root')).toBeUndefined()
 expect((await db.read('config:'+selected.id)).supplier).toBe('原主体')
 expect(await db.read('audits:'+selected.id)).toEqual([{id:'旧检查'}])
 expect(await db.read('guard:old')).toBe('原记录')
 const created=await createLibrary(asRoot(new FixtureDirectory('新父目录')),'新资料库',async()=>{})
 expect(created.root.name).toBe('新资料库')
})
it('a recent handle failing IndexedDB deserialization is cleared without erasing its settings',async()=>{
 await db.keep('root',{name:'old'})
 await db.keep('config:prior',{...defaults(),supplier:'保留主体'})
 vi.spyOn(db,'read').mockImplementation(k=>k==='root'?Promise.reject(new DOMException('Missing handle','NotFoundError')):read(k))
 expect((await recentLibrary()).warning).toContain('已失效')
 expect(await db.settings.get('root')).toBeUndefined()
 expect((await db.read('config:prior')).supplier).toBe('保留主体')
})
it('an unreadable historic handle does not stop new creation or selection',async()=>{
 await db.keep('handle:broken',{name:'old'})
 await db.keep('config:broken',{...defaults(),supplier:'保留主体'})
 vi.spyOn(db,'read').mockImplementation(k=>k==='handle:broken'?Promise.reject(new DOMException('Missing handle','NotFoundError')):read(k))
 const created=await createLibrary(asRoot(new FixtureDirectory('parent')),'new',async()=>{})
 expect((await selectLibrary(created.root)).id).toBe(created.id)
 expect((await db.read('config:broken')).supplier).toBe('保留主体')
})
it('restoration waits for explicit permission and does not prompt on page load',async()=>{
 const h=new FixtureDirectory('待授权');h.permission='prompt'
 await db.keep('root',h)
 vi.spyOn(db,'read').mockImplementation(k=>k==='root'?Promise.resolve(h):read(k))
 const request=vi.spyOn(h,'requestPermission')
 expect(await recentLibrary()).toEqual({name:h.name})
 expect(request).not.toHaveBeenCalled()
 await expect(requireDirectoryPermission(asRoot(h))).rejects.toThrow(/读写权限未授予/)
 expect(await db.settings.get('root')).toBeDefined()
})
it('accessible recent libraries are available for restoration',async()=>{
 const h=new FixtureDirectory('可恢复')
 await db.keep('root',h)
 vi.spyOn(db,'read').mockImplementation(k=>k==='root'?Promise.resolve(h):read(k))
 expect((await recentLibrary()).root).toBe(h)
})
it('an interrupted initialization keeps the previous library and partial files intact',async()=>{
 const old=new FixtureDirectory('原资料库');const prior=await selectLibrary(asRoot(old))
 await db.keep('config:'+prior.id,{...defaults(),supplier:'原主体'})
 const parent=new FixtureDirectory('parent')
 await expect(createLibrary(asRoot(parent),'中断目录',async h=>{
  (h as unknown as FixtureDirectory).files.push('已写入的总表.xlsx')
  throw new DOMException('Disk disappeared','NotFoundError')
 })).rejects.toThrow(/新建尚未完成.*中断目录.*目录名重试/)
 expect(parent.children.get('中断目录')?.files).toEqual(['已写入的总表.xlsx'])
 expect((await db.read('root')).identity).toBe(old.identity)
 expect(await db.settings.where('key').startsWith('handle:').count()).toBe(1)
 expect((await db.read('config:'+prior.id)).supplier).toBe('原主体')
})
it('new creation uses saved configuration if an existing empty directory was already configured',async()=>{
 const parent=new FixtureDirectory('parent'),folder=await parent.getDirectoryHandle('空目录')
 const prior=await selectLibrary(asRoot(folder))
 await db.keep('config:'+prior.id,{...defaults(),types:['平台原文业绩'],batch:'已核实批次'})
 const created=await createLibrary(asRoot(parent),folder.name,async(_h,c)=>{expect(c.types).toEqual(['平台原文业绩']);expect(c.batch).toBe('已核实批次')})
 expect(created.id).toBe(prior.id)
})
it('nonempty same-name directories are rejected without calling initialization',async()=>{
 const parent=new FixtureDirectory('parent'),folder=await parent.getDirectoryHandle('资料库')
 folder.files=['原文件.xlsx']
 const init=vi.fn()
 await expect(createLibrary(asRoot(parent),folder.name,init)).rejects.toThrow(/已有文件/)
 expect(init).not.toHaveBeenCalled()
 expect(folder.files).toEqual(['原文件.xlsx'])
 expect(await db.read('root')).toBeUndefined()
})
it('a deleted parent is rejected without creating or remembering a library',async()=>{
 const parent=new FixtureDirectory('deleted');parent.exists=false
 await expect(emptyDirectory(asRoot(parent),'new')).rejects.toMatchObject({code:'NotFoundError'})
 expect(parent.children.size).toBe(0)
 expect(await db.read('root')).toBeUndefined()
})
it('directory names reject Windows reserved names and invalid endings',()=>{
 for(const s of ['',' a','a ','a.','..','A/B','A\\B','con','COM1.txt','nul','a\x00b'])expect(validDirectoryName(s),s).toBe(false)
 for(const s of ['南网2027年度业绩资料库','资料库（第二批）','a.b','COM10'])expect(validDirectoryName(s),s).toBe(true)
})
it('picker cancellation stays a cancellation and uses distinct stable picker identities',async()=>{
 const picker=vi.fn().mockRejectedValueOnce(new DOMException('Cancelled','AbortError')).mockResolvedValue(new FixtureDirectory('picked'))
 vi.stubGlobal('window',{showDirectoryPicker:picker})
 await expect(pickDirectory('new')).rejects.toMatchObject({name:'AbortError'})
 await pickDirectory('open')
 expect(picker.mock.calls[0][0]).toMatchObject({id:'nw-library-create-v2',startIn:'desktop',mode:'readwrite'})
 expect(picker.mock.calls[1][0].id).toBe('nw-library-open-v2')
 expect(isCancelled('cancel')).toBe(true)
 expect(isCancelled(new DOMException('Cancel','AbortError'))).toBe(true)
})
it('picker errors identify the stage and missing recent handles produce a Chinese action',async()=>{
 vi.stubGlobal('window',{showDirectoryPicker:async()=>{throw new DOMException('Missing','NotFoundError')}})
 await expect(pickDirectory('new')).rejects.toThrow(/选择本地目录.*重新选择/)
 await expect(lastLibrary()).rejects.toThrow(/打开已有资料库/)
 await expect(probeDirectory(undefined as unknown as Root)).rejects.toThrow(/请选择一个资料目录/)
})
it('worker errors retain the file, operation and native error code',()=>{
 const original=new StorageError(new DOMException('Missing','NotFoundError'),'写入文件','新库/正式表.xlsx')
 const revived=fromWorkerError(JSON.parse(JSON.stringify(workerError(original))))
 expect(revived).toMatchObject({name:'StorageError',code:'NotFoundError',stage:'写入文件',target:'新库/正式表.xlsx'})
 expect(revived.message).toContain('正式表.xlsx')
 expect(isCancelled(new StorageError(new DOMException('Aborted','AbortError'),'写入文件'))).toBe(false)
})

it('a failed recent-directory commit rolls back its handle without losing the old library',async()=>{
 const old=new FixtureDirectory('原资料库')
 await selectLibrary(asRoot(old))
 const keep=db.keep.bind(db)
 vi.spyOn(db,'keep').mockImplementation((k,v)=>k==='root'?Promise.reject(new DOMException('Full','QuotaExceededError')):keep(k,v))
 await expect(createLibrary(asRoot(new FixtureDirectory('parent')),'已经生成',async()=>{})).rejects.toThrow(/已生成.*打开已有资料库.*无需重复新建/)
 expect((await read('root')).identity).toBe(old.identity)
 expect(await db.settings.where('key').startsWith('handle:').count()).toBe(1)
})

it('denied permission keeps the recent location; a confirmed missing location clears only the shortcut',async()=>{
 const old=new FixtureDirectory('上次资料库')
 const prior=await selectLibrary(asRoot(old))
 vi.spyOn(db,'read').mockImplementation(k=>k==='root'?Promise.resolve(old):read(k))
 old.permission='denied'
 await expect(lastLibrary()).rejects.toMatchObject({code:'NotAllowedError'})
 expect(await db.settings.get('root')).toBeDefined()
 old.permission='granted';old.exists=false
 await expect(lastLibrary()).rejects.toMatchObject({name:'NotFoundError'})
 expect(await db.settings.get('root')).toBeUndefined()
 expect(await db.settings.get('handle:'+prior.id)).toBeDefined()
})

it('a failed worker write names the workbook and never marks the library ready',async()=>{
 const parent=new FixtureDirectory('parent')
 const error=new StorageError(new DOMException('Missing','NotFoundError'),'写入文件','新库/正式表.xlsx')
 const operation=createLibrary(asRoot(parent),'新库',async()=>{throw fromWorkerError(workerError(error))})
 await expect(operation).rejects.toMatchObject({code:'NotFoundError',stage:'写入文件',message:expect.stringMatching(/写入文件.*正式表.xlsx.*新建尚未完成/)})
 expect(await db.read('root')).toBeUndefined()
})
