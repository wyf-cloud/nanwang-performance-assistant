<script setup lang="ts">
import {computed,ref,onMounted} from 'vue'
import {ElMessage,ElMessageBox} from 'element-plus'
import {RefreshCw,ShieldCheck,UserCheck,UserX,X} from 'lucide-vue-next'
import {authErrorMessage,useAuth,type AdminUser, type ProfileRole} from './auth/auth'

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
const newUser=ref({email:'',password:'',displayName:'',department:'',role:'user' as ProfileRole,active:true})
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
async function createUser(){
 createError.value='';createBusy.value=true
 try{await auth.adminCreateUser(newUser.value);ElMessage.success('账号已创建');showCreate.value=false;newUser.value={email:'',password:'',displayName:'',department:'',role:'user',active:true};await load()}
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
      <form v-if="showCreate" class="create-user-form" @submit.prevent="createUser"><h3>直接创建账号</h3><div class="create-grid"><label>姓名<input v-model.trim="newUser.displayName" required/></label><label>部门或岗位<input v-model.trim="newUser.department"/></label><label>邮箱<input v-model.trim="newUser.email" type="email" required/></label><label>初始密码<input v-model="newUser.password" type="password" minlength="8" required/></label><label>角色<select v-model="newUser.role"><option value="user">普通用户</option><option value="reviewer">审核员</option><option value="admin">管理员</option></select></label><label class="create-check"><input v-model="newUser.active" type="checkbox"/>创建后立即启用</label></div><p v-if="createError" class="admin-error">{{createError}}</p><div class="create-actions"><button type="button" class="auth-secondary" @click="showCreate=false">取消</button><button class="auth-primary" :disabled="createBusy">{{createBusy?'创建中…':'创建账号'}}</button></div></form>
      <div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>用户</th><th>状态</th><th>角色</th><th>邮箱验证</th><th>注册时间</th><th>最近登录</th><th>操作</th></tr></thead><tbody><tr v-for="user in filtered" :key="user.id"><td><b>{{user.display_name||'未填写姓名'}}</b><small>{{user.email}}</small><small v-if="user.department">{{user.department}}</small></td><td><span :class="['status-pill',user.status]">{{statusText(user.status)}}</span></td><td><select :value="user.role" :disabled="!!actionBusy" @change="action(user,'set-role',($event.target as HTMLSelectElement).value as ProfileRole)"><option value="user">普通用户</option><option value="reviewer">审核员</option><option value="admin">管理员</option></select></td><td>{{user.email_confirmed_at?'已验证':'未验证'}}</td><td>{{date(user.created_at)}}</td><td>{{date(user.last_login_at)}}</td><td><div class="admin-actions"><button class="small-action good" :disabled="!!actionBusy" @click="resetUserPassword(user)">重设密码</button><button v-if="user.status==='pending'||user.status==='rejected'" class="small-action good" :disabled="!!actionBusy" @click="action(user,'approve')"><UserCheck :size="15"/>启用</button><button v-if="user.status==='pending'" class="small-action warn" :disabled="!!actionBusy" @click="action(user,'reject')"><UserX :size="15"/>拒绝</button><button v-if="user.status==='active'" class="small-action warn" :disabled="!!actionBusy" @click="action(user,'disable')"><UserX :size="15"/>禁用</button><button v-if="user.status==='disabled'" class="small-action good" :disabled="!!actionBusy" @click="action(user,'restore')"><UserCheck :size="15"/>恢复</button></div></td></tr><tr v-if="!filtered.length"><td colspan="7" class="admin-empty">{{loading?'加载中…':'暂无匹配用户'}}</td></tr></tbody></table></div>
      <footer class="admin-footer">共 {{filtered.length}} 个用户 <span>管理员操作会写入审批日志。</span></footer>
    </section>
  </div>
</template>

<style scoped>
.admin-backdrop{position:fixed;inset:0;z-index:50;background:rgba(18,56,64,.42);display:grid;place-items:center;padding:24px}.admin-panel{width:min(1180px,100%);max-height:min(800px,calc(100vh - 48px));overflow:auto;background:#fff;border-radius:14px;box-shadow:0 20px 70px rgba(10,43,51,.28);padding:24px;color:#173e50}.admin-header{display:flex;justify-content:space-between;align-items:flex-start;gap:16px}.admin-kicker{display:flex;align-items:center;gap:6px;margin:0;color:#08765f;font-size:13px;font-weight:700}.admin-header h2{margin:6px 0 0;font-size:22px}.icon-button{border:0;background:#edf6f4;color:#35616c;border-radius:8px;padding:8px;cursor:pointer}.admin-toolbar{display:flex;gap:10px;flex-wrap:wrap;margin:20px 0}.admin-toolbar input,.admin-toolbar select,.admin-table select{border:1px solid #c9dcda;border-radius:7px;padding:9px 10px;background:#fff;color:#173e50}.admin-toolbar input{flex:1;min-width:220px}.auth-primary{display:flex;align-items:center;gap:6px;border:0;border-radius:7px;padding:9px 12px;background:#08765f;color:#fff;cursor:pointer;font-weight:700}.auth-primary:disabled{opacity:.55;cursor:not-allowed}.auth-secondary{display:flex;align-items:center;gap:6px;border:0;border-radius:7px;padding:9px 12px;background:#e8f5f2;color:#146b67;cursor:pointer;font-weight:600}.create-user-form{margin:0 0 18px;padding:16px;background:#f4faf9;border:1px solid #dbe9e7;border-radius:9px}.create-user-form h3{margin:0 0 12px;font-size:15px}.create-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:11px}.create-grid label{display:grid;gap:5px;font-size:12px;font-weight:700}.create-grid input,.create-grid select{box-sizing:border-box;border:1px solid #c9dcda;border-radius:7px;padding:9px 10px;background:#fff;color:#173e50}.create-check{display:flex!important;align-items:center;grid-template-columns:auto 1fr;gap:7px!important}.create-check input{width:auto}.create-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:12px}.admin-error{padding:10px 12px;background:#fff2ef;color:#a33d2e;border-radius:7px;font-size:13px}.admin-table-wrap{overflow:auto;border:1px solid #dbe9e7;border-radius:9px}.admin-table{width:100%;border-collapse:collapse;font-size:12px}.admin-table th,.admin-table td{padding:11px 10px;border-bottom:1px solid #e6efee;text-align:left;white-space:nowrap}.admin-table th{background:#f4faf9;color:#53727b;font-weight:700}.admin-table td:first-child{min-width:170px;white-space:normal}.admin-table td:first-child small{display:block;color:#708891;margin-top:3px}.status-pill{display:inline-block;padding:4px 8px;border-radius:999px;background:#eef2f2;color:#62777e}.status-pill.pending{background:#fff4dc;color:#87601b}.status-pill.active{background:#e4f5ee;color:#08765f}.status-pill.disabled,.status-pill.rejected{background:#fff0ed;color:#a33d2e}.admin-actions{display:flex;gap:6px}.small-action{display:flex;align-items:center;gap:4px;border:0;border-radius:6px;padding:6px 8px;cursor:pointer;font-size:12px}.small-action.good{background:#e5f5f0;color:#08765f}.small-action.warn{background:#fff4dc;color:#87601b}.small-action:disabled{opacity:.55;cursor:not-allowed}.admin-empty{text-align:center;color:#7d9197;padding:34px!important}.admin-footer{display:flex;gap:14px;margin-top:14px;color:#5d7780;font-size:12px}.admin-footer span{color:#889ba0}
</style>
