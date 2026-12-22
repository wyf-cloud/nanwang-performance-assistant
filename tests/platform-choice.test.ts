import {describe,it,expect} from 'vitest'
import {assertPlatformList,matchExactPlatformChoice} from '../src/platform-choice'
import {defaults,platformUnits} from '../src/model'
import {mappedChoices} from '../src/choices'

const category='10kV移开式高压开关柜'
const choose=(actual:string[],requested:string,expected=mappedChoices(defaults(),category).contract['计量单位'])=>
 matchExactPlatformChoice(actual,requested,value=>value,'计量单位',expected)

describe('计量单位按唯一完整名称匹配',()=>{
 it('默认总表包含旧单位时仍能选中实时菜单中的台',()=>{
  expect(platformUnits).toContain('间隔')
  expect(choose(['台','个','%','只','套','吨','千米','组','根','Mavr','面','问隔'],'台')).toBe('台')
 })
 it.each([
  ['重排',['套','台','面']],
  ['增加其他单位',['新增单位','台','面']],
  ['删除其他单位',['台']],
 ])('菜单%s后仍按名称匹配',(label,actual)=>expect(choose(actual,'台')).toBe('台'))
 it('自定义字典按名称匹配并保留完整标点与大小写',()=>{
  expect(choose(['套','Mavr'],'Mavr',['Mavr','套'])).toBe('Mavr')
  expect(()=>choose(['套','Mvar'],'Mavr',['Mavr','套'])).toThrow(/匹配 0/)
 })
 it('只规范空白，不将台和台套、问隔和间隔相互替代',()=>{
  expect(choose([' 台 ','套'],'台')).toBe(' 台 ')
  expect(()=>choose(['台套'],'台')).toThrow(/匹配 0/)
  expect(()=>choose(['问隔'],'间隔')).toThrow(/匹配 0/)
 })
 it('目标缺失时停止，即使原下标已有另一单位',()=>{
  expect(()=>choose(['套','面'],'台')).toThrow(/匹配 0/)
 })
 it.each([['台','台'],['台',' 套 ','套'],[],['台',' ']])('空白或重复菜单停止：%j',(...actual)=>{
  expect(()=>choose(actual,'台')).toThrow(/平台选项为空或重复/)
 })
 it('实时存在但总表字典未收录的单位仍需先核对总表',()=>{
  expect(()=>choose(['件','台'],'件',['台'])).toThrow(/不在总表计量单位选项内/)
 })
 it('其他字段继续检查完整选项和顺序',()=>{
  expect(()=>matchExactPlatformChoice(['境外业绩','南网业绩'],'南网业绩',v=>v,'业绩类型',['南网业绩','境外业绩'])).toThrow(/顺序/)
  expect(()=>assertPlatformList('业主单位类别',['公司','其他'],['公司'])).toThrow(/顺序/)
 })
})

const chooseOwner=(actual:string[],requested:string,expected=defaults().owners)=>
 matchExactPlatformChoice(actual,requested,value=>value,'业主单位类别',expected)
describe('业主单位类别按唯一完整名称匹配',()=>{
 it.each([
  ['重排',['其他单位','国有企业（央企）']],
  ['无关选项增减',['新增类别','国有企业（央企）']],
  ['其他类别括号写法不同',['国有企业（央企）','民营企业（私营企业）']],
 ])('%s仍选中目标',(label,actual)=>{expect(chooseOwner(actual,'国有企业（央企）')).toBe('国有企业（央企）')})
 it('兼容总表旧半角括号与平台全角括号',()=>{
  expect(chooseOwner(['国有企业（地方国企）'],'国有企业(地方国企)')).toBe('国有企业（地方国企）')
  expect(chooseOwner(['民营企业（私营企业）'],'民营企业(私营企业)')).toBe('民营企业（私营企业）')
  expect(chooseOwner(['民营企业(私营企业)'],'民营企业（私营企业）')).toBe('民营企业(私营企业)')
 })
 it('央企、地方国企和民企保持区分，目标缺失停止',()=>{
  expect(()=>chooseOwner(['国有企业（地方国企）'],'国有企业（央企）')).toThrow(/匹配 0/)
  expect(()=>chooseOwner(['民营企业（私营企业）'],'国有企业(地方国企)')).toThrow(/匹配 0/)
 })
 it('不做部分名称匹配或任意标点替换',()=>{
  expect(()=>chooseOwner(['国有企业（央企）'],'央企',['央企'])).toThrow(/匹配 0/)
  expect(()=>chooseOwner(['国有企业[央企]'],'国有企业（央企）')).toThrow(/匹配 0/)
 })
 it.each([[],[' '],['公司','公司'],['国有企业(地方国企)','国有企业（地方国企）']])('空白和等价重复停止 %j',(...actual)=>{
  expect(()=>chooseOwner(actual,'国有企业（央企）')).toThrow(/平台选项为空或重复/)
 })
 it('实时目标仍需在总表字典中',()=>{
  expect(()=>chooseOwner(['新类别'],'新类别')).toThrow(/不在总表业主单位类别选项内/)
 })
})
