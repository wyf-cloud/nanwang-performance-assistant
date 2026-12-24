<script setup lang="ts">
import {computed,ref,onMounted} from 'vue'
import {ElMessage,ElMessageBox} from 'element-plus'
import {RefreshCw,ShieldCheck,UserCheck,UserX,X} from 'lucide-vue-next'
import {adminSetDeviceBinding,authErrorMessage,useAuth,type AdminUser, type ProfileRole} from './auth/auth'
import {getDeviceIdentity} from './browser-client'
import {deviceBindingMatches,setCurrentDevice} from './device-binding'

const emit=defineEmits<{close:[]}>()
const auth=useAuth()
const users=ref<AdminUser[]>([])
const loading=ref(false)
const error=ref('')
const filter=ref('')
const status=ref('')
const role=ref('')
const actionBusy=ref('')
const showCreate=ref(false)
const createBusy=ref(false)
const createError=ref('')
const validityUser=ref<AdminUser>()
const validityError=ref('')
const validityForm=ref({accessStartsAt:'',accessExpiresAt:''})
const validityBusy=ref(false)
const deviceUser=ref<AdminUser>()
const deviceError=ref('')
const deviceBusy=ref(false)
const deviceForm=ref({cpuSerial:'',macAddresses:''})
const newUser=ref({email:'',password:'',displayName:'',department:'',role:'user' as ProfileRole,active:true,accessStartsAt:'',accessExpiresAt:''})
const filtered=computed(()=>users.value.filter(user=>
 (!status.value||user.status===status.value)&&(!role.value||user.role===role.value)&&(!filter.value||[user.email,user.display_name,user.department||''].join(' ').toLowerCase().includes(filter.value.toLowerCase()))
))

async function load(){
 loading.value=true;error.value=''
 try{users.value=await auth.adminListUsers()}
 catch(e){error.value=authErrorMessage(e)}finally{loading.value=false}
}
async function action(user:AdminUser,kind:'approve'|'disable'|'reject'|'restore'|'set-role'|'delete',nextRole?:ProfileRole){
 const key=user.id+kind
 if(actionBusy.value)return
 if(kind==='delete'){
  try{await ElMessageBox.confirm(`确认停用 ${user.email} 的平台账号吗？此操作会立即阻止其平台访问，并保留审计记录。`,'删除账号',{confirmButtonText:'删除',cancelButtonText:'取消',type:'warning'})}
  catch{return}
 }
 actionBusy.value=key;error.value=''
 try{
  await auth.adminUserAction(user.id,kind,nextRole)
  ElMessage.success('账号状态已更新')
  await load()
 }catch(e){error.value=authErrorMessage(e)}finally{actionBusy.value=''}
}
function toIso(value:string){return value?new Date(value).toISOString():null}
function toLocalInput(value:string|null){if(!value)return '';const d=new Date(value);return new Date(d.getTime()-d.getTimezoneOffset()*60_000).toISOString().slice(0,16)}
function validWindow(start:string,end:string){return !start||!end||new Date(start).getTime()<new Date(end).getTime()}
async function createUser(){
 createError.value='';createBusy.value=true
 if(!validWindow(newUser.value.accessStartsAt,newUser.value.accessExpiresAt)){createError.value='到期时间必须晚于开始时间。';createBusy.value=false;return}
 try{await auth.adminCreateUser({...newUser.value,accessStartsAt:toIso(newUser.value.accessStartsAt)||undefined,accessExpiresAt:toIso(newUser.value.accessExpiresAt)||undefined});ElMessage.success('账号已创建');showCreate.value=false;newUser.value={email:'',password:'',displayName:'',department:'',role:'user',active:true,accessStartsAt:'',accessExpiresAt:''};await load()}
 catch(e){createError.value=authErrorMessage(e)}finally{createBusy.value=false}
}
async function resetUserPassword(user:AdminUser){
 if(actionBusy.value)return
 try{
  const {value}=await ElMessageBox.prompt(`为 ${user.email} 设置新的登录密码，保存后请通过私密渠道告知用户。`,'重设用户密码',{inputType:'password',inputValidator:value=>(value||'').length>=8||'密码至少 8 位',confirmButtonText:'保存密码',cancelButtonText:'取消',closeOnClickModal:false})
  actionBusy.value=user.id+'reset-password';error.value=''
  try{const result=await auth.adminResetPassword(user.id,value);if(result.warning)ElMessage.warning(result.warning);else ElMessage.success('用户密码已重设')}
  catch(e){error.value=authErrorMessage(e)}finally{actionBusy.value=''}
 }catch{/* The administrator cancelled the password dialog. */}
}

