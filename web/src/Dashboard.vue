<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import {
  ArrowUpRight, Check, ChevronRight, CircleUserRound, Cloud, CloudRain, Ellipsis, FolderOpen,
  GitBranch, Globe2, HardDrive, House, ListChecks, LoaderCircle, Monitor, PanelsTopLeft, Plus,
  Puzzle, QrCode, RefreshCw, SquareCheck, Trash2, X
} from '@lucide/vue'
import { account, datetime, deck, mobile, request, tell, version, type Account } from './client'
import Access from './Access.vue'
import Dialog from './Dialog.vue'
import Machine from './Machine.vue'
import Traffic from './Traffic.vue'

type Device={
  name:string;system:string;kind:string;status:'online'|'stale'|'switching'
  cpu?:number|null;memory?:number;disk?:number|null;uptime?:number;at?:number
}
type Task={id:number;title:string;done:number}
type Link={id:number;name:string;url:string}
const props=defineProps<{user:Account}>()
const modal=ref<'access'|'modules'|'pair'|'links'|'device'>()
const devices=ref<Device[]>([]),links=ref<Link[]>([]),tasks=ref<Task[]>([])
const tick=ref(0),busy=ref(false),last=ref(0),offline=ref(false)
const activeDevice=ref(''),title=ref(''),name=ref(''),url=ref(''),linkError=ref('')
const savingTask=ref(false),savingLink=ref(false),pendingDelete=ref(0),confirmLink=ref(0)
const moduleState=computed(()=>props.user.modules)
const remaining=computed(()=>tasks.value.filter(t=>!t.done).length)
const online=computed(()=>devices.value.filter(d=>d.status==='online').length)
const detail=computed(()=>devices.value.find(d=>d.name===activeDevice.value))
const measures={cpu:'CPU',memory:'内存',disk:'磁盘'} as const
const siteIcons=[GitBranch,FolderOpen,House,CloudRain,Cloud,Globe2,PanelsTopLeft,SquareCheck]
function siteInfo(link:Link){
  const h=new URL(link.url).hostname
  const name=(link.name+' '+h).toLowerCase()
  const at=[/git/,/网盘|云盘|drive|cloudreve|download/,/主页|首页|博客|blog|^www\b/,/rain|雨/,/云|cloud/,/web|网站/,/仪表|dash|面板/,/待办|todo/].findIndex(r=>r.test(name))
  return {host:h,icon:siteIcons[at<0?5:at],color:at<0?link.id%6:at%6}
}
function age(d:Device){
  if(d.status==='online')return (d.system||'Linux').replace(/^linux$/i,'Linux')
  if(d.status==='switching')return '系统切换中'
  if(!d.at)return '等待首次上报'
  return '离线 · '+datetime(d.at)
}
function duration(s?:number){
  if (s===undefined)return '—'
  return (s>=86400?Math.floor(s/86400)+' 天 ':'')+Math.floor(s/3600%24)+' 小时 '+Math.floor(s/60%60)+' 分'
}
function value(n?:number|null){return typeof n==='number'?Math.round(n)+'%':'—'}
let syncTask=0,syncLink=0,cycle=0
async function refresh(full=true){
  if (busy.value||!account.value) return
  busy.value=true
  try{
    if(last.value)account.value=await request<Account>('me')
    const modules=account.value?.modules
    if(!modules)return
    const requests=[]
    if(modules.tasks&&!savingTask.value){
      const n=++syncTask
      requests.push(request<Task[]>('tasks').then(data=>{if(syncTask===n)tasks.value=data}))
    }
    if(modules.links&&!savingLink.value){
      const n=++syncLink
      requests.push(request<Link[]>('links').then(data=>{if(syncLink===n)links.value=data}))
    }
    if(modules.devices)requests.push(request<Device[]>('devices').then(data=>devices.value=data))
    if(full&&last.value)++tick.value
    const results=await Promise.allSettled(requests)
    const failure=results.find(x=>x.status==='rejected')
    if (failure?.status==='rejected')throw failure.reason
    last.value=Date.now()
    offline.value=false
  } catch(e) { if (full) tell(e); offline.value=true }
  finally {busy.value=false}
}
function visible(){if(!document.hidden)void refresh()}
let timer: ReturnType<typeof setInterval>
onMounted(()=>{
  void refresh()
  timer=setInterval(()=>{if(!document.hidden)void refresh(++cycle%15===0)},20000)
  document.addEventListener('visibilitychange',visible)
})
onUnmounted(()=>{clearInterval(timer);document.removeEventListener('visibilitychange',visible)})

