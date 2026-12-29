<script setup lang="ts">
import {guidedMessage} from './error-guide'
import {computed,onMounted,onBeforeUnmount,onErrorCaptured,ref} from 'vue'
import {ShieldCheck} from 'lucide-vue-next'
import {disposeAuth,useAuth} from './auth/auth'
import App from './App.vue'
import AuthPage from './AuthPage.vue'
import DeviceLoginPrompt from './DeviceLoginPrompt.vue'
const auth=useAuth()
const {user,profile,loading,isActive,error,accessClock}=auth
const recovery=ref(window.location.hash.includes('type=recovery')||new URLSearchParams(window.location.search).get('reset')==='1')
const appError=ref('')
const accountKey=computed(()=>isActive.value?user.value?.id:null)
const accessWindowMessage=computed(()=>{if(profile.value?.status!=='active')return '';const now=accessClock.value;if(profile.value.access_starts_at&&new Date(profile.value.access_starts_at).getTime()>now)return `账号使用时间尚未开始，将于 ${new Date(profile.value.access_starts_at).toLocaleString('zh-CN',{hour12:false})} 开始，请届时再登录。`;if(profile.value.access_expires_at&&new Date(profile.value.access_expires_at).getTime()<=now)return `账号使用期限已于 ${new Date(profile.value.access_expires_at).toLocaleString('zh-CN',{hour12:false})} 到期，请联系管理员续期。`;return ''})
function checkRecovery(){if(window.location.hash.includes('type=recovery'))recovery.value=true}
function reload(){window.location.reload()}
onErrorCaptured((cause)=>{
 appError.value=guidedMessage(cause,'app')
 return false
})
onMounted(()=>{window.addEventListener('hashchange',checkRecovery);void auth.initialize()})
onBeforeUnmount(()=>{window.removeEventListener('hashchange',checkRecovery);disposeAuth()})
</script>
<template>
 <DeviceLoginPrompt/>
 <div v-if="loading" class="auth-loading">正在检查登录状态…</div>
 <AuthPage v-else-if="!user||recovery" :recovery="recovery"/>
 <section v-else-if="!isActive" class="account-state">
  <div class="account-state-card"><ShieldCheck :size="34"/>
   <h1>{{accessWindowMessage?'账号当前不在有效使用时间内':profile?.status==='pending'?'账号等待管理员启用':'账号暂未获得使用权限'}}</h1>
   <p v-if="accessWindowMessage">{{accessWindowMessage}}</p>
   <p v-else-if="profile?.status==='pending'">管理员启用账号后即可进入平台。</p>
   <p v-else-if="profile?.status==='disabled'||profile?.status==='deleted'">当前账号已被停用，请联系管理员。</p>
   <p v-else>{{error||'请联系管理员核对账号配置。'}}</p>
   <button class="primary" @click="auth.signOut().catch(()=>{})">退出登录</button>
  </div>
 </section>
 <div v-else-if="accountKey">
  <section v-if="appError" class="account-state" role="alert">
   <div class="account-state-card"><ShieldCheck :size="34"/>
    <h1>工作台加载遇到问题</h1>
    <p>登录状态正常，但工作台初始化失败。请刷新页面后重试。</p>
    <small class="account-startup-error">{{appError}}</small>
    <button class="primary" @click="reload">刷新页面</button>
   </div>
  </section>
  <App v-else :key="accountKey"/>
 </div>
</template>
