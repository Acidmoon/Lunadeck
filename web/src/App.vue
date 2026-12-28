<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { RefreshCcw } from '@lucide/vue'
import { account, identify, notice, mobile, deck, version, checkUpdate, native } from './client'
import Login from './Login.vue'
import Dashboard from './Dashboard.vue'

const loading=ref(true)
const failure=ref(false)
async function boot(){
  failure.value=false
  loading.value=true
  try { await identify() }
  catch(e) { failure.value=!(e instanceof Error && e.message==='请登录') }
  finally { loading.value=false }
}
watch(account,(current,prior)=>{
  if (current && !prior) void checkUpdate(true)
})
onMounted(()=>{
  if (mobile) void deck.ready({version})
  void boot()
})
</script>

<template>
  <main v-if="loading || failure" class="loading">
    <img src="/mark.svg" alt="" width="60">
    <h1>{{ failure ? '面板连接失败' : 'Lunadeck' }}</h1>
    <template v-if="failure">
      <p>请检查网络连接和服务器状态。</p>
      <button class="primary" @click="boot"><RefreshCcw />重新连接</button>
      <button v-if="native?.paired" @click="deck.unpair().then(boot)">清除本机配对</button>
    </template>
  </main>
  <Dashboard v-else-if="account" :user="account"/>
  <Login v-else />
  <Transition><div class="toast" role="status" v-if="notice">{{notice}}</div></Transition>
</template>
