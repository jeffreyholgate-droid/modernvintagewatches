import { recheckHinds } from './hinds.js';
import { recheckWatcho } from './specialist-uk.js';
import { recheckRubicon } from './rubicon.js';
import { retailerReader } from './retail-read.js';
import { cleanOffer } from './policy.js';
import type { RetailOffer } from './types.js';

// Imports normally carry a link for human review only. Only reviewed preview
// selections matching one of these storefront product patterns can be fetched.
const partners = [
  {id:'hinds',name:'F.Hinds',path:/^https:\/\/www\.fhinds\.co\.uk\/[a-zA-Z0-9-]+-W\d{3,8}$/,verify:recheckHinds},
  {id:'chapelle',name:'Chapelle',path:/^https:\/\/www\.chapelle\.co\.uk\/[a-zA-Z0-9-]+-W\d{3,8}$/,verify:recheckHinds},
  {id:'watcho',name:'WATCHO',path:/^https:\/\/www\.watcho\.co\.uk\/[Ww]atches\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+(?:\/?\.html|\/?)$/,verify:recheckWatcho},
  {id:'rubicon',name:'Rubicon Watches',path:/^https:\/\/www\.rubiconwatches\.com\/products\/[a-z0-9-]+-watch-[a-z0-9-]+$/,verify:recheckRubicon},
];

export function checkPartner(row:RetailOffer) {
  if(!row.reference || row.rrpConflict || !cleanOffer(row)) return;
  return partners.find(p=>p.name===row.retailer && p.path.test(row.url));
}

// Each domain uses its own rate-limited reader. An access denial stops
// that site's requests. An attempted but unverified item must be hidden.
export async function checkProducts(rows:RetailOffer[],reader=retailerReader) {
  const offers:RetailOffer[]=[], attempted=new Set<string>();
  await Promise.all(partners.map(async partner=>{
    const batch=rows.filter(o=>checkPartner(o)===partner)
      .sort((a,b)=>a.checkedAt.localeCompare(b.checkedAt)).slice(0,25);
    if(!batch.length) return;
    const read=reader(partner.id);
    for(const row of batch){
      attempted.add(row.url);
      try {
        const fresh=partner.verify(row,await read(row.url));
        if(fresh) offers.push(fresh);
      } catch(error) {
        if(error instanceof Error && ['RETAIL_DENIED','RETAIL_LIMIT','RETAIL_ROBOTS'].includes(error.message)) break;
      }
    }
  }));
  return {offers,attempted};
}