function editValidity(user:AdminUser){validityUser.value=user;validityError.value='';validityForm.value={accessStartsAt:toLocalInput(user.access_starts_at),accessExpiresAt:toLocalInput(user.access_expires_at)}}
async function saveValidity(){
 const target=validityUser.value;if(!target)return
 validityError.value=''
 if(!validWindow(validityForm.value.accessStartsAt,validityForm.value.accessExpiresAt)){validityError.value='到期时间必须晚于开始时间。';return}
 validityBusy.value=true
 try{await auth.adminUserAction(target.id,'set-validity',undefined,{accessStartsAt:toIso(validityForm.value.accessStartsAt),accessExpiresAt:toIso(validityForm.value.accessExpiresAt)});ElMessage.success('账号使用期限已更新');validityUser.value=undefined;await load()}
 catch(e){validityError.value=authErrorMessage(e)}finally{validityBusy.value=false}
}
function validityText(user:AdminUser){if(!user.access_starts_at&&!user.access_expires_at)return '长期有效';return `${user.access_starts_at?date(user.access_starts_at):'立即生效'} 至 ${user.access_expires_at?date(user.access_expires_at):'长期'}`}
function editDeviceBinding(user:AdminUser){deviceUser.value=user;deviceError.value='';deviceForm.value={cpuSerial:user.device_cpu_serial||'',macAddresses:(user.device_mac_addresses||[]).join('\n')}}
async function saveDeviceBinding(){
 const target=deviceUser.value;if(!target)return
 deviceError.value=''
 const cpuSerial=deviceForm.value.cpuSerial.trim().replace(/\s+/g,'').toUpperCase()
 const entries=deviceForm.value.macAddresses.split(/[\s,;，；]+/).filter(Boolean)
 const normalized=entries.map(value=>value.replace(/[:-]/g,'').toUpperCase())
 const macAddresses=[...new Set(normalized)]
 if(!cpuSerial&&!macAddresses.length){
  try{await ElMessageBox.confirm(`确认解除 ${target.email} 的电脑绑定吗？解除后该账号的设备限制将取消。`,'解除电脑绑定',{type:'warning',confirmButtonText:'解除绑定',cancelButtonText:'保留绑定'})}catch{return}
  deviceBusy.value=true
  try{await adminSetDeviceBinding(target.id,{cpuSerial:null,macAddresses:null});ElMessage.success('已清除设备绑定');deviceUser.value=undefined;await load()}catch(e){deviceError.value=authErrorMessage(e)}finally{deviceBusy.value=false}
  return
 }
 if(!cpuSerial||!macAddresses.length){deviceError.value='CPU序列号和至少一个MAC地址都需要填写。';return}
 if(!/^[0-9A-Z._-]{1,128}$/.test(cpuSerial)){deviceError.value='请按报告填写CPU序列号，最多128个字母、数字或连接符。';return}
 if(macAddresses.length>32||normalized.some(value=>!/^[0-9A-F]{12}$/.test(value)||value==='000000000000'||value==='FFFFFFFFFFFF')){deviceError.value='MAC地址格式无效，请填写完整的12位十六进制地址，每个网卡一行。';return}
 deviceBusy.value=true
 try{
  if(target.id===auth.user.value?.id){
   const identity=await getDeviceIdentity()
   if(!deviceBindingMatches({device_cpu_serial:cpuSerial,device_mac_addresses:macAddresses},identity))throw Error('管理员自己的账号须绑定当前电脑，请核对本机导出的设备信息。')
   setCurrentDevice(identity)
  }
  await adminSetDeviceBinding(target.id,{cpuSerial,macAddresses});ElMessage.success('设备绑定已保存');deviceUser.value=undefined;await load()}catch(e){deviceError.value=authErrorMessage(e)}finally{deviceBusy.value=false}
}

