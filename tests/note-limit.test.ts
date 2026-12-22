import {describe,expect,it} from 'vitest'
import {NOTE_MAX_LENGTH,generatedContractNote,noteLengthError} from '../src/note-limit'

describe('备注长度统一规则',()=>{
 it.each([0,199,200])('%i 字符原样保留且允许通过',length=>{
  const note='备'.repeat(length)
  expect(generatedContractNote([note])).toBe(note)
  expect(noteLengthError(note)).toBe('')
 })
 it.each([201,501,2000])('AI 生成 %i 字符时限制为200字符并明确标记省略',length=>{
  const note='备'.repeat(length),generated=generatedContractNote([note])
  expect(generated.length).toBe(NOTE_MAX_LENGTH)
  expect(generated.endsWith('…')).toBe(true)
  expect(noteLengthError(note)).toContain(String(length))
  expect(noteLengthError(generated)).toBe('')
 })
 it('合并去重后再次限长，空格和标点也计入',()=>{
  expect(generatedContractNote(['合同说明','合同说明','物资说明',undefined,''])).toBe('合同说明；物资说明')
  expect(generatedContractNote(['甲'.repeat(100),'乙'.repeat(100)]).length).toBe(200)
  expect(noteLengthError('a'.repeat(199)+'； ')).toContain('201')
 })
 it('按平台UTF-16上限计数，截断时保留完整的代理对',()=>{
  const note='备'.repeat(198)+'😀'+'备注',generated=generatedContractNote([note])
  expect(generated).toBe('备'.repeat(198)+'…')
  expect(generated.length).toBeLessThanOrEqual(200)
  expect(noteLengthError('😀'.repeat(100))).toBe('')
  expect(noteLengthError('😀'.repeat(101))).toContain('202')
 })
})
