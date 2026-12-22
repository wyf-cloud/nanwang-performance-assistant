import 'fake-indexeddb/auto'
import {afterEach,describe,expect,it,vi} from 'vitest'
import {LocalDB,accountDatabaseName,createLocalRuntime,importLegacyLocalData} from '../src/runner'
import {accountApiKeyStorageName,apiKeyStorageName,loadSavedApiKey,saveApiKey} from '../src/ai-credentials'
const stores:LocalDB[]=[]
function database(label:string){const store=new LocalDB(accountDatabaseName(label+'-'+crypto.randomUUID()));stores.push(store);return store}
afterEach(async()=>{for(const store of stores.splice(0))await store.delete();vi.unstubAllGlobals()})
describe('account-scoped local data',()=>{
 it('uses separate databases for settings and event histories',async()=>{
  const a=database('account-a'),b=database('account-b')
  await a.keep('root',{name:'private-library'})
  await a.events.add({library:'fixture',key:'task',time:'now',contract:'private-contract',item:'invoice',state:'saved',detail:''})
  expect(await b.read('root')).toBeUndefined()
  expect(await b.events.count()).toBe(0)
  await b.keep('root',{name:'another-library'})
  expect((await a.read('root')).name).toBe('private-library')
 })
 it('binds async runtime calls permanently to the original account database',async()=>{
  const a=database('account-a'),b=database('account-b')
  await a.keep('root',{name:'A',marker:'a'})
  await b.keep('root',{name:'B',marker:'b'})
  vi.stubGlobal('navigator',{locks:{request:async(_name:string,fn:()=>Promise<unknown>)=>fn()}})
  const runtimeA=createLocalRuntime(a),runtimeB=createLocalRuntime(b)
  // Without directory permission, the runtime only returns its own remembered name.
  const rootA={name:'A',queryPermission:async()=>'prompt'},rootB={name:'B',queryPermission:async()=>'prompt'}
  const readA=vi.spyOn(a,'read').mockResolvedValue(rootA),readB=vi.spyOn(b,'read').mockResolvedValue(rootB)
  expect((await runtimeA.recentLibrary()).name).toBe('A')
  expect((await runtimeB.recentLibrary()).name).toBe('B')
  expect(readA).toHaveBeenCalledWith('root');expect(readB).toHaveBeenCalledWith('root')
 })
 it('copies legacy records only into an empty account and preserves the source',async()=>{
  const source=database('legacy'),target=database('account')
  await source.keep('config:one',{supplier:'fixture'})
  await source.events.add({library:'one',key:'task',time:'now',contract:'contract',item:'invoice',state:'saved',detail:''})
  expect(await importLegacyLocalData(target,source)).toEqual({settings:1,events:1})
  expect(await target.read('config:one')).toEqual({supplier:'fixture'})
  expect(await target.events.count()).toBe(1)
  expect(await source.settings.count()).toBe(1)
  expect(await source.events.count()).toBe(1)
 })
 it('keeps destination records untouched when import is attempted twice',async()=>{
  const source=database('legacy'),target=database('account')
  await source.keep('root','old')
  await target.keep('root','current')
  await expect(importLegacyLocalData(target,source)).rejects.toThrow(/已有本机记录/)
  expect(await target.read('root')).toBe('current')
 })
 it('rejects an in-place legacy import',async()=>{
  const store=database('legacy')
  await expect(importLegacyLocalData(store,store)).rejects.toThrow(/独立/)
 })
 it('separates AI keys and leaves the legacy key untouched',()=>{
  const values=new Map<string,string>(),storage={getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>{values.set(k,v)},removeItem:(k:string)=>{values.delete(k)}}
  storage.setItem(apiKeyStorageName,'legacy-fixture-key')
  const a=accountApiKeyStorageName('account-a'),b=accountApiKeyStorageName('account-b')
  expect(loadSavedApiKey(storage,a).value).toBe('')
  saveApiKey('fixture-a',storage,a);saveApiKey('fixture-b',storage,b)
  expect(loadSavedApiKey(storage,a).value).toBe('fixture-a')
  expect(loadSavedApiKey(storage,b).value).toBe('fixture-b')
  expect(storage.getItem(apiKeyStorageName)).toBe('legacy-fixture-key')
 })
 it('rejects empty or malformed account identifiers',()=>{
  for(const value of ['', '../another-account','a:b']){
   expect(()=>accountDatabaseName(value)).toThrow()
   expect(()=>accountApiKeyStorageName(value)).toThrow()
  }
 })
})