async function task(action:'add'|'set'|'remove',item?:Task){
  if(savingTask.value)return
  if(action==='remove'&&item&&pendingDelete.value!==item.id){pendingDelete.value=item.id;return}
  if(action==='add'&&!title.value.trim())return
  savingTask.value=true
  ++syncTask
  try{
    tasks.value=await request<Task[]>('tasks',{action,title:title.value.trim(),id:item?.id,done:!item?.done})
    pendingDelete.value=0
    if(action==='add')title.value=''
  } catch(e){tell(e)}
  finally{savingTask.value=false}
}
async function link(action:'add'|'remove',id?:number){
  if(savingLink.value)return
  if(action==='remove'&&id&&confirmLink.value!==id){confirmLink.value=id;return}
  linkError.value=''
  savingLink.value=true
  ++syncLink
  try{
    let address=url.value.trim()
    if(!address.includes('://'))address='https://'+address
    if(action==='add'&&!/^https:\/\/[^/\s]+/i.test(address))throw Error('网址必须使用 HTTPS')
    links.value=await request<Link[]>('links',{action,name:name.value.trim(),url:address,id})
    confirmLink.value=0
    if(action==='add'){name.value=url.value='';modal.value=undefined}
  }catch(e){linkError.value=(e as Error).message}
  finally{savingLink.value=false}
}
function browse(url?:string){
  if(mobile)void deck.browse({url}).catch(tell)
  else if(url)window.open(url,'_blank','noopener,noreferrer')
}
function close(){
  modal.value=undefined
  name.value=url.value=linkError.value=''
  confirmLink.value=0
}
</script>
<template>
  <div class="dashboard">
    <div class="night">
      <header class="limit spread topbar">
        <div class="brand"><img src="/mark.svg" alt="">Lunadeck<span>个人面板</span></div>
        <nav>
          <button v-if="mobile" @click="browse()" aria-label="浏览器"><PanelsTopLeft/>浏览器</button>
          <template v-else>
            <button @click="modal='pair'" aria-label="配对手机" title="配对手机"><QrCode/><span>配对手机</span></button>
            <button @click="modal='modules'" aria-label="插件管理" title="插件管理"><Puzzle/><span>插件</span></button>
          </template>
          <button aria-label="登录与安全" title="登录与安全" @click="modal='access'"><CircleUserRound/></button>
        </nav>
      </header>
      <section v-if="moduleState.devices" class="devices limit">
        <div class="spread">
          <div class="line">
            <h2>我的设备</h2>
            <span v-if="!offline&&last" class="presence"><i/>{{online}} 台在线</span>
            <span v-else-if="offline" class="warning">未能刷新</span>
          </div>
          <button class="refresh" @click="refresh()" :disabled="busy" aria-label="刷新数据"><RefreshCw :class="{spin:busy}"/>{{last?new Date(last).toLocaleTimeString('zh-CN',{hour12:false}):'正在同步'}}</button>
        </div>
        <div class="fleet">
          <button class="machine" v-for="d in devices" :key="d.name" :class="{stale:d.status!=='online'}" @click="activeDevice=d.name;modal='device'">
            <div class="line">
              <Machine :kind="d.kind"/>
              <div class="grow"><h3>{{d.name}}</h3><small>{{age(d)}}</small></div>
              <ChevronRight/>
            </div>
            <div v-for="(label,k) in measures" :key="k" class="meter">
              <span>{{label}}</span><div><i :style="{width:value(d[k])}" :class="{hot:(d[k]||0)>=85}"/></div><b>{{value(d[k])}}</b>
            </div>
          </button>
          <div v-if="!devices.length" class="empty">{{offline?'无法读取设备状态':'正在读取设备状态'}}</div>
        </div>
      </section>
    </div>
    <main class="limit content">
      <section v-if="moduleState.links" class="surface shortcuts" aria-label="网站入口">
        <div class="rail">
          <button v-for="site in links" :key="site.id" @click="browse(site.url)" :title="siteInfo(site).host">
            <div class="tile" :class="'c'+siteInfo(site).color"><component :is="siteInfo(site).icon"/></div>
            <div class="site"><b>{{site.name}}</b><small>{{siteInfo(site).host}}<ArrowUpRight/></small></div>
          </button>
          <button v-if="!links.length" class="muted" @click="modal='links'"><Plus/>添加常用网站</button>
        </div>
        <button class="icon" @click="modal='links'" aria-label="管理网站入口" title="管理网站入口"><Ellipsis/></button>
      </section>
      <div class="widgets" :class="{single:!(moduleState.traffic&&moduleState.tasks)}">
        <Traffic v-if="moduleState.traffic" :tick="tick"/>
        <section v-if="moduleState.tasks" class="surface todos">
          <header class="spread"><h2>我的待办</h2><span>已完成 {{tasks.length-remaining}} / {{tasks.length}}</span></header>
          <div v-if="!tasks.length" class="empty"><ListChecks/>暂无待办</div>
          <div class="task-list" v-else>
            <div class="task" v-for="item in tasks" :key="item.id">
              <button role="checkbox" :aria-checked="!!item.done" class="check" :class="{done:item.done}" :disabled="savingTask" @click="task('set',item)">
                <span><Check v-if="item.done"/></span>{{item.title}}
              </button>
              <template v-if="pendingDelete===item.id">
                <button class="danger text-btn" @click="task('remove',item)">删除</button>
                <button class="icon" @click="pendingDelete=0" aria-label="取消"><X/></button>
              </template>
              <button class="icon" v-else :aria-label="'删除 '+item.title" @click="task('remove',item)"><X/></button>
            </div>
          </div>
          <form class="quick" @submit.prevent="task('add')">
            <input type="text" maxlength="160" placeholder="添加一条待办" aria-label="新待办" required v-model="title">
            <button class="primary" aria-label="添加待办" :disabled="savingTask||!title.trim()"><component :is="savingTask?LoaderCircle:Plus"/></button>
          </form>
        </section>
      </div>
      <section v-if="!Object.values(moduleState).some(Boolean)" class="surface empty">
        <Puzzle/>暂无启用的插件
        <button v-if="!mobile" class="text-btn" @click="modal='modules'">管理插件</button>
      </section>
      <footer class="spread">
        <small v-if="offline" class="error">连接已中断，当前为上次同步的数据</small>
        <small v-else> Lunadeck · {{version}}</small>
        <button @click="refresh()" :disabled="busy"><RefreshCw :class="{spin:busy}"/>刷新面板</button>
      </footer>
    </main>
    <Dialog v-if="modal==='device' && detail" :title="detail.name" @close="close">
      <div class="row"><Monitor/><b>系统</b>{{age(detail)}}</div>
      <div class="row"><HardDrive/><b>本次开机</b>{{duration(detail.uptime)}}</div>
      <div class="row" v-for="(label,key) in measures" :key="key"><b>{{label}}使用率</b>{{value(detail[key])}}</div>
      <p class="muted">最近上报 {{detail.at?datetime(detail.at):'暂无'}}</p>
    </Dialog>
    <Dialog v-else-if="modal==='links'" title="网站入口" @close="close">
      <form @submit.prevent="link('add')" class="add-link">
        <label for="name">显示名称</label><input id="name" required class="input" maxlength="40" v-model="name" placeholder="网站名称">
        <label for="url">网址</label><input id="url" class="input" maxlength="2048" inputmode="url" v-model="url" placeholder="https://" required>
        <button class="primary wide" :disabled="savingLink||!url.trim()||!name.trim()"><Plus/>添加网站</button>
      </form>
      <p v-if="linkError" role="alert" class="error">{{linkError}}</p>
      <div class="row" v-for="l in links" :key="l.id">
        <Globe2/><div class="grow"><b>{{l.name}}</b><small>{{siteInfo(l).host}}</small></div>
        <button class="text-btn danger" v-if="confirmLink===l.id" @click="link('remove',l.id)">确认移除</button>
        <button v-else class="icon" @click="link('remove',l.id)" :aria-label="'移除 '+l.name"><Trash2/></button>
      </div>
    </Dialog>
    <Access v-else-if="modal && modal!=='device'" :mode="modal" @close="close" @refresh="refresh()"/>
  </div>
</template>
