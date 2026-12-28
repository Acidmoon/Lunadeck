<script setup lang="ts">
import { ref, onUnmounted } from 'vue'
import { ArrowRight, Eye, EyeOff, KeyRound, LoaderCircle, ScanLine, ShieldCheck, Smartphone } from '@lucide/vue'
import { mobile, request, identify, deck, version } from './client'

const password=ref(''), revealed=ref(false)
const busy=ref(false), error=ref(''), pasting=ref(false), text=ref('')
const server=ref(''), code=ref(''), phone=ref('我的手机')
let invite='',run=0
function fail(e:unknown){error.value=e instanceof Error? e.message:'操作失败，请重试'}
async function login(){
  if (busy.value||!password.value) return
  error.value=''
  busy.value=true
  try{
    await request('login',{password:password.value})
    password.value=''
    await identify()
  } catch(e){fail(e)}
  finally{busy.value=false}
}
function parse(raw:string){
  error.value=''
  try{
    const link=new URL(raw.trim())
    const base=link.searchParams.get('origin')||''
    const origin=new URL(base)
    if (link.protocol!=='lunadeck:'||link.host!=='pair'||link.searchParams.get('v')!=='1'||
        !/^#[a-zA-Z0-9_-]{43}$/.test(link.hash)||origin.origin!==base||origin.protocol!=='https:') throw Error()
    server.value=base
    invite=link.hash.slice(1)
    text.value=''
    pasting.value=false
  }catch{ error.value='配对信息无效，请使用网页版生成的二维码' }
}
async function scan(){
  error.value=''
  try{
    const {link}=await deck.scan()
    if(link)parse(link)
    else error.value='未读取到配对码。请检查相机权限，或粘贴配对链接。'
  }catch{error.value='未能启动相机，请粘贴配对链接'}
}
function reset(){
  ++run
  invite=server.value=code.value=text.value=error.value=''
  busy.value=pasting.value=false
}
async function connect(){
  if (busy.value||!phone.value.trim()) return
  busy.value=true
  error.value=''
  const id=++run
  try{
    const pairing=await request<{claim:string;code:string}>('pair/claim',{device:phone.value.trim(),invite},server.value)
    if (id!==run) return
    code.value=pairing.code
    while (run===id){
      await new Promise(resolve=>setTimeout(resolve,1800))
      if(run!==id)return
      const response=await request<{ok?:boolean}>('pair/redeem',{claim:pairing.claim},server.value)
      if(response.ok) { await identify(); return }
    }
  }catch(e){if(run===id){reset(); fail(e)}}
  finally{if(run===id)busy.value=false}
}
onUnmounted(reset)
</script>

<template>
  <main class="entry">
    <div class="sky" aria-hidden="true">
      <svg class="orbits" viewBox="0 0 800 800" fill="none">
        <defs>
          <radialGradient id="planet" cx=".27" cy=".2" r=".8">
            <stop stop-color="#e7f6ff"/><stop offset=".48" stop-color="#a6c7ff"/>
            <stop offset=".86" stop-color="#517bce"/><stop offset="1" stop-color="#38579c"/>
          </radialGradient>
          <linearGradient id="shadow" x1="0" y1="1" x2="1" y2=".1">
            <stop stop-color="#4564a8"/><stop offset="1" stop-color="#1b346a"/>
          </linearGradient>
          <clipPath id="disc"><circle cx="400" cy="400" r="150"/></clipPath>
        </defs>
        <g stroke="#91b4f0" stroke-width="1">
          <circle opacity=".16" cx="400" cy="400" r="364"/>
          <circle opacity=".24" cx="400" cy="400" r="283" stroke-dasharray="3 7"/>
          <circle opacity=".26" cx="400" cy="400" r="208"/>
          <path d="M400 20v760M20 400h760" opacity=".11" stroke-dasharray="3 10"/>
        </g>
        <g transform="rotate(-25 400 400)">
          <ellipse cx="400" cy="400" rx="333" ry="76" stroke="#aacfff" opacity=".65"/>
          <circle cx="400" cy="400" r="150" fill="url(#planet)"/>
          <g clip-path="url(#disc)">
            <circle cx="477" cy="354" r="150" fill="url(#shadow)"/>
            <path d="M230 425q140 36 348-20M230 435q140 36 348-20" stroke="#c5ddff" opacity=".13"/>
          </g>
          <path d="M67 400a333 76 0 0 0 666 0" stroke="#d5edff" stroke-width="1.6"/>
          <circle cx="645" cy="451" r="8" fill="#7aebd4"/>
        </g>
        <g fill="#b2d1ff">
          <circle cx="232" cy="585" r="3"/><circle cx="171" cy="234" r="4"/>
          <circle cx="698" cy="513" r="2"/><circle cx="380" cy="182" r="2"/>
          <circle cx="490" cy="675" r="4"/><circle cx="400" cy="764" r="3"/>
          <circle cx="142" cy="402" r="2"/><circle cx="78" cy="605" r="1.5"/>
          <circle cx="530" cy="117" r="2"/><circle cx="208" cy="660" r="1.5"/>
        </g>
        <path d="M564 190l6 18 18 6-18 6-6 18-6-18-18-6 18-6Z" fill="#82e9db"/>
        <path d="M172 525l4 12 12 4-12 4-4 12-4-12-12-4 12-4Z" fill="#f4f8ff"/>
      </svg>
    </div>
    <div class="entry-inner">
      <div class="brand"><img src="/mark.svg" alt="">Lunadeck</div>
      <section class="entry-panel">
        <div class="eyebrow"><span/> PERSONAL DASHBOARD</div>
        <template v-if="!mobile">
          <h1>登录个人面板</h1>
          <form @submit.prevent="login">
            <label for="pass">登录口令</label>
            <div class="keybox"><KeyRound/>
              <input id="pass" :type="revealed?'text':'password'" v-model="password" autocomplete="current-password" maxlength="128" placeholder="请输入口令" required>
              <button class="icon" type="button" :aria-label="revealed?'隐藏口令':'显示口令'" @click="revealed=!revealed"><component :is="revealed?EyeOff:Eye"/></button>
            </div>
            <button class="primary wide" :disabled="busy||!password"><LoaderCircle class="spin" v-if="busy"/>进入面板<ArrowRight v-if="!busy"/></button>
          </form>
          <p class="help"><Smartphone/>手机首次连接，请先登录网页生成配对码。</p>
        </template>
        <template v-else-if="code">
          <h1>确认配对</h1>
          <p class="muted">确认网页上显示的数字与下方一致，再在网页上批准本次连接。</p>
          <div class="pair-code">{{code}}</div>
          <p class="help"><LoaderCircle class="spin"/>等待网页确认</p>
          <button class="text-btn" @click="reset">取消</button>
        </template>
        <template v-else-if="server">
          <h1>连接这台服务器？</h1>
          <p class="help origin">{{server}}</p>
          <form @submit.prevent="connect">
            <label for="device">设备名称</label>
            <input id="device" class="input" v-model="phone" required maxlength="40">
            <button class="primary wide" :disabled="busy">确认地址并连接<ArrowRight/></button>
          </form>
          <button class="text-btn" @click="reset">取消</button>
        </template>
        <template v-else>
          <h1>连接个人面板</h1>
          <p class="muted">登录网页版，点击「配对手机」，再用这台设备扫描二维码。</p>
          <template v-if="pasting">
            <form @submit.prevent="parse(text)">
              <input class="input" type="password" autocomplete="off" placeholder="粘贴一次性配对链接" v-model="text" maxlength="2048" required>
              <button class="primary wide">下一步<ArrowRight/></button>
            </form>
            <button @click="reset" class="text-btn">返回扫码</button>
          </template>
          <template v-else>
            <button class="primary wide" @click="scan"><ScanLine/>扫描配对码</button>
            <button class="text-btn" @click="pasting=true;error=''">粘贴配对链接</button>
          </template>
        </template>
        <p role="alert" class="error" v-if="error">{{error}}</p>
      </section>
      <footer><span><ShieldCheck/>仅限本人访问</span><span>v{{version}}</span></footer>
    </div>
  </main>
</template>
