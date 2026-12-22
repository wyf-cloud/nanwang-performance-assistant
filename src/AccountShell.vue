<script setup lang="ts">
import {computed,onMounted,onBeforeUnmount,ref} from 'vue'
import {ShieldCheck} from 'lucide-vue-next'
import {disposeAuth,useAuth} from './auth/auth'
import App from './App.vue'
import AuthPage from './AuthPage.vue'
const auth=useAuth()
const {user,profile,loading,isActive,error}=auth
const recovery=ref(window.location.hash.includes('type=recovery')||new URLSearchParams(window.location.search).get('reset')==='1')
const accountKey=computed(()=>isActive.value?user.value?.id:null)
function checkRecovery(){if(window.location.hash.includes('type=recovery'))recovery.value=true}
onMounted(()=>{window.addEventListener('hashchange',checkRecovery);void auth.initialize()})
onBeforeUnmount(()=>{window.removeEventListener('hashchange',checkRecovery);disposeAuth()})
</script>
<template>
 <div v-if="loading" class="auth-loading">正在检查登录状态…</div>
 <AuthPage v-else-if="!user||recovery" :recovery="recovery"/>
 <section v-else-if="!isActive" class="account-state">
  <div class="account-state-card"><ShieldCheck :size="34"/>
   <h1>{{profile?.status==='pending'?'账号等待管理员启用':'账号暂未获得使用权限'}}</h1>
   <p v-if="profile?.status==='pending'">管理员启用账号后即可进入平台。</p>
   <p v-else-if="profile?.status==='disabled'||profile?.status==='deleted'">当前账号已被停用，请联系管理员。</p>
   <p v-else>{{error||'请联系管理员核对账号配置。'}}</p>
   <button class="primary" @click="auth.signOut()">退出登录</button>
  </div>
 </section>
 <App v-else-if="accountKey" :key="accountKey"/>
</template>
