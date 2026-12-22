<script setup lang="ts">
import {computed,ref} from 'vue'
import {ElMessage} from 'element-plus'
import {KeyRound,Mail,ShieldCheck} from 'lucide-vue-next'
import {authErrorMessage,useAuth} from './auth/auth'
import {supabaseConfigured} from './supabase'

const props=defineProps<{recovery?:boolean}>()
const auth=useAuth()
const mode=ref<'login'|'forgot'|'reset'>(props.recovery?'reset':'login')
const email=ref('')
const password=ref('')
const busy=ref(false)
const localError=ref('')
const title=computed(()=>({login:'登录南网业绩助手',forgot:'找回登录密码',reset:'设置新密码'}[mode.value]))
const resetPasswordValue=ref('')

function fail(error:unknown){localError.value=authErrorMessage(error);ElMessage.error(localError.value)}
function clearError(){localError.value='';auth.error.value=''}

async function submitLogin(){
 clearError();busy.value=true
 try{await auth.signIn(email.value,password.value);ElMessage.success('登录成功')}
 catch(error){fail(error)}finally{busy.value=false}
}
async function submitReset(){
 clearError();busy.value=true
 try{await auth.updatePassword(resetPasswordValue.value);ElMessage.success('密码已更新，请重新进入平台');window.location.assign(window.location.pathname)}
 catch(error){fail(error)}finally{busy.value=false}
}
async function submitForgot(){
 clearError();busy.value=true
 try{await auth.resetPassword(email.value);ElMessage.success('密码重置邮件已发送，请检查邮箱')}
 catch(error){fail(error)}finally{busy.value=false}
}
function switchMode(next:typeof mode.value){mode.value=next;clearError();password.value=''}
</script>

<template>
  <main class="auth-page">
    <section class="auth-card">
      <div class="auth-mark"><ShieldCheck :size="30"/></div>
      <p class="auth-kicker">南网业绩助手</p>
      <h1>{{title}}</h1>
      <p v-if="!supabaseConfigured" class="auth-warning">系统尚未配置 Supabase，请先填写本地 `.env.local` 或部署环境变量。</p>
      <p v-else-if="mode==='forgot'" class="auth-help">输入注册邮箱，系统会发送密码重置邮件。</p>
      <p v-else-if="mode==='reset'" class="auth-help">设置新的登录密码，保存后重新进入平台。</p>
      <p v-else class="auth-help">登录后才能进入资料工作台和南网浏览器自动化功能。</p>

      <form v-if="mode==='login'" @submit.prevent="submitLogin" class="auth-form">
        <label>邮箱<input v-model.trim="email" type="email" autocomplete="email" required placeholder="name@example.com"/></label>
        <label>密码<input v-model="password" type="password" autocomplete="current-password" required minlength="8" placeholder="请输入密码"/></label>
        <button class="auth-primary" :disabled="busy||!supabaseConfigured"><KeyRound :size="17"/>{{busy?'登录中…':'登录'}}</button>
      </form>

      <form v-else-if="mode==='reset'" @submit.prevent="submitReset" class="auth-form">
        <label>新密码<input v-model="resetPasswordValue" type="password" autocomplete="new-password" required minlength="8" placeholder="至少 8 位"/></label>
        <button class="auth-primary" :disabled="busy||!supabaseConfigured"><KeyRound :size="17"/>{{busy?'保存中…':'保存新密码'}}</button>
      </form>

      <form v-else @submit.prevent="submitForgot" class="auth-form">
        <label>注册邮箱<input v-model.trim="email" type="email" required placeholder="name@example.com"/></label>
        <button class="auth-primary" :disabled="busy||!supabaseConfigured"><Mail :size="17"/>{{busy?'发送中…':'发送重置邮件'}}</button>
      </form>

      <p v-if="localError" class="auth-error">{{localError}}</p>
      <div class="auth-links">
        <button v-if="mode==='forgot'" type="button" @click="switchMode('login')">返回登录</button>
        <button v-if="mode==='login'" type="button" @click="switchMode('forgot')">忘记密码</button>
      </div>
    </section>
  </main>
</template>

<style scoped>
.auth-page{min-height:100vh;display:grid;place-items:center;padding:30px;background:linear-gradient(145deg,#e8f5f4,#f7fbfa 48%,#dcefed);color:#173e50}
.auth-card{width:min(430px,100%);padding:34px 32px;background:rgba(255,255,255,.96);border:1px solid #d7e9e6;border-radius:16px;box-shadow:0 22px 70px rgba(28,84,87,.16)}
.auth-mark{display:grid;place-items:center;width:54px;height:54px;border-radius:14px;background:#e5f5f0;color:#08765f;margin-bottom:14px}.auth-kicker{margin:0;color:#08765f;font-size:13px;font-weight:700}.auth-card h1{margin:7px 0 8px;font-size:25px}.auth-help,.auth-warning{margin:0 0 20px;font-size:13px;line-height:1.8;color:#667e88}.auth-warning{padding:10px 12px;background:#fff8e9;border-radius:8px;color:#88641c}.auth-form{display:grid;gap:14px}.auth-form label{display:grid;gap:6px;font-size:13px;font-weight:600}.auth-form input{width:100%;box-sizing:border-box;padding:11px 12px;border:1px solid #c9dcda;border-radius:8px;font:inherit;color:#173e50;background:#fff}.auth-form input:focus{outline:2px solid #b7e0d7;border-color:#138b7d}.auth-primary,.auth-secondary{display:flex;justify-content:center;align-items:center;gap:7px;border:0;border-radius:8px;padding:11px 14px;font:inherit;font-weight:700;cursor:pointer}.auth-primary{background:#08765f;color:#fff}.auth-primary:disabled,.auth-secondary:disabled{opacity:.55;cursor:not-allowed}.auth-secondary{background:#eef7f5;color:#146b67}.auth-links{display:flex;justify-content:space-between;gap:10px;margin-top:18px}.auth-links button{border:0;background:none;color:#08765f;cursor:pointer;padding:3px;font:inherit;font-size:13px}.auth-error{margin:14px 0 0;color:#a33d2e;font-size:13px;line-height:1.6}
</style>
