<script setup lang="ts">
import {deviceLoginRequest} from './device-auth'
</script>
<template>
 <div v-if="deviceLoginRequest" class="device-login-overlay">
  <section class="device-login-card" role="dialog" aria-modal="true" aria-labelledby="device-login-title">
   <h2 id="device-login-title">验证当前电脑</h2>
   <p>请打开当前电脑上的南网连接器，核对以下确认码，然后在连接器中确认登录。</p>
   <strong class="device-confirmation-code">{{deviceLoginRequest.confirmationCode}}</strong>
   <a class="device-login-open" :href="deviceLoginRequest.url" rel="noreferrer">打开本机连接器</a>
   <p class="device-login-help">浏览器提示打开南网连接器时，请选择打开。需要连接器 1.14.1 或更高版本，普通账号仅允许绑定电脑通过验证。</p>
   <p class="device-login-help">仅确认您当前发起且确认码一致的登录。请勿转发验证链接。</p>
   <button class="device-login-cancel" type="button" @click="deviceLoginRequest.cancel()">取消登录</button>
  </section>
 </div>
</template>
<style scoped>
.device-login-overlay{position:fixed;inset:0;z-index:10000;display:grid;place-items:center;padding:24px;background:#12343c99}
.device-login-card{box-sizing:border-box;width:min(460px,100%);padding:32px;border-radius:18px;background:#fff;box-shadow:0 16px 64px #12343c33;color:#244652;text-align:center}
.device-login-card h2{margin:0 0 16px;font-size:24px}.device-login-card p{line-height:1.7}
.device-confirmation-code{display:block;margin:20px 0;font:700 36px monospace;letter-spacing:.18em;color:#087f70}
.device-login-open{display:block;padding:13px 20px;border-radius:8px;background:#087f70;color:#fff;text-decoration:none;font-weight:600}
.device-login-help{font-size:13px;color:#5c7480}.device-login-cancel{margin-top:6px;border:1px solid #d2e0e4;background:#fff;padding:10px 24px;border-radius:8px;color:#244652;cursor:pointer}
</style>
