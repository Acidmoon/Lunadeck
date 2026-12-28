import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { z } from 'zod'
import { directory } from '../storage'
import { label, fail, route } from '../core'

const row=z.object({day:z.iso.date(),requests:z.number().nonnegative(),bytes:z.number().nonnegative()})
const snapshot=z.object({
  at:z.number().int().positive().max(8640000000000000),
  sites:z.array(z.object({name:label(80),days:z.array(row).max(100)})).max(100)
})
const configured=z.array(z.object({name:label(80),zone:z.string().regex(/^[a-f0-9]{32}$/i),host:z.hostname()})).max(50)
const query=`query Trend($zone:String!, $filter:ZoneHttpRequestsAdaptiveGroupsFilter_InputObject!) {
  viewer { zones(filter:{zoneTag:$zone}) {
    httpRequestsAdaptiveGroups(limit:31,filter:$filter,orderBy:[date_ASC]){
      dimensions{date} count sum{edgeResponseBytes}
    }
  }}
}`
const date=(at:number,offset=0)=>new Date(at-offset*86400000).toISOString().slice(0,10)
type Day=z.infer<typeof row>

function calendar(rows:Day[],at:number,span:number,since:string){
  const byDay=new Map(rows.map(r=>[r.day,r]))
  const days:Day[]=[]
  for(let i=span-1;i>=0;i--){
    const day=date(at,i)
    if(day>=since)days.push(byDay.get(day)??{day,requests:0,bytes:0})
  }
  return days
}

async function readSnapshot(file:string,edge=false){
  try {
    const raw=JSON.parse(await readFile(join(directory,file),'utf8'))
    const {at,sites}=snapshot.parse(raw)
    const since=edge?z.iso.date().parse(raw.since):undefined
    if(at>Date.now()+60000||since&&since>date(at))return
    return {at,sites,since}
  } catch { return }
}

async function remote(zone:string,host:string,span:number,at:number) {
  const filter={date_geq:date(at,span-1),date_leq:date(at),clientRequestHTTPHost:host,requestSource:'eyeball'}
  const response=await fetch('https://api.cloudflare.com/client/v4/graphql',{
    method:'POST',signal:AbortSignal.timeout(8000),redirect:'error',
    headers:{Authorization:'Bearer '+process.env.CF_ANALYTICS_TOKEN,'Content-Type':'application/json'},
    body:JSON.stringify({query,variables:{zone,filter}})
  })
  if(!response.ok)throw Error('Analytics unavailable')
  const result=await response.json()
  if(result.errors?.length)throw Error('GraphQL query denied')
  const rows=result.data.viewer.zones[0].httpRequestsAdaptiveGroups as Array<{dimensions:{date:string},count:number,sum:{edgeResponseBytes:number}}>
  const days=z.array(row).parse(rows.map(r=>({day:r.dimensions.date,requests:r.count,bytes:r.sum.edgeResponseBytes})))
  return calendar(days,at,span,filter.date_geq)
}

export const inject=['routes']
export function apply(ctx:Context){
  const edge=configured.parse(JSON.parse(process.env.CF_SITES||'[]'))
  const cache=new Map<string,{at:number,promise:ReturnType<typeof remote>}>()
  route(ctx,'GET','traffic','user',async ({url})=>{
    const span=url.searchParams.get('days')==='30'?30:7
    const [origin,stored]=await Promise.all([
      readSnapshot('traffic.json'),edge.length?undefined:readSnapshot('cloudflare.json',true)
    ])
    const cloud=stored?.sites??edge
    const choices=[
      ...cloud.map(s=>({name:s.name,source:'Cloudflare'})),
      ...(origin?.sites??[]).map(s=>({name:s.name,source:'源站'}))
    ]
    const index=Number(url.searchParams.get('site')||0)
    if(!choices.length)return {choices,days:[],message:'尚未连接网站统计'}
    if(!Number.isInteger(index)||index<0||index>=choices.length)return fail(400,'请选择站点')
    if(index>=cloud.length&&origin){
      const from=date(origin.at,span-1),to=date(origin.at)
      const days=origin.sites[index-cloud.length].days.filter(r=>r.day>=from&&r.day<=to)
      return {choices,days,timestamp:origin.at}
    }
    if(stored?.since){
      const days=calendar(stored.sites[index].days,stored.at,span,stored.since)
      return {choices,days,timestamp:stored.at}
    }
    if(!process.env.CF_ANALYTICS_TOKEN)return {choices,days:[],message:'此站点尚未配置 Cloudflare 统计只读凭据'}
    const key=index+':'+span
    try{
      let entry=cache.get(key)
      const at=Date.now()
      if(!entry||at-entry.at>=300000||date(entry.at)!==date(at)){
        const {zone,host}=edge[index]
        entry={at,promise:remote(zone,host,span,at)}
        cache.set(key,entry)
      }
      return {choices,days:await entry.promise,timestamp:entry.at}
    }catch{
      cache.delete(key)
      return {choices,days:[],message:'无法获取边缘统计，请核对读取权限或缩短日期范围'}
    }
  })
}
