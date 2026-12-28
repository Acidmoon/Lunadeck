import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { z } from 'zod'
import { directory } from '../storage'
import { label, fail, route } from '../core'

const row=z.object({day:z.iso.date(), requests:z.number().nonnegative(),bytes:z.number().nonnegative()})
const sites=z.array(z.object({name:label(80),days:z.array(row).max(100)})).max(100)
const configured=z.array(z.object({name:label(80),zone:z.string().regex(/^[a-f0-9]{32}$/i),host:z.hostname()})).max(50)
const query=`query Trend($zone:String!, $filter:ZoneHttpRequestsAdaptiveGroupsFilter_InputObject!) {
  viewer { zones(filter:{zoneTag:$zone}) {
    httpRequestsAdaptiveGroups(limit:31,filter:$filter,orderBy:[date_ASC]){
      dimensions{date} count sum{edgeResponseBytes}
    }
  }}
}`
async function remote(zone:string,host:string,days:number) {
  const date=(offset:number)=>new Date(Date.now()-offset*86400000).toISOString().slice(0,10)
  const filter={date_geq:date(days-1),date_leq:date(0),clientRequestHTTPHost:host,requestSource:'eyeball'}
  const response=await fetch('https://api.cloudflare.com/client/v4/graphql',{
    method:'POST',signal:AbortSignal.timeout(8000),redirect:'error',
    headers:{Authorization:'Bearer '+process.env.CF_ANALYTICS_TOKEN,'Content-Type':'application/json'},
    body:JSON.stringify({query,variables:{zone,filter}})
  })
  if(!response.ok)throw Error('Analytics unavailable')
  const result=await response.json()
  if(result.errors?.length)throw Error('GraphQL query denied')
  const rows=result.data.viewer.zones[0].httpRequestsAdaptiveGroups as Array<{dimensions:{date:string},count:number,sum:{edgeResponseBytes:number}}>
  return z.array(row).parse(rows.map(r=>({day:r.dimensions.date,requests:r.count,bytes:r.sum.edgeResponseBytes})))
}

export const inject=['routes']
export function apply(ctx:Context){
  const edge=configured.parse(JSON.parse(process.env.CF_SITES||'[]'))
  const cache=new Map<string,{expires:number,promise:ReturnType<typeof remote>}>()
  route(ctx,'GET','traffic','user',async ({url})=>{
    const span=url.searchParams.get('days')==='30'?30:7
    let source:z.infer<typeof sites>=[]
    let timestamp=0
    try {
      const snapshot=JSON.parse(await readFile(join(directory,'traffic.json'),'utf8'))
      source=sites.parse(snapshot.sites)
      timestamp=z.number().parse(snapshot.at)
    } catch {}
    const choices=[...source.map(s=>({name:s.name,source:'源站'})),...edge.map(s=>({name:s.name,source:'Cloudflare'}))]
    const index=Number(url.searchParams.get('site')||0)
    if(!choices.length)return {choices,days:[],message:'尚未连接网站统计'}
    if(!Number.isInteger(index)||index<0||index>=choices.length)return fail(400,'请选择站点')
    if(index<source.length)return {choices,days:source[index].days.slice(-span),timestamp}
    const config=edge[index-source.length]
    if(!process.env.CF_ANALYTICS_TOKEN)return {choices,days:[],message:'此站点尚未配置 Cloudflare 统计只读凭据'}
    const key=index+':'+span
    try{
      let entry=cache.get(key)
      if(!entry||entry.expires<Date.now()){
        entry={expires:Date.now()+300000,promise:remote(config.zone,config.host,span)}
        cache.set(key,entry)
      }
      return {choices,days:await entry.promise,timestamp:entry.expires-300000}
    }catch{return {choices,days:[],message:'无法获取边缘统计，请核对读取权限或缩短日期范围'}}
  })
}
