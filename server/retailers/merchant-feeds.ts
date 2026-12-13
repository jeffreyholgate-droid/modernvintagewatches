import { directory } from './directory.js';
import { readApprovedFeed } from './approved-feed.js';
import { readAwinFeed } from './awin.js';
import { boundedText } from './retail-read.js';
import type { RetailScan } from './types.js';

const programmes: Record<string,string> = {
  beaverbrooks:'5856', chisholm:'16071', goldsmiths:'2174', mappin:'11017', 'jewel-hut':'4277'
};
const failure = (issue:string):RetailScan=>({checked:0,offers:[],complete:false,issue});
type Connection = {format:'awin'|'mvw'; url:string; merchantId?:string};
type Feed = {run:()=>Promise<RetailScan>} | {problem:string};

export function sourceAccess(id:string) {
  const code = programmes[id];
  const programme = code ? 'https://ui.awin.com/merchant-profile/'+code
    : id==='rox' ? 'https://www.webgains.com/front/publisher/program/view/programID/303070' : undefined;
  const setup = ['gatward','first-class'].includes(id)
    ? 'The catalogue refused automated access. Connect an authorised feed.'
    : ['ernest-jones','h-samuel','th-baker','jewel-hut'].includes(id)
      ? 'Automated collection is restricted. Connect an authorised product feed.'
      : ['watchnation','bucherer','hugh-rice','berrys','francis-gaye'].includes(id)
        ? 'Confirm permission to buy for resale and obtain an authorised feed.'
        : 'Commercial data access required. Connect an authorised watch feed.';
  return {setup,programme};
}

// Feed URLs and keys only come from server configuration. Product links and
// browser input are never used to select the destination of a feed request.
function connection(value:unknown,source:typeof directory[number]):Connection|undefined {
  if (!value || typeof value!=='object') return;
  const config=value as Record<string,unknown>;
  if (config.commercialUseApproved!==true || typeof config.url!=='string' ||
      config.url.length>8192 || /\s/.test(config.url)) return;
  let url:URL;
  try{url=new URL(config.url);}catch{return;}
  if(url.protocol!=='https:' || url.port || url.username || url.password || url.hash) return;
  if(config.format==='awin'){
    if(url.hostname!=='productdata.awin.com' || !/^\/datafeed\/download\/apikey\/[A-Za-z0-9_-]+\//.test(url.pathname)
      || typeof config.merchantId!=='string' || !/^[1-9]\d{0,11}$/.test(config.merchantId)
      || (programmes[source.id] && programmes[source.id]!==config.merchantId)) return;
    return {format:'awin',url:url.href,merchantId:config.merchantId};
  }
  const host=new URL(source.url).hostname.replace(/^www\./,'');
  if(config.format==='mvw' && [host,'www.'+host,'feeds.'+host].includes(url.hostname) && url.pathname!=='/')
    return {format:'mvw',url:url.href};
}

async function download(config:Connection,source:typeof directory[number],request:typeof fetch):Promise<RetailScan>{
  try{
    const awin=config.format==='awin';
    const response=await request(config.url,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(18000),
      headers:{'user-agent':'MVW/1.0 (approved UK watch feed)',accept:awin?'text/csv, application/octet-stream':'application/json'}});
    const raw=await boundedText(response,awin?4_000_000:500_000);
    if(awin) return readAwinFeed(raw,source.id,config.merchantId!);
    const feed=JSON.parse(raw);
    if(!Array.isArray(feed?.offers) || !feed.offers.every((r:unknown)=>r && typeof r==='object' && 'retailer' in r && r.retailer===source.name))
      return failure('The authorised feed does not match this retailer.');
    return readApprovedFeed(raw);
  }catch{
    return failure('The retailer feed could not be read. Check its format and access.');
  }
}

export function merchantFeeds(raw=process.env.MVW_RETAIL_CONNECTIONS,request=fetch) {
  const entries=new Map<string,Feed>();
  if(!raw) return entries;
  let config: Record<string,unknown>;
  try{
    config=JSON.parse(raw);
    if(!config || Array.isArray(config) || typeof config!=='object') throw Error();
  }catch{
    for(const s of directory)entries.set(s.id,{problem:'The retailer connection settings could not be read.'});
    return entries;
  }
  for(const s of directory){
    if(!Object.hasOwn(config,s.id))continue;
    const value=connection(config[s.id],s);
    entries.set(s.id,value?{run:()=>download(value,s,request)}
      :{problem:'Check the authorised feed address, merchant ID and commercial permission.'});
  }
  return entries;
}