function date(value:string|null){return value?new Date(value).toLocaleString('zh-CN',{hour12:false}):'—'}
function statusText(value:AdminUser['status']){return ({pending:'待审核',active:'已启用',disabled:'已禁用',rejected:'已拒绝',deleted:'已删除'} as Record<string,string>)[value]||value}
function roleText(value:AdminUser['role']){return ({user:'普通用户',reviewer:'审核员',admin:'管理员'} as Record<string,string>)[value]||value}
onMounted(load)
</script>

<template>
  <div class="admin-backdrop" role="dialog" aria-modal="true">
    <section class="admin-panel">
      <header class="admin-header"><div><p class="admin-kicker"><ShieldCheck :size="16"/>平台管理</p><h2>用户与权限</h2></div><button class="icon-button" @click="emit('close')" title="关闭"><X/></button></header>
      <div class="admin-toolbar"><button class="auth-primary" @click="showCreate=!showCreate"><UserCheck :size="16"/>添加账号</button><input v-model="filter" placeholder="搜索邮箱、姓名或部门"/><select v-model="status"><option value="">全部状态</option><option value="pending">待审核</option><option value="active">已启用</option><option value="disabled">已禁用</option><option value="rejected">已拒绝</option></select><select v-model="role"><option value="">全部角色</option><option value="user">普通用户</option><option value="reviewer">审核员</option><option value="admin">管理员</option></select><button class="auth-secondary" @click="load" :disabled="loading"><RefreshCw :size="16"/>刷新</button></div>
      <p v-if="error" class="admin-error">{{error}}</p>
      <form v-if="showCreate" class="create-user-form" @submit.prevent="createUser"><h3>直接创建账号</h3><div class="create-grid"><label>姓名<input v-model.trim="newUser.displayName" required/></label><label>部门或岗位<input v-model.trim="newUser.department"/></label><label>邮箱<input v-model.trim="newUser.email" type="email" required/></label><label>初始密码<input v-model="newUser.password" type="password" minlength="8" required/></label><label>角色<select v-model="newUser.role"><option value="user">普通用户</option><option value="reviewer">审核员</option><option value="admin">管理员</option></select></label><label class="create-check"><input v-model="newUser.active" type="checkbox"/>创建后立即启用</label><label>开始使用时间（留空表示立即）<input v-model="newUser.accessStartsAt" type="datetime-local"/></label><label>到期时间（留空表示长期）<input v-model="newUser.accessExpiresAt" type="datetime-local"/></label></div><p v-if="createError" class="admin-error">{{createError}}</p><div class="create-actions"><button type="button" class="auth-secondary" @click="showCreate=false">取消</button><button class="auth-primary" :disabled="createBusy">{{createBusy?'创建中…':'创建账号'}}</button></div></form>
      <div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>用户</th><th>状态</th><th>角色</th><th>邮箱验证</th><th>注册时间</th><th>最近登录</th><th>使用期限</th><th>设备绑定</th><th>操作</th></tr></thead><tbody><tr v-for="user in filtered" :key="user.id"><td><b>{{user.display_name||'未填写姓名'}}</b><small>{{user.email}}</small><small v-if="user.department">{{user.department}}</small></td><td><span :class="['status-pill',user.status]">{{statusText(user.status)}}</span></td><td><select :value="user.role" :disabled="!!actionBusy" @change="action(user,'set-role',($event.target as HTMLSelectElement).value as ProfileRole)"><option value="user">普通用户</option><option value="reviewer">审核员</option><option value="admin">管理员</option></select></td><td>{{user.email_confirmed_at?'已验证':'未验证'}}</td><td>{{date(user.created_at)}}</td><td>{{date(user.last_login_at)}}</td><td><small>{{validityText(user)}}</small><button class="small-action good" :disabled="!!actionBusy" @click="editValidity(user)">设置期限</button></td><td><small>{{user.device_cpu_serial?'已绑定':'未绑定'}}</small><small v-if="user.device_mac_addresses?.length">{{user.device_mac_addresses.length}} 个网卡MAC</small><button class="small-action good" :disabled="!!actionBusy" @click="editDeviceBinding(user)">设置设备</button></td><td><div class="admin-actions"><button class="small-action good" :disabled="!!actionBusy" @click="resetUserPassword(user)">重设密码</button><button v-if="user.status==='pending'||user.status==='rejected'" class="small-action good" :disabled="!!actionBusy" @click="action(user,'approve')"><UserCheck :size="15"/>启用</button><button v-if="user.status==='pending'" class="small-action warn" :disabled="!!actionBusy" @click="action(user,'reject')"><UserX :size="15"/>拒绝</button><button v-if="user.status==='active'" class="small-action warn" :disabled="!!actionBusy" @click="action(user,'disable')"><UserX :size="15"/>禁用</button><button v-if="user.status==='disabled'" class="small-action good" :disabled="!!actionBusy" @click="action(user,'restore')"><UserCheck :size="15"/>恢复</button></div></td></tr><tr v-if="!filtered.length"><td colspan="9" class="admin-empty">{{loading?'加载中…':'暂无匹配用户'}}</td></tr></tbody></table></div>
      <footer class="admin-footer">共 {{filtered.length}} 个用户 <span>管理员操作会写入审批日志。</span></footer>
      <div v-if="validityUser" class="validity-backdrop" role="dialog" aria-modal="true"><form class="validity-dialog" @submit.prevent="saveValidity"><h3>设置账号使用期限</h3><p>{{validityUser.email}}。留空开始时间表示立即生效，留空到期时间表示长期有效。</p><label>开始使用时间<input v-model="validityForm.accessStartsAt" type="datetime-local"/></label><label>到期时间<input v-model="validityForm.accessExpiresAt" type="datetime-local"/></label><p v-if="validityError" class="admin-error">{{validityError}}</p><div class="create-actions"><button type="button" class="auth-secondary" @click="validityUser=undefined">取消</button><button class="auth-primary" :disabled="validityBusy">{{validityBusy?'保存中…':'保存期限'}}</button></div></form></div>
      <div v-if="deviceUser" class="validity-backdrop" role="dialog" aria-modal="true"><form class="validity-dialog device-dialog" @submit.prevent="saveDeviceBinding"><h3>设置电脑绑定</h3><p>{{deviceUser.email}}。用户可在南网连接器中点击“导出设备信息到记事本”，再把报告中的信息填入这里。</p><label>CPU序列号<input v-model.trim="deviceForm.cpuSerial" autocomplete="off" maxlength="128" placeholder="填写报告中的 CPU序列号"/></label><label>网卡MAC地址<textarea v-model="deviceForm.macAddresses" rows="5" placeholder="每行一个，例如 AA-BB-CC-DD-EE-FF" spellcheck="false"/></label><p class="device-note">至少填写一个MAC地址。登记多块网卡后，检测到任一已登记物理网卡即可通过校验。两项都清空并确认后可解除设备绑定。</p><p v-if="deviceError" class="admin-error">{{deviceError}}</p><div class="create-actions"><button type="button" class="auth-secondary" @click="deviceUser=undefined">取消</button><button class="auth-primary" :disabled="deviceBusy">{{deviceBusy?'保存中…':'保存绑定'}}</button></div></form></div>
    </section>
  </div>
