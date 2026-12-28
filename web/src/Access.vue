<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { Check, Copy, Laptop, LoaderCircle, LogOut, QrCode, RotateCw, Smartphone } from '@lucide/vue'
import { account, checkUpdate, clearAccount, datetime, deck, mobile, native, plugins, request, staged, updating, version, type PluginName, type Session } from './client'
import Dialog from './Dialog.vue'

type Mode = 'pair'|'access'|'modules'
type Connection = Session & {created:number; used:number}
type Invitation = {qr:string;link:string;expires:number}
type PairState = {ended?:boolean;code?:string;device?:string;approved?:number}
const props=defineProps<{mode:Mode}>()
const emit=defineEmits<{close:[];refresh:[]}>()
const titles={pair:'配对手机',access:'登录与安全',modules:'插件管理'}
const loading=ref(false),error=ref(''), copied=ref(false), message=ref('')
const sessions=ref<Connection[]>([])
const invitation=ref<Invitation>(),pair=ref<PairState>({})
const now=ref(Date.now())
const remaining=computed(()=>Math.max(0,Math.ceil(((invitation.value?.expires||0)-now.value)/1000)))
let poll:ReturnType<typeof setInterval>,timer:ReturnType<typeof setInterval>,checking=false,alive=true
async function perform(action:()=>Promise<void>){
  if(loading.value)return
  loading.value=true
  error.value=message.value=''
  try{await action()}
  catch(errorThrown){ error.value=(errorThrown as Error).message }
  finally{loading.value=false}
}
async function list(){
  sessions.value=(await request<{rows:Connection[]}>('sessions')).rows
}
function revoke(id:number){void perform(async()=>{await request('revoke',{id});await list()})}
function logout(){void perform(async()=>{await request('logout',{});clearAccount()})}
async function pollOnce(){
  if (!alive||checking||!invitation.value||pair.value.ended||loading.value) return
  checking=true
  try{
    const state=await request<PairState>('pair/status')
    if(!alive||loading.value)return
    if(state.ended) {
      message.value=pair.value.approved&&remaining.value>0?'手机已连接':'本次配对已结束'
      clearInterval(poll)
    }
    pair.value=state
    error.value=''
  } catch(e){error.value=(e as Error).message}
  finally{checking=false}
}
function create(){
  void perform(async()=>{
    clearInterval(poll)
    pair.value={}
    invitation.value=undefined
    copied.value=false
    const result=await request<Invitation>('pair/create',{})
    if(!alive){void request('pair/cancel',{}).catch(()=>{});return}
    now.value=Date.now()
    invitation.value=result
    poll=setInterval(pollOnce,1550)
  })
}
function approve(){
  void perform(async()=>{
    await request('pair/approve',{code:pair.value.code})
    pair.value.approved=1
  })
}
async function copy(){
  try {await navigator.clipboard.writeText(invitation.value!.link);copied.value=true}
  catch{error.value='无法写入剪贴板，请改用扫码'}
}
function change(name:PluginName,enabled:boolean,reload=false){
  void perform(async()=>{
    const result=await request<{modules:Record<PluginName,boolean>}>('modules',{name,enabled,reload})
    if(account.value) account.value.modules=result.modules
    message.value=plugins[name]+(reload?'已重载':enabled?'已启用':'已停用')
    emit('refresh')
  })
}
function close(){emit("close")}
onMounted(()=>{
  if(props.mode==='access'&&!mobile)void perform(list)
  if(props.mode==='pair'){create();timer=setInterval(()=>now.value=Date.now(),500)}
})
onUnmounted(()=>{
  alive=false
  clearInterval(poll)
  clearInterval(timer)
  if(invitation.value&&!pair.value.ended&&!pair.value.approved)void request('pair/cancel',{}).catch(()=>{})
})
</script>
<template>
  <Dialog :title="titles[mode]" @close="close">
    <div v-if="mode==='pair'" class="pair">
      <template v-if="invitation && !pair.ended && remaining">
        <template v-if="!pair.code">
          <p>请用 Lunadeck 安卓端扫描此码。</p>
          <img :src="invitation.qr" alt="一次性配对二维码" width="230" height="230">
          <p class="muted">{{remaining}} 秒后失效，请勿转发</p>
          <button class="secondary wide" @click="copy"><component :is="copied?Check:Copy"/>{{copied?'配对链接已复制':'复制一次性配对链接'}}</button>
        </template>
        <template v-else>
          <div class="pair-code">{{pair.code}}</div>
          <p class="wrap">设备 · {{pair.device}}</p>
          <p v-if="pair.approved" class="help"><LoaderCircle class="spin"/>已批准，等待手机接收</p>
          <template v-else>
            <p class="muted">请核对手机上的六位数字。若并非本人操作，请立即关闭窗口。</p>
            <button class="primary wide" @click="approve" :disabled="loading"><Check/>数字一致，批准连接</button>
          </template>
        </template>
      </template>
      <div v-else-if="loading" class="empty"><LoaderCircle class="spin"/>正在生成配对码</div>
      <template v-else>
        <p v-if="!message" class="muted">二维码已过期或不可用</p>
        <button class="secondary wide" @click="create"><QrCode/>重新生成</button>
      </template>
    </div>
    <template v-else-if="mode==='modules'&&account">
      <p class="muted">停用会隐藏组件并关闭相应接口，已保存的数据会保留。</p>
      <div v-for="(title,key) in plugins" :key="key" class="row">
        <b>{{title}}</b>
        <button v-if="account.modules[key]" class="icon" :disabled="loading" :aria-label="'重载'+title" title="重载" @click="change(key,true,true)"><RotateCw/></button>
        <button role="switch" :aria-checked="account.modules[key]" :aria-label="title" :disabled="loading" class="switch" @click="change(key,!account.modules[key])"><span/></button>
      </div>
    </template>
    <template v-else-if="account">
      <template v-if="mobile">
        <p class="muted origin">{{native?.origin}}</p>
        <div class="row"><Smartphone/><b>{{account.session.name}}</b></div>
        <p class="muted">会话有效期至 {{datetime(account.session.expires)}}</p>
        <p class="muted">应用 {{native?.version}} · 界面 {{version}}</p>
        <button v-if="staged" class="secondary wide" @click="deck.restart()">重启并应用更新</button>
        <button v-else class="secondary wide" :disabled="updating" @click="checkUpdate().then(close)"><RotateCw :class="{spin:updating}"/>检查热更新</button>
      </template>
      <template v-else>
        <p class="muted">查看已登录的设备。移除后，该设备需要重新登录。</p>
        <div v-for="s in sessions" :key="s.id" class="row">
          <component :is="s.kind==='android'?Smartphone:Laptop"/>
          <div class="grow"><b>{{s.name}}</b><small>最近活动 {{datetime(s.used)}}</small></div>
          <span v-if="s.id===account.session.id" class="pill">当前会话</span>
          <button v-else class="danger text-btn" :disabled="loading" @click="revoke(s.id)">移除</button>
        </div>
      </template>
      <button class="danger secondary wide" @click="logout" :disabled="loading"><LogOut/>退出登录</button>
    </template>
    <p class="success" v-if="message" role="status">{{message}}</p>
    <p class="error" v-if="error" role="alert">{{error}}</p>
  </Dialog>
</template>
