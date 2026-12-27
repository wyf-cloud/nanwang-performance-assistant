import {readFileSync} from 'node:fs'
import {describe,expect,it} from 'vitest'
import {compileStyle,parse} from '@vue/compiler-sfc'
import {chromium,type Browser} from 'playwright'

const projectFile='src/ProjectAttachmentList.vue'
const recognitionFile='src/RecognitionList.vue'
const projectSource=readFileSync(projectFile,'utf8')
const recognitionSource=readFileSync(recognitionFile,'utf8')
const globalStyles=readFileSync('src/style.css','utf8')

function componentStyles(filename:string,id:string){
 const {descriptor,errors}=parse(readFileSync(filename,'utf8'),{filename})
 expect(errors).toEqual([])
 const style=descriptor.styles.find(item=>item.scoped)
 expect(style).toBeDefined()
 const result=compileStyle({filename,id,source:style!.content,scoped:true})
 expect(result.errors).toEqual([])
 return result.code
}

let browser:Browser

describe('project tree root alignment',()=>{
 it('keeps both tree roots at the left edge and gives child folders only a small indent',async()=>{
  expect(projectSource).toContain("row.node.kind==='project'?0:Math.max(12,row.depth*12)")
  expect(projectSource).toMatch(/\.tree-toggle\{[^}]*justify-content:flex-start!important/)
  expect(recognitionSource).toContain('class="recognition-tree-spacer"')
  expect(recognitionSource).toContain('class="recognition-tree-name-cell" colspan="6"')
  expect(recognitionSource).toContain("row.node.kind==='project'?0:Math.max(12,row.depth*12)")
  expect(recognitionSource).toMatch(/\.recognition-tree-toggle\{[^}]*justify-content:flex-start!important/)

  browser=await chromium.launch({channel:'chrome',headless:true})
  const page=await browser.newPage({viewport:{width:1100,height:800}})
  try{
   const projectId='tree-project-layout',recognitionId='tree-recognition-layout'
   const projectCss=componentStyles(projectFile,projectId)
   const recognitionCss=componentStyles(recognitionFile,recognitionId)
   await page.setContent(`<!doctype html><meta charset="utf-8"><style>${globalStyles}</style><style>${projectCss}</style><style>${recognitionCss}</style>
    <div class="attachment-tree" data-v-${projectId} style="width:800px"><div class="attachment-tree-scroll">
     <div id="project-root" class="attachment-tree-row tree-project" data-v-${projectId}><button class="tree-toggle" data-v-${projectId} style="--tree-indent:0px"><svg id="project-root-icon"></svg><svg></svg><b>项目根目录</b></button><span class="tree-kind" data-v-${projectId}>项目</span><span class="tree-size" data-v-${projectId}>—</span></div>
     <div id="project-folder" class="attachment-tree-row tree-folder" data-v-${projectId}><button class="tree-toggle" data-v-${projectId} style="--tree-indent:12px"><svg id="project-folder-icon"></svg><svg></svg><b>合同附件</b></button><span class="tree-kind" data-v-${projectId}>文件夹</span><span class="tree-size" data-v-${projectId}>—</span></div>
    </div></div>
    <div class="recognition-scroll" data-v-${recognitionId} style="width:800px"><table class="recognition-table" data-v-${recognitionId}><colgroup><col style="width:42px"><col><col style="width:72px"><col style="width:96px"><col style="width:90px"><col style="width:170px"><col style="width:78px"></colgroup><tbody>
     <tr id="recognition-root" class="recognition-tree-row" data-v-${recognitionId}><td class="recognition-tree-spacer" data-v-${recognitionId}></td><td class="recognition-tree-name-cell" colspan="6" data-v-${recognitionId}><button class="recognition-tree-toggle" data-v-${recognitionId} style="--tree-indent:0px"><svg id="recognition-root-icon"></svg><svg></svg><b>项目根目录</b></button></td></tr>
     <tr id="recognition-folder" class="recognition-tree-row" data-v-${recognitionId}><td class="recognition-tree-spacer" data-v-${recognitionId}></td><td class="recognition-tree-name-cell" colspan="6" data-v-${recognitionId}><button class="recognition-tree-toggle" data-v-${recognitionId} style="--tree-indent:12px"><svg id="recognition-folder-icon"></svg><svg></svg><b>合同附件</b></button></td></tr>
    </tbody></table></div>`)

   const measurements=await page.evaluate(()=>{
    const left=(selector:string)=>document.querySelector<HTMLElement>(selector)!.getBoundingClientRect().left
    const style=(selector:string)=>getComputedStyle(document.querySelector<HTMLElement>(selector)!).justifyContent
    return {
     projectRootOffset:left('#project-root-icon')-left('#project-root'),
     projectFolderOffset:left('#project-folder-icon')-left('#project-folder'),
     recognitionRootOffset:left('#recognition-root-icon')-left('#recognition-root td:nth-child(2)'),
     recognitionFolderOffset:left('#recognition-folder-icon')-left('#recognition-folder td:nth-child(2)'),
     projectJustification:style('#project-root button'),
     recognitionJustification:style('#recognition-root button')
    }
   })
   expect(measurements).toMatchObject({projectRootOffset:0,projectFolderOffset:12,recognitionRootOffset:0,recognitionFolderOffset:12})
   expect(['flex-start','flow-start']).toContain(measurements.projectJustification)
   expect(['flex-start','flow-start']).toContain(measurements.recognitionJustification)
  }finally{await page.close();await browser.close()}
 })
})
