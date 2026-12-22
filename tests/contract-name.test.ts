import {expect,it} from 'vitest'
import {normalizeContractName,uniqueContractName} from '../src/contract-name'

it('规范化合同名称并按后缀分配最小未占用序号',()=>{
 const used=new Set([normalizeContractName('电力设备买卖合同书'),normalizeContractName('电力设备买卖合同书_01')])
 expect(uniqueContractName('电力设备买卖合同书',used,'suffix')).toEqual({name:'电力设备买卖合同书_02',changed:true})
 expect(uniqueContractName('新合同',used,'suffix')).toEqual({name:'新合同',changed:false})
})

it('前缀编号跳过已存在编号且名称比较忽略兼容字符差异',()=>{
 const used=new Set([normalizeContractName('设备合同'),normalizeContractName('01_设备合同')])
 expect(uniqueContractName('设备合同',used,'prefix')).toEqual({name:'02_设备合同',changed:true})
 expect(normalizeContractName('　设备合同　')).toBe(normalizeContractName('设备合同'))
 expect(normalizeContractName('Contract A')).toBe(normalizeContractName('contract a'))
 expect(normalizeContractName('ＡＢＣ １２')).toBe(normalizeContractName('ABC 12'))
})
