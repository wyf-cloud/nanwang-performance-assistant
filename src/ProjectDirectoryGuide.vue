<script setup lang="ts">
import {computed} from 'vue'
import {FolderTree,ChevronRight,MousePointer2,RefreshCw,CheckCheck,ArrowRight} from 'lucide-vue-next'
import {demo,title,projectDataDir,projectDirs,invoiceDirs,invoiceFolder} from './model'
import GuideSymbol from './GuideSymbol.vue'
const props=defineProps<{rootName?:string,platform?:boolean,contractOnly?:boolean}>()
const tree=computed(()=>[
 {kind:'root',text:(props.rootName||'南网2027年度业绩资料库')+'/'},
 {kind:'sample',text:'├─ '+demo+'/'},
 {kind:'sample',text:'│  ├─ 附件命名规则.txt'},
 {kind:'sample',text:'│  ├─ 业绩申报总表示例.xlsx'},
 {kind:'sample',text:'│  ├─ XXX项目1/    ← 复制这个项目文件夹'},
 {kind:'sample',text:'│  └─ XXX项目2/'},
 {kind:'project',text:'├─ 01_项目数据/   ← 所有实际项目放这里'},
 {kind:'project',text:'│  ├─ 实际项目甲/ ← 复制样例项目后重命名'},
 {kind:'project',text:props.contractOnly?'│  │  └─ 01_合同附件/合同A.pdf、合同B.pdf':'│  │  ├─ 01_合同附件/合同A.pdf、合同B.pdf'},
 ...(props.contractOnly?[]:[
 {kind:'project',text:'│  │  └─ 02_发票附件/'},
 {kind:'project',text:'│  │     ├─ 发票_01/'},
 {kind:'project',text:'│  │     │  ├─ 01_发票附件/发票1.pdf'},
 {kind:'project',text:'│  │     │  ├─ 02_发票查验截图/发票1.png'},
 {kind:'project',text:'│  │     │  └─ 03_销售方名称变更证明/'},
 {kind:'project',text:'│  │     └─ 发票_02/'},
 {kind:'project',text:'│  │        ├─ 01_发票附件/发票2.pdf'},
 {kind:'project',text:'│  │        ├─ 02_发票查验截图/发票2.png'},
 {kind:'project',text:'│  │        └─ 03_销售方名称变更证明/'},
 ]),
 {kind:'project',text:'│  └─ 实际项目乙/ ← 使用同样的目录结构'},
 {kind:'root',text:'├─ '+title+'    ← 所有项目共用'},
 {kind:'root',text:'├─ 资料填写说明.txt'},
 {kind:'output',text:'├─ 02_录入结果/    ← 程序保存报告'},
 {kind:'output',text:'├─ 03_运行日志/    ← 程序保存日志'},
 {kind:'output',text:'└─ 04_备份/        ← 程序保存总表备份'},
])
</script>
<template>
 <section class="directory-guide block" aria-labelledby="directory-guide-title">
  <div class="directory-guide-heading"><FolderTree/><div><h2 id="directory-guide-title">实际项目文件夹怎么建</h2><p v-if="contractOnly">将合同原件放入项目的合同附件目录，再填写总表并预检。</p><p v-else>先新建或打开资料库。前四步在电脑的文件资源管理器中操作，第五步回到本页同步。</p></div></div>
  <div class="directory-guide-layout">
   <div class="directory-reference">
   <figure class="directory-map">
    <figcaption>项目目录树 <span>实际项目统一放在 01_项目数据 内</span></figcaption>
    <pre aria-label="实际项目文件夹结构"><span v-for="(line,i) in tree" :key="i" :class="line.kind">{{line.text}}{{'\n'}}</span></pre>
    <div class="directory-legend" aria-label="目录图例"><span><i class="sample"/>样例 · 查看与复制</span><span><i class="project"/>实际项目 · 放真实资料</span><span><i class="output"/>输出 · 程序自动保存</span></div>
   </figure>
   <div class="directory-notes">
    <b><CheckCheck/>建好后，检查这三点</b>
    <p><strong>正式资料放在实际项目文件夹中</strong>。每新增一个项目，重复第一、二步。样例目录和 .txt 说明文件会被跳过。</p>
    <p><strong>附件用 PDF、JPG、JPEG 或 PNG 格式</strong>。<template v-if="contractOnly">只需准备合同附件，无需建立发票目录。</template><template v-else-if="platform">南网识别按目录配对。每份合同请使用独立项目，避免发票归属混淆。</template><template v-else>系统按项目和购买方匹配合同。若有多份合同匹配，请核对发票归属。</template></p>
    <p><strong>所有项目共用根目录的正式总表</strong>。样例表仅供参考，根目录的 02—04 由程序保存结果、日志和总表备份。</p>
   </div>
   </div>
   <ol class="directory-instructions" aria-label="项目建档五步图解">
    <li>
     <h3><span>第一步</span>复制样例项目</h3>
     <p>打开资料库中的 <strong>{{demo}}</strong>。单击选中 <strong>XXX项目1</strong>，按 <em>Ctrl + C</em> 复制整个文件夹。不要剪切，也不用打开这个文件夹。</p>
     <figure class="diagram" aria-label="在样例目录选中项目文件夹，复制整个项目">
      <span class="item"><GuideSymbol kind="folder"/>00_填写样例</span>
      <ChevronRight/>
      <span class="item selection"><GuideSymbol kind="folder"/>XXX项目1<MousePointer2 class="pointer"/></span>
      <span class="keys"><kbd>Ctrl</kbd> + <kbd>C</kbd></span>
     </figure>
    </li>
    <li>
     <h3><span>第二步</span>粘贴到项目数据目录并重命名</h3>
     <p>返回资料库根目录，打开 <strong>{{projectDataDir}}</strong>，按 <em>Ctrl + V</em> 粘贴。选中副本，按 F2 改成实际项目名称（如“实际项目甲”），再按回车确认。</p>
     <figure class="diagram" aria-label="在项目数据中粘贴，将副本改名为实际项目甲">
      <span class="item"><GuideSymbol kind="project"/>{{projectDataDir}}</span>
      <span class="route"><span><kbd>Ctrl</kbd> + <kbd>V</kbd></span><ArrowRight/><kbd>F2</kbd></span>
      <span class="item"><GuideSymbol kind="folder"/><span class="rename">实际项目甲</span></span>
     </figure>
    </li>
    <li>
     <h3><span>第三步</span>直接放入合同原件</h3>
     <p>打开刚改名的项目，把合同原件直接放进 <strong>{{projectDirs[0]}}/</strong>。<template v-if="platform">同一合同的多份原件放在同一层，不同合同请分项目存放。</template><template v-else>多份合同放在同一层，保留各自的文件名。</template>无需新建 HT 子目录，旧版目录仍可读取。</p>
     <figure class="diagram" aria-label="合同附件文件夹内可直接放多份合同">
      <span class="item"><GuideSymbol kind="folder"/>{{projectDirs[0]}}</span>
      <ChevronRight/>
      <span class="item"><GuideSymbol kind="pdf"/>合同A.pdf</span>
      <span class="item"><GuideSymbol kind="pdf"/>合同B.pdf</span>
     </figure>
    </li>
    <li v-if="!contractOnly">
     <h3><span>第四步</span>一张发票一个文件夹</h3>
     <p>打开项目中的 <strong>{{projectDirs[1]}}</strong>。第一张票用 <strong>{{invoiceFolder(1)}}</strong>，第二张用 <strong>{{invoiceFolder(2)}}</strong>。按下图分放原件、查验截图和更名证明。若文件夹不够，从样例再复制一个空的发票文件夹，按顺序编号。</p>
     <figure class="diagram invoice-tree" aria-label="发票第一组的三个子目录及文件示例">
      <span class="item group"><GuideSymbol kind="folder"/>{{invoiceFolder(1)}}</span>
      <div class="branches">
       <div v-for="(folder,i) in invoiceDirs" :key="folder" class="branch">
        <span class="item"><GuideSymbol kind="folder"/>{{folder}}</span>
        <span class="item"><GuideSymbol :kind="i===1?'png':'pdf'"/>{{['发票1.pdf','发票1.png','按需提供'][i]}}</span>
       </div>
      </div>
     </figure>
    </li>
    <li v-if="contractOnly">
     <h3><span>第四步</span>核对合同路径，开始整表预检</h3>
     <p>在总表“合同信息”的销售合同附件列填写原件相对路径。保存并关闭总表后，点击“开始整表预检”。</p>
    </li>
    <li v-else-if="platform">
     <h3><span>第五步</span>核对合同路径，开始整表预检</h3>
     <p>确认总表“合同信息”的销售合同附件路径与项目一致，保存并关闭总表。发票按目录读取，发票信息和物资明细留空即可。回到工作台点击“开始整表预检”。</p>
    </li>
    <li v-else>
     <h3><span>第五步</span>回到工作台，同步附件路径</h3>
     <p>保存并关闭总表，在下方“项目扫描与 AI 识别”中点击<strong>“同步总表附件路径”</strong>。系统会扫描全部项目，无需勾选。写入前自动备份，同步后请查看更新数量和“待核对”提示。</p>
     <figure class="diagram" aria-label="同步全部项目的附件路径至正式总表">
      <span class="item sync"><RefreshCw/>同步总表附件路径<MousePointer2 class="pointer"/></span>
      <ArrowRight/>
      <span class="item"><GuideSymbol kind="xlsx"/>{{title}}</span>
     </figure>
     <p class="extra">仅在需要 AI 识别时，才点击“扫描项目”并勾选合同和发票。</p>
    </li>
   </ol>
  </div>
 </section>
