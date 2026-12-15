import {directory} from './directory.js';

export type RetailRead = (url: string) => Promise<string>;
type Rules = { allow: boolean; pattern: RegExp; specificity: number }[];
const userAgent = 'MVW/1.0 (UK watch price comparison)';
const fail = (message:string): never => { throw Error(message); };

// Limit every response, including chunked and compressed responses, after decoding.
export async function boundedText(response: Response, max: number) {
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > max) return fail('RETAIL_RESPONSE');
  const stream = response.body.getReader();
  let size = 0, result = '';
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const chunk = await stream.read();
      if (chunk.done) return result + decoder.decode();
      size += chunk.value.length;
      if (size > max) return fail('RETAIL_SIZE');
      result += decoder.decode(chunk.value,{stream:true});
    }
  } finally { await stream.cancel().catch(()=>{}); }
}

export function readRules(body:string) {
  const groups: Array<{agents:string[]; rules:Rules; delay:number}> = [];
  let group: typeof groups[number] | undefined;
  let started = false;
  for (const line of body.split(/\r?\n/)) {
    const parts = /^([\w-]+)\s*:\s*(.*)$/.exec(line.split('#')[0].trim());
    if (!parts) continue;
    const field = parts[1].toLowerCase(), value = parts[2].trim();
    if (field === 'user-agent') {
      if (!group || started) {
        group={agents:[],rules:[],delay:0};
        groups.push(group); started=false;
      }
      group.agents.push(value.toLowerCase());
    } else if (group) {
      started = true;
      if (field==='crawl-delay') {
        if (!/^\d+(?:\.\d+)?$/.test(value)) fail('RETAIL_ROBOTS');
        group.delay = Math.max(group.delay,Number(value)*1000);
      }
      if (!value || !['allow','disallow'].includes(field)) continue;
      if (value.length>1024 || value.split('*').length>12) fail('RETAIL_ROBOTS');
      const end = value.endsWith('$');
      const pattern = (end?value.slice(0,-1):value).split('*')
        .map(part=>part.replace(/[.+?^$(){}|[\]\\]/g,'\\$&')).join('.*');
      group.rules.push({allow:field==='allow',pattern:new RegExp('^'+pattern+(end?'$':'')),specificity:value.replace(/[*$]/g,'').length});
    }
  }
  if (!groups.length) fail('RETAIL_ROBOTS');
  const specific = groups.filter(g=>g.agents.some(a=>a==='mvw'||a==='mvw/1.0'));
  const active = specific.length ? specific : groups.filter(g=>g.agents.includes('*'));
  const rules=active.flatMap(g=>g.rules).sort((a,b)=>b.specificity-a.specificity||Number(b.allow)-Number(a.allow));
  return {delay:Math.max(350,...active.map(g=>g.delay)), allowed:(path:string)=>rules.find(r=>r.pattern.test(path))?.allow ?? true};
}

// Beaverbrooks returns a larger-than-default set of response headers.
// Make one direct HTTPS request with a bounded header size for this host only.
// No automatic redirects, cookies, compressed responses or reusable agent.
async function readBeaverbrooks(url:string,init:RequestInit) {
  if(new URL(url).origin!=='https://www.beaverbrooks.co.uk') return fail('RETAIL_PATH');
  const {get}=await import('node:https');
  const {Readable}=await import('node:stream');
  return new Promise<Response>((resolve,reject)=>{
    const req=get(url,{headers:{...Object.fromEntries(new Headers(init.headers).entries()),'accept-encoding':'identity'},maxHeaderSize:65536,
      agent:false,signal:init.signal??undefined},res=>{
        const status=res.statusCode||500;
        if(status!==200||res.headers['content-encoding']&&res.headers['content-encoding']!=='identity'){
          res.destroy();
          resolve(new Response(null,{status:status===200?502:status})); return;
        }
        const headers=new Headers();
        for(const h of ['content-type','content-length']) if(res.headers[h])headers.set(h,String(res.headers[h]));
        resolve(new Response(Readable.toWeb(res) as ReadableStream<Uint8Array>,{status,headers}));
      });
    req.on('error',reject);
  });
}

// Only requests built by the server's individual adapters are permitted. Never
// follow a product link to a second host or supply cookies or admin credentials.
export function retailerReader(id:string, request=fetch):RetailRead {
  const retailer = id==='seiko-uk' ? {url:'https://www.seikoboutique.co.uk/'}
    : id==='rubicon' ? {url:'https://www.rubiconwatches.com/'} : directory.find(x=>x.id===id);
  if (!retailer) return fail('RETAIL_UNKNOWN');
  const origin = new URL(retailer.url).origin;
  const deadline = Date.now()+36000;
  let calls=0, next=0;
  let policy:Promise<ReturnType<typeof readRules>>|undefined;
  async function load(url:string,robots=false) {
    const remaining = deadline-Date.now();
    if (remaining<=0) return fail('RETAIL_LIMIT');
    const fetchPage=id==='beaverbrooks'&&request===globalThis.fetch?readBeaverbrooks:request;
    const response=await fetchPage(url,{redirect:'error',signal:AbortSignal.timeout(Math.min(8500,remaining)),
      headers:{'user-agent':userAgent,'accept-language':'en-GB,en;q=0.9',accept:robots?'text/plain':'text/html,application/json,application/xhtml+xml'}});
    if (robots && response.status===404) return 'User-agent: *\nAllow: /';
    if (response.status===403||response.status===429) return fail('RETAIL_DENIED');
    const type=response.headers.get('content-type')?.toLowerCase()||'';
    const asset = id==='cw-sellors' && /^\/cdn\/shop\/t\/\d+\/assets\/scripts-main\.min\.js\?v=\d+$/.test(url.slice(origin.length))
      && /^(?:text|application)\/javascript\b/.test(type);
    if(robots && id==='beaverbrooks'&&!type){
      const body=await boundedText(response,510000);
      if(!/^\s*user-agent\s*:/im.test(body)||/[<>\u0000]/.test(body)) return fail('RETAIL_ROBOTS');
      return body;
    }
    if (robots ? !type.startsWith('text/plain') : !asset && !/^(text\/html|application\/(json|xhtml\+xml))/.test(type)) return fail('RETAIL_RESPONSE');
    return boundedText(response,robots?510000:id==='watcho'?5500000:4000000);
  }
  return async raw=>{
    const url=new URL(raw,origin);
    if(url.origin!==origin || url.username || url.password || url.hash || url.href.length>2048 ||
        /%(?:2f|5c)|\/(?:admin|login|account|checkout|basket|cart|orders|wp-admin|add-to-cart)(?:[/?]|$)|[?&](?:add-to-cart|action|redirect)=/i.test(url.href))
      return fail('RETAIL_PATH');
    if(++calls>25) return fail('RETAIL_LIMIT');
    policy ??= load(origin+'/robots.txt',true).then(readRules);
    const rules = await policy;
    if(!rules.allowed(url.pathname+url.search)) return fail('RETAIL_ROBOTS');
    const start = Math.max(Date.now(),next);
    next = start+rules.delay;
    if (start>=deadline) return fail('RETAIL_LIMIT');
    if (start>Date.now()) await new Promise(resolve=>setTimeout(resolve,start-Date.now()));
    return load(url.href);
  };
}
