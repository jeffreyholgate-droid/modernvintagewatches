import { recheckFrancisGaye, recheckSeiko, seikoPage } from './dealer-checks.js';
import { recheckHinds } from './hinds.js';
import { recheckWatcho } from './specialist-uk.js';
import { recheckRubicon } from './rubicon.js';
import { retailerReader } from './retail-read.js';
import { cleanOffer } from './policy.js';
import type { RetailOffer } from './types.js';

// Imports normally carry a link for human review only. Only reviewed preview
// selections matching one of these storefront product patterns can be fetched.
const partners = [
  {id:'francis-gaye',name:'Francis & Gaye',path:/^https:\/\/www\.francisandgaye\.co\.uk\/products\/maurice-lacroix-[a-z0-9-]+-watch-[a-z0-9-]+$/,verify:recheckFrancisGaye},
  {id:'wos',name:'Watches of Switzerland',path:/^https:\/\/www\.watches-of-switzerland\.co\.uk\/Seiko-Astron-/,verify:recheckSeiko},
  {id:'hinds',name:'F.Hinds',path:/^https:\/\/www\.fhinds\.co\.uk\/[a-zA-Z0-9-]+-W\d{3,8}$/,verify:recheckHinds},
  {id:'chapelle',name:'Chapelle',path:/^https:\/\/www\.chapelle\.co\.uk\/[a-zA-Z0-9-]+-W\d{3,8}$/,verify:recheckHinds},
  {id:'watcho',name:'WATCHO',path:/^https:\/\/www\.watcho\.co\.uk\/[Ww]atches\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+(?:\/?\.html|\/?)$/,verify:recheckWatcho},
  {id:'rubicon',name:'Rubicon Watches',path:/^https:\/\/www\.rubiconwatches\.com\/products\/[a-z0-9-]+-watch-[a-z0-9-]+$/,verify:recheckRubicon},
];

export function checkPartner(row:RetailOffer) {
  if(!row.reference || row.rrpConflict || !cleanOffer(row)) return;
  return partners.find(p=>p.name===row.retailer && p.path.test(row.url) &&
    (p.id!=='wos'||!!seikoPage(row)));
}

// Each domain uses its own rate-limited reader. An access denial stops
// that site's requests. An attempted but unverified item must be hidden.
export async function checkProducts(rows:RetailOffer[],reader=retailerReader, pending=new Set<string>()) {
  const offers:RetailOffer[]=[], attempted=new Set<string>();
  await Promise.all(partners.map(async partner=>{
    const batch=rows.filter(o=>checkPartner(o)===partner)
      .sort((a,b)=>Number(pending.has(b.url))-Number(pending.has(a.url))||
        a.checkedAt.localeCompare(b.checkedAt)).slice(0,25);
    if(!batch.length) return;
    const read=reader(partner.id);
    const manufacturer=partner.id==='wos'?reader('seiko-uk'):undefined;
    // Only the Shopify request carries the UK delivery market. Keep the saved
    // canonical URL for offer identity, the approval signature and pending checks.
    const market=partner.id==='francis-gaye'||partner.id==='rubicon'?'?country=GB':'';
    for(const row of batch){
      try {
        const html=await read(row.url+market);
        attempted.add(row.url);
        const list=manufacturer&&await manufacturer(seikoPage(row)!);
        const fresh=partner.verify(row,html,list);
        if(fresh) offers.push(fresh);
      } catch(error) {
        // The reader may run out of budget before the next request is sent.
        // Queue that link for the next pass instead of reporting a failed check.
        if(error instanceof Error && error.message==='RETAIL_LIMIT') break;
        attempted.add(row.url);
        if(error instanceof Error && ['RETAIL_DENIED','RETAIL_ROBOTS'].includes(error.message)) break;
      }
    }
  }));
  return {offers,attempted};
}