</template>
<style scoped>
.directory-guide{margin-top:24px;min-width:0}.directory-guide-heading{display:flex;gap:12px;align-items:flex-start;margin-bottom:20px}.directory-guide-heading>svg{width:25px;height:25px;color:#186b69;flex-shrink:0;margin-top:2px}.directory-guide-heading h2{margin:0 0 6px}.directory-guide-heading p{color:#567481;font-size:13px;line-height:1.7}.directory-guide-layout{display:grid;grid-template-columns:minmax(0,0.91fr) minmax(0,1.09fr);gap:26px;align-items:start}.directory-map{margin:0;min-width:0;background:#f7faf9;border:1px solid #dce7e5;border-radius:8px;overflow:hidden}.directory-map figcaption{display:flex;flex-wrap:wrap;gap:6px 14px;justify-content:space-between;padding:12px 16px;font-weight:600;border-bottom:1px solid #dce7e5;font-size:13px}.directory-map figcaption span{font-size:12px;color:#567481;font-weight:400}.directory-map pre{margin:0;padding:15px 16px;overflow-x:auto;font:12px/2.1 Consolas,'Microsoft YaHei',monospace;tab-size:2}.directory-map pre .sample{color:#687c88}.directory-map pre .project{color:#125c54;font-weight:600}.directory-map pre .root{color:#173e50;font-weight:600}.directory-map pre .output{color:#677783}.directory-legend{display:flex;flex-wrap:wrap;gap:8px 16px;padding:12px 16px;border-top:1px solid #dce7e5;font-size:11px;color:#567481}.directory-legend span{display:flex;align-items:center;gap:6px}.directory-legend i{width:9px;height:9px;border-radius:2px}.directory-legend .sample{background:#91a3ae}.directory-legend .project{background:#25756b}.directory-legend .output{background:#c3ccce}
.directory-reference {min-width:0}
.directory-notes {margin-top:18px;padding:14px 16px;background:#eef7f4;border-radius:8px}
.directory-notes b {display:flex;align-items:center;gap:7px;color:var(--accent)}
.directory-notes p,.directory-instructions .extra {font-size:12px;line-height:1.7;color:#526f7a;margin-top:8px}
.directory-notes strong,.directory-instructions strong {color:#145f5e;font-weight:600}
.directory-instructions {padding:0;margin:0;min-width:0;list-style:none;container-type:inline-size}
.directory-instructions li+li {margin-top:19px}
.directory-instructions h3 {justify-content:flex-start;font-size:16px;line-height:1.5;margin:0;gap:10px}
.directory-instructions h3 span {flex:none;line-height:24px;padding:0 10px;border-radius:5px;background:var(--accent);font-size:13px;color:white;font-weight:600}
.directory-instructions p {margin:6px 0 9px;font-size:13px;line-height:1.75;color:#425f70}
.directory-instructions .extra {margin-bottom:0}
.diagram {margin:0;display:flex;align-items:center;justify-content:space-evenly;gap:8px;min-height:66px;padding:10px 12px;border:1px solid #d8e7e8;border-radius:8px;background:radial-gradient(#dcebed .75px, transparent .9px) 0 0 / 12px 12px,#f5f9fb;font-size:13px;font-weight:600;color:#1c4355}
.diagram>svg,.route {color:#548b92}
.item,.keys {display:inline-flex;align-items:center;gap:6px;position:relative}
.keys {gap:5px;color:#496573}
kbd {padding:3px 7px;background:white;border:1px solid #bbced5;border-bottom-width:3px;border-radius:5px;font:600 13px/18px Arial,sans-serif}
.selection,.sync {border-radius:5px;padding:4px 16px 4px 10px;border:1px solid #8cbce1;background:#dfedfc}
.item .pointer {position:absolute;bottom:-9px;right:0;width:22px;height:22px;fill:#163e53;stroke:white;stroke-width:1.5;filter:drop-shadow(0 1px 1px #10364644)}
.rename {background:white;border:1px solid #629acb;padding:3px 6px;border-radius:3px}
.rename:after {content:'';margin-left:2px;border-right:1px solid #215479}
.directory-instructions em {font-style:normal;white-space:nowrap}
.route,.route span {display:flex;align-items:center;gap:5px;color:#28746f;white-space:nowrap}
.route svg {width:16px;height:16px}
.invoice-tree {gap:0;padding:10px 16px}
.group {flex-direction:column;gap:1px}
.group .guide-symbol {width:43px;height:39px}
.branches {position:relative;padding-left:30px;flex:auto;max-width:340px}
.branches:before {content:'';position:absolute;left:15px;border-left:1px solid #8dbbb9;inset-block:16.667%}
.branch {display:flex;position:relative;align-items:center;justify-content:space-between;gap:6px;min-height:33px;font-size:12px}
.branch:before {content:'';position:absolute;left:-15px;width:13px;top:50%;border-top:1px solid #8dbbb9}
.branch:nth-child(2):before {width:26px;left:-28px}
.branch .item:last-child {min-width:92px;color:#4a6574;font-weight:400}
.branch .guide-symbol {width:23px;height:21px}
.sync {background:white;border-color:#b9cfd5;padding:9px 16px 9px 11px}
.sync>svg:first-child {color:var(--accent)}
@media(max-width:1170px){
 .directory-guide-layout {grid-template-columns:minmax(0,1fr);gap:24px}
 .directory-instructions {grid-row:1}
 .directory-map pre {line-height:1.85}
}
@container (max-width:420px){
 .diagram {font-size:12px;gap:6px;padding:9px 7px}
 .diagram .item {gap:4px}
 .diagram .guide-symbol {width:28px;height:25px}
 .selection,.sync {padding:5px 7px}
 .keys {gap:3px}
 kbd {padding:2px 5px}
 .invoice-tree {gap:0}
 .branches {padding-left:22px}
 .branches:before {left:10px}
 .branch:before {left:-12px;width:11px}
 .branch:nth-child(2):before {left:-20px;width:19px}
 .branch .guide-symbol {width:20px;height:18px}
 .branch .item:last-child {min-width:82px}
}
@container (max-width:360px){
 .directory-instructions h3 {font-size:15px;gap:7px}
 .directory-instructions h3 span {padding:0 7px}
 .diagram:not(.invoice-tree) .item {flex-direction:column;text-align:center}
 .route,.route span {gap:2px}
 .route kbd {font-size:12px;padding:1px 3px}
 .diagram {gap:3px}
 .diagram .item {overflow-wrap:anywhere}
 .diagram .keys {flex-shrink:0}
 .branch {flex-wrap:wrap;gap:2px;padding:4px 0}
 .invoice-tree {display:block}
 .diagram .group {flex-direction:row;margin-left:2px}
 .branches:before {top:0}
 .branch:nth-child(2):before {left:-12px;width:11px}
}
@container (max-width:275px) {
 .branch {font-size:11px}
 .branch .item:last-child {min-width:0}
 .branch .item:last-child .guide-symbol {display:none}
 .diagram .item {font-size:11px}
 .diagram .sync {max-width:84px}
 .route {flex-direction:column}
 .route svg {display:none}
}
@media(max-width:590px){.directory-map pre{font-size:11px;padding:12px}.directory-map figcaption{padding:11px 12px}.directory-guide-heading p{font-size:12px}.directory-guide-heading h2{font-size:17px}.directory-legend{padding:11px 12px}.directory-guide{padding:17px}}
</style>