</template>

<style scoped>
.admin-backdrop{position:fixed;inset:0;z-index:50;background:rgba(18,56,64,.42);display:grid;place-items:center;padding:24px}.admin-panel{width:min(1180px,100%);max-height:min(800px,calc(100vh - 48px));overflow:auto;background:#fff;border-radius:14px;box-shadow:0 20px 70px rgba(10,43,51,.28);padding:24px;color:#173e50}.admin-header{display:flex;justify-content:space-between;align-items:flex-start;gap:16px}.admin-kicker{display:flex;align-items:center;gap:6px;margin:0;color:#08765f;font-size:13px;font-weight:700}.admin-header h2{margin:6px 0 0;font-size:22px}.icon-button{border:0;background:#edf6f4;color:#35616c;border-radius:8px;padding:8px;cursor:pointer}.admin-toolbar{display:flex;gap:10px;flex-wrap:wrap;margin:20px 0}.admin-toolbar input,.admin-toolbar select,.admin-table select{border:1px solid #c9dcda;border-radius:7px;padding:9px 10px;background:#fff;color:#173e50}.admin-toolbar input{flex:1;min-width:220px}.auth-primary{display:flex;align-items:center;gap:6px;border:0;border-radius:7px;padding:9px 12px;background:#08765f;color:#fff;cursor:pointer;font-weight:700}.auth-primary:disabled{opacity:.55;cursor:not-allowed}.auth-secondary{display:flex;align-items:center;gap:6px;border:0;border-radius:7px;padding:9px 12px;background:#e8f5f2;color:#146b67;cursor:pointer;font-weight:600}.create-user-form{margin:0 0 18px;padding:16px;background:#f4faf9;border:1px solid #dbe9e7;border-radius:9px}.create-user-form h3{margin:0 0 12px;font-size:15px}.create-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:11px}.create-grid label{display:grid;gap:5px;font-size:12px;font-weight:700}.create-grid input[type=datetime-local],.validity-dialog input{box-sizing:border-box;border:1px solid #c9dcda;border-radius:7px;padding:9px 10px;background:#fff;color:#173e50}.create-grid input,.create-grid select{box-sizing:border-box;border:1px solid #c9dcda;border-radius:7px;padding:9px 10px;background:#fff;color:#173e50}.create-check{display:flex!important;align-items:center;grid-template-columns:auto 1fr;gap:7px!important}.create-check input{width:auto}.create-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:12px}.admin-error{padding:10px 12px;background:#fff2ef;color:#a33d2e;border-radius:7px;font-size:13px}.admin-table-wrap{overflow:auto;border:1px solid #dbe9e7;border-radius:9px}.admin-table{width:100%;border-collapse:collapse;font-size:12px}.admin-table th,.admin-table td{padding:11px 10px;border-bottom:1px solid #e6efee;text-align:left;white-space:nowrap}.admin-table th{background:#f4faf9;color:#53727b;font-weight:700}.admin-table td:first-child{min-width:170px;white-space:normal}.admin-table td:first-child small{display:block;color:#708891;margin-top:3px}.status-pill{display:inline-block;padding:4px 8px;border-radius:999px;background:#eef2f2;color:#62777e}.status-pill.pending{background:#fff4dc;color:#87601b}.status-pill.active{background:#e4f5ee;color:#08765f}.status-pill.disabled,.status-pill.rejected{background:#fff0ed;color:#a33d2e}.admin-actions{display:flex;gap:6px}.small-action{display:flex;align-items:center;gap:4px;border:0;border-radius:6px;padding:6px 8px;cursor:pointer;font-size:12px}.small-action.good{background:#e5f5f0;color:#08765f}.small-action.warn{background:#fff4dc;color:#87601b}.small-action:disabled{opacity:.55;cursor:not-allowed}.admin-empty{text-align:center;color:#7d9197;padding:34px!important}.admin-footer{display:flex;gap:14px;margin-top:14px;color:#5d7780;font-size:12px}.admin-footer span{color:#889ba0}.validity-backdrop{position:fixed;inset:0;z-index:60;background:rgba(18,56,64,.45);display:grid;place-items:center;padding:20px}.validity-dialog{width:min(440px,100%);box-sizing:border-box;background:#fff;border-radius:12px;padding:22px;box-shadow:0 18px 60px rgba(10,43,51,.3)}.validity-dialog h3{margin:0 0 8px}.validity-dialog p{color:#58737c;font-size:13px}.validity-dialog label{display:grid;gap:6px;margin:14px 0;font-weight:700;font-size:13px}.device-dialog textarea{box-sizing:border-box;width:100%;resize:vertical;border:1px solid #c9dcda;border-radius:7px;padding:9px 10px;background:#fff;color:#173e50;font:13px Consolas,monospace}.device-note{line-height:1.6}
</style>
