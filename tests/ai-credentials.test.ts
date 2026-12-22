import {describe,it,expect,vi,afterEach} from 'vitest'
import {apiKeyStorageName,loadSavedApiKey,saveApiKey} from '../src/ai-credentials'

function memoryStorage(){
 const values=new Map<string,string>()
 return {values,getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>{values.set(key,value)},removeItem:(key:string)=>{values.delete(key)}}
}
afterEach(()=>vi.unstubAllGlobals())
describe('persistent AI API credentials',()=>{
 it('starts empty when no key was saved',()=>{
  expect(loadSavedApiKey(memoryStorage())).toEqual({value:'',error:''})
 })
 it('writes synchronously and restores the saved key with a fresh reader',()=>{
  const storage=memoryStorage()
  expect(saveApiKey('  fixture-key  ',storage)).toEqual({error:''})
  expect(storage.values.get(apiKeyStorageName)).toBe('fixture-key')
  expect(loadSavedApiKey(storage)).toEqual({value:'fixture-key',error:''})
 })
 it('replaces an existing key without affecting other settings',()=>{
  const storage=memoryStorage()
  storage.setItem('other','untouched')
  saveApiKey('fixture-a',storage);saveApiKey('fixture-b',storage)
  expect(loadSavedApiKey(storage).value).toBe('fixture-b')
  expect(storage.getItem('other')).toBe('untouched')
 })
 it('clearing the field removes the saved credential immediately',()=>{
  const storage=memoryStorage()
  saveApiKey('fixture',storage)
  expect(saveApiKey(' \n\t ',storage)).toEqual({error:''})
  expect(storage.getItem(apiKeyStorageName)).toBeNull()
  expect(loadSavedApiKey(storage).value).toBe('')
 })
 it('uses the same browser storage across calls',()=>{
  const storage=memoryStorage();vi.stubGlobal('localStorage',storage)
  saveApiKey('fixture-browser-key')
  expect(loadSavedApiKey().value).toBe('fixture-browser-key')
 })
 it('reports blocked reads without exposing the underlying error',()=>{
  const storage=memoryStorage()
  storage.getItem=()=>{throw Error('fixture-secret-should-not-leak')}
  const saved=loadSavedApiKey(storage)
  expect(saved.value).toBe('');expect(saved.error).toMatch(/阻止/)
  expect(saved.error).not.toContain('fixture-secret')
 })
 it('reports write failures without claiming the credential was saved',()=>{
  const storage=memoryStorage()
  storage.setItem=()=>{throw Error('fixture-secret-should-not-leak')}
  const result=saveApiKey('fixture-private-value',storage)
  expect(result.error).toMatch(/尚未保存/)
  expect(result.error).not.toContain('fixture-private-value')
  expect(result.error).not.toContain('fixture-secret')
 })
 it('reports delete failures and preserves the previous stored value',()=>{
  const storage=memoryStorage();saveApiKey('fixture',storage)
  storage.removeItem=()=>{throw Error('blocked')}
  expect(saveApiKey('',storage).error).not.toBe('')
  expect(loadSavedApiKey(storage).value).toBe('fixture')
 })
 it('handles an unavailable storage API',()=>{
  vi.stubGlobal('localStorage',undefined)
  expect(loadSavedApiKey().error).not.toBe('')
  expect(saveApiKey('fixture').error).not.toBe('')
 })
})
