<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChartNoAxesCombined, ChevronDown } from '@lucide/vue'
import { datetime, request } from './client'

type Day={day:string;requests:number;bytes:number}
type Traffic={choices:{name:string;source:string}[];days:Day[];timestamp?:number;message?:string}
const props=defineProps<{tick:number}>()
const site=ref(0),span=ref(7),hover=ref<number>(),field=ref<'bytes'|'requests'>('requests')
const report=ref<Traffic>({choices:[],days:[]})
const loading=ref(false),error=ref('')
const rows=computed(()=>report.value.days)
const selected=computed(()=>report.value.choices[site.value])
const sources=computed(()=>[...new Set(report.value.choices.map(c=>c.source))])
const websites=computed(()=>report.value.choices.map((c,i)=>({...c,i})).filter(c=>c.source===selected.value?.source))
const stale=computed(()=>report.value.timestamp && Date.now()-report.value.timestamp>900000)
function switchSource(source:string){
  const choices=report.value.choices
  const same=choices.findIndex(c=>c.source===source&&c.name===selected.value?.name)
  site.value=same<0?choices.findIndex(c=>c.source===source):same
}
const point=computed(()=>hover.value===undefined?undefined:rows.value[hover.value])
const total=computed(()=>rows.value.reduce((sum,item)=>({requests:sum.requests+item.requests,bytes:sum.bytes+item.bytes}),{requests:0,bytes:0}))
let sequence=0
watch([site,span,()=>props.tick],async(current,previous)=>{
  const run=++sequence
  loading.value=true
  error.value=''
  hover.value=undefined
  if(current[0]!==previous[0]||current[1]!==previous[1])report.value={choices:report.value.choices,days:[]}
  try{
    const result=await request<Traffic>(`traffic?days=${span.value}&site=${site.value}`)
    if(sequence===run)report.value=result
  }catch(e){if(sequence===run)error.value=(e as Error).message}
  finally{if(sequence===run)loading.value=false}
},{immediate:true})

function bytes(n:number){
  const i=Math.min(4,Math.floor(Math.log(Math.max(1,n))/Math.log(1024)))
  return (n/1024**i).toLocaleString('zh-CN',{maximumFractionDigits:1})+' '+['B','KB','MB','GB','TB'][i]
}
function format(n:number){
  return field.value==='bytes'?bytes(n):n.toLocaleString('zh-CN',{notation:'compact',maximumFractionDigits:1})
}
const peak=computed(()=>{
  const raw=Math.max(...rows.value.map(day=>day[field.value]),4)/4
  const step=10**Math.floor(Math.log10(raw))
  return Math.ceil(raw/step)*step*4
})
const plot=computed(()=>rows.value.map((day,i)=>({
  x: rows.value.length===1 ? 300 : (i/(rows.value.length-1))*600,
  y: 160-day[field.value]*160/peak.value,
  label:day.day.slice(5).replace('-','/')
})))
const line=computed(()=>plot.value.map(({x,y})=>x+','+y).join(' '))
const ticks=computed(()=>plot.value.filter((_,i,a)=>i===a.length-1 || (i%Math.ceil(a.length/6)===0 && (a.length-i-1)>=a.length/10)))
function inspect(event:PointerEvent){
  const rect=(event.currentTarget as HTMLElement).getBoundingClientRect()
  const ratio=Math.min(1,Math.max(0,(event.clientX-rect.left)/rect.width))
  hover.value=Math.round(ratio*(rows.value.length-1))
}
</script>

<template>
  <section class="surface graph" :class="{teal:field==='bytes'}" :aria-busy="loading">
    <header class="spread">
      <div class="line grow">
        <h2>网站访问</h2>
        <div v-if="report.choices.length" class="choose">
          <select aria-label="网站" v-model.number="site">
            <option v-for="c in websites" :key="c.i" :value="c.i">{{c.name}}</option>
          </select>
          <ChevronDown/>
        </div>
      </div>
      <div class="segmented">
        <button v-for="n in [7,30]" :key="n" :aria-pressed="n===span" @click="span=n">近 {{n}} 天</button>
      </div>
    </header>
    <div v-if="error" class="empty error">{{error}}</div>
    <div v-else-if="!rows.length" class="empty"><ChartNoAxesCombined/>{{loading?'正在读取统计':report.message || '暂无访问记录'}}</div>
    <template v-else>
      <div class="stats">
        <button :aria-pressed="field==='requests'" @click="field='requests'">
          <span><i/>请求次数</span><strong>{{total.requests.toLocaleString('zh-CN')}}</strong>
        </button>
        <button :aria-pressed="field==='bytes'" @click="field='bytes'">
          <span><i/>传输流量</span><strong>{{bytes(total.bytes)}}</strong>
        </button>
        <small>{{rows[0].day.slice(5).replace('-','/')}} – {{rows[rows.length-1].day.slice(5).replace('-','/')}}</small>
      </div>
      <div class="plot" @pointermove="inspect" @pointerdown="inspect" @pointerleave="hover=undefined">
        <div v-for="i in [0,1,2,3,4]" :key="i" class="grid" :style="{bottom:i*25+'%'}"><span>{{format(peak*i/4)}}</span></div>
        <svg viewBox="0 0 600 160" preserveAspectRatio="none" role="img" :aria-label="field==='requests'?'每日请求次数':'每日传输流量'">
          <defs><linearGradient id="tint" x1="0" y1="0" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".16"/><stop offset="1" stop-color="currentColor" stop-opacity=".01"/></linearGradient></defs>
          <polygon v-if="plot.length>1" :points="'0,160 '+line+' 600,160'" fill="url(#tint)"/>
          <polyline :points="line" fill="none" stroke="currentColor" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
        </svg>
        <template v-for="(p,i) in plot" :key="i">
          <i v-if="rows.length<=7 || hover===i" class="dot" :style="{top:p.y/1.6+'%',left:p.x/6+'%'}"/>
        </template>
        <span v-for="p in ticks" :key="p.x" class="tick" :style="{left:p.x/6+'%'}">{{p.label}}</span>
        <div v-if="point&&hover!==undefined" class="tooltip" :style="{left:'clamp(56px, '+plot[hover].x/6+'%, 100% - 56px)'}">
          {{point.day}}<br>{{point.requests.toLocaleString('zh-CN')}} 次 · {{bytes(point.bytes)}}
        </div>
      </div>
    </template>
    <footer v-if="selected" class="spread">
      <div class="line">
        <div v-if="sources.length>1" class="segmented" role="group" aria-label="统计来源">
          <button v-for="s in sources" :key="s" :aria-pressed="selected.source===s" @click="switchSource(s)">{{s}}</button>
        </div>
        <small v-else>{{selected.source}}统计</small>
        <small title="每日访问量按协调世界时汇总">UTC</small>
      </div>
      <small v-if="report.timestamp" :class="{delayed:stale}">{{datetime(report.timestamp)}} {{stale?'待同步':'更新'}}</small>
    </footer>
  </section>
</template>
