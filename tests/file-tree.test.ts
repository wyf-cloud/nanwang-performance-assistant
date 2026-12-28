import {describe,it,expect} from 'vitest'
import {buildFileTree,flattenFileTree,folderKeys} from '../src/file-tree'

const item=(path:string,name:string,project='项目甲')=>({project,projectPath:'01_项目数据/'+project,path,name})

describe('项目文件夹树',()=>{
 it('全部收起包含隐藏的子文件夹，单独展开项目不会连带展开下级',()=>{
  const roots=buildFileTree([item('01_项目数据/项目甲/附件/发票01/A.pdf','A.pdf'),item('01_项目数据/项目乙/附件/B.pdf','B.pdf','项目乙')])
  const collapsed=new Set(folderKeys(roots))
  expect(collapsed.size).toBe(5)
  const names=()=>flattenFileTree(roots,collapsed).map(row=>row.node.name)
  expect(names()).toEqual(roots.map(root=>root.name))
  collapsed.delete(roots[0].key)
  expect(names()).toEqual([roots[0].name,'附件',roots[1].name])
  collapsed.clear()
  expect(names()).toHaveLength(7)
  expect(folderKeys([])).toEqual([])
 })
 it('以项目为根并保留文件夹层级',()=>{
  const rows=flattenFileTree(buildFileTree([item('01_项目数据/项目甲/01_合同附件/合同A.pdf','合同A.pdf'),item('01_项目数据/项目甲/02_发票附件/发票01/01_发票附件/发票.pdf','发票.pdf')]),new Set())
  expect(rows.map(x=>x.node.name)).toEqual(['项目甲','01_合同附件','合同A.pdf','02_发票附件','发票01','01_发票附件','发票.pdf'])
  expect(rows.map(x=>x.depth)).toEqual([0,1,2,1,2,3,4])
 })
 it('折叠项目后只保留项目根节点',()=>{
  const [root]=buildFileTree([item('01_项目数据/项目甲/01_合同附件/合同A.pdf','合同A.pdf')]);expect(flattenFileTree([root],new Set([root.key])).map(x=>x.node.name)).toEqual(['项目甲'])
 })
})
