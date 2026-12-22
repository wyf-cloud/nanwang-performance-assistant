import {readFileSync} from 'node:fs'
import {describe,expect,it} from 'vitest'
import {compileTemplate,parse} from '@vue/compiler-sfc'

describe('authenticated workbench template',()=>{
 it('renders the workbench as visible DOM instead of a nested native template',()=>{
  const filename='src/App.vue'
  const {descriptor,errors}=parse(readFileSync(filename,'utf8'),{filename})
  expect(errors).toEqual([])
  const compiled=compileTemplate({source:descriptor.template!.content,filename,id:'app-template-test'})
  expect(compiled.errors).toEqual([])
  expect(compiled.code).toContain('_createElementBlock(_Fragment')
  expect(compiled.code).not.toContain('_createElementBlock("template"')
 })
})