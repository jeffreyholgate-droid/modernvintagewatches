// Only bundle this file for the dedicated MVW Supabase preview function.
// No browser, Vercel password, payment key, AI call or arbitrary action endpoint.
import {createHash} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {retailHandler} from '../api/_lib/retail.js';
import {directory} from '../server/retailers/directory.js';
declare const Deno:{env:{get:(key:string)=>string|undefined};serve:(handler:(req:Request)=>Promise<Response>)=>void};
if(!globalThis.Buffer)Object.assign(globalThis,{Buffer});

const origin='https://aognusoolndwhmcprter.supabase.co';
const ids=new Set(['manual',...directory.map(s=>s.id)]);
const reply=(status:number,value:string)=>new Response(JSON.stringify({result:value}),{
  status,headers:{'content-type':'application/json','cache-control':'no-store'}});
const secret=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const allowed=Deno.env.get('SUPABASE_URL')?.replace(/\/$/,'')===origin;
async function postgrest(query:string,data:object) {
  const response=await fetch(origin+'/rest/v1/mvw_retail_ticks?'+query,{
    method:'PATCH',redirect:'error',signal:AbortSignal.timeout(7000),
    headers:{'content-type':'application/json',authorization:'Bearer '+secret,apikey:secret!,prefer:'return=representation'},
    body:JSON.stringify(data)
  });
  if(!response.ok)throw Error('TICKET_DATABASE');
  return response.json();
}

Deno.serve(async req=>{
  if(!allowed||!secret)return reply(503,'preview_only');
  const token=req.headers.get('x-mvw-ticket');
  if(req.method!=='POST'||!token||!/^([a-f0-9]{64})$/.test(token))return reply(403,'denied');
  const hash=createHash('sha256').update(token).digest('hex');
  let claimed=false;
  try {
    // A ticket can be claimed once, expires in 120 seconds and binds the
    // retailer. Request bodies, URLs and client-supplied IDs are ignored.
    const key='ticket_hash=eq.'+hash;
    const tickets=await postgrest(key+'&state=eq.issued&expires_at=gt.'+encodeURIComponent(new Date().toISOString())+'&select=source_id',
      {state:'running'});
    if(tickets?.length!==1||!ids.has(tickets[0].source_id))return reply(403,'denied');
    claimed=true;
    const source=tickets[0].source_id;
    let result:any;
    const res={statusCode:0,setHeader(){},end(text:string){result=JSON.parse(text)}};
    await retailHandler({method:'POST',body:{source,action:'scan',automatic:true}},res);
    const saved=result?.sources?.find((s:any)=>s.id===source);
    const verified=res.statusCode===200&&result?.newPreview&&saved?.checkedAt&&
      Date.now()-Date.parse(saved.checkedAt)<12*3600_000;
    const state=verified?(result.summary?'checked':'fresh'):'error';
    await postgrest(key+'&state=eq.running&select=state',{state,finished_at:new Date().toISOString()});
    return reply(verified?200:503,state);
  }catch{
    if(claimed)try{await postgrest('ticket_hash=eq.'+hash+'&state=eq.running&select=state',
      {state:'error',finished_at:new Date().toISOString()});}catch{}
    return reply(503,'unavailable');
  }
});
