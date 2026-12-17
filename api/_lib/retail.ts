import { createHash, randomUUID } from 'node:crypto';
import { Category } from '../../types.js';
import { getSettings, getSupabase } from './db.js';
import { creamShopPreview } from './preview-scope.js';
import { newWatchRelease, setNewPreview } from './new-watches.js';
import { json, readJson } from './respond.js';
import { pricingForItem } from './pricing.js';
import { additionalRetailers, additionalScan, reviewCandidates } from '../../server/retailers/discovery.js';
import { directory } from '../../server/retailers/directory.js';
import { checkDue, cleanOffer, priorityDiscount, priorityOrder, productLink, qualifyingDiscount, readRetailCSV } from '../../server/retailers/policy.js';
import { merchantFeeds, sourceAccess } from '../../server/retailers/merchant-feeds.js';
import { retailerReader } from '../../server/retailers/retail-read.js';
import { checkPartner, checkProducts } from '../../server/retailers/recheck.js';
import { specialistUK } from '../../server/retailers/specialist-uk.js';
import { shopifyUK } from '../../server/retailers/shopify-uk.js';
import { scanJura } from '../../server/retailers/jura.js';
import { scanHinds } from '../../server/retailers/hinds.js';
import { scanWatchSource } from '../../server/retailers/watch-source.js';
import { scanBeaverbrooks } from '../../server/retailers/beaverbrooks.js';
import { scanApprovedFeed } from '../../server/retailers/approved-feed.js';
import type { RetailScan, RetailQueue, RetailOffer } from '../../server/retailers/types.js';

const prefix = 'retail-watch:v1:';
const linkId = (url: string) => createHash('sha256').update(url).digest('hex');
const expiry = 24 * 3600_000;
type Snapshot = RetailScan & { revision: string; checkedAt: string; accepted: number; unconfirmed?: string[];
  pendingChecks?: string[];
  productCheck?: { checkedAt:string; checked:number; accepted:number; complete:boolean; issue?:string } };
type Book = Map<string, Snapshot>;
const local: Book = new Map();
type Scanner = () => Promise<RetailScan>;
function connected() {
  const entries = new Map<string, Scanner>([['watch-source', scanWatchSource], ['jura', scanJura], ['hinds', scanHinds]]);
  for (const [id,scan] of Object.entries({...specialistUK,...shopifyUK})) {
    entries.set(id, async () => {
      try { return await scan(retailerReader(id)); }
      catch (e) {
        const reason=e instanceof Error ? e.message : '';
        const issue=reason==='RETAIL_DENIED'||reason==='RETAIL_ROBOTS'
          ? 'Site access restricted. An authorised feed is needed.'
          : 'Could not confirm the UK catalogue. No new prices verified.';
        return {offers:[],checked:0,complete:false,issue};
      }
    });
  }
  // The protected preview opts into the additional trial catalogues.
  if(creamShopPreview()) for(const id of additionalRetailers) entries.set(id,()=>additionalScan(id));
  if (process.env.BEAVERBROOKS_FEED_JSON) entries.set('beaverbrooks', scanBeaverbrooks);
  if (process.env.MVW_RETAIL_FEED_JSON) entries.set('approved', scanApprovedFeed);
  const feeds=merchantFeeds();
  for(const [id,feed] of feeds) if('run' in feed) entries.set(id,feed.run);
  return {entries,feeds};
}

// This is private acquisition research. Keep it out of eBay inventory, the
// photo pipeline, customer checkout and the single default pricing record.
async function readBook(): Promise<Book> {
  const db = getSupabase();
  if (!db) return new Map(local);
  const {data,error} = await db.from('settings').select('id,data').like('id', prefix+'%');
  if (error || !data) throw Error('RETAIL_UNAVAILABLE');
  const rows: Book = new Map();
  for (const {id,data: saved} of data) {
    if (!id.startsWith(prefix) || !saved?.revision || !Array.isArray(saved.offers)) throw Error('RETAIL_UNAVAILABLE');
    rows.set(id.slice(prefix.length),saved);
  }
  return rows;
}
async function save(id: string, next: Snapshot, previous?: Snapshot) {
  const db = getSupabase();
  if (!db) {
    if (local.get(id)?.revision !== previous?.revision) throw Error('RETAIL_CONFLICT');
    local.set(id,next); return;
  }
  const key = prefix + id;
  const result = previous
    ? await db.from('settings').update({data:next,updated_at:new Date().toISOString()})
      .eq('id',key).eq('data->>revision',previous.revision).select('id')
    : await db.from('settings').insert({id:key,data:next}).select('id');
  if (result.error?.code === '23505' || (!result.error && result.data?.length !== 1)) throw Error('RETAIL_CONFLICT');
  if (result.error) throw Error('RETAIL_UNAVAILABLE');
}

function queue(book: Book, settings: Awaited<ReturnType<typeof getSettings>>): RetailQueue {
  const {entries:scanners,feeds} = connected();
  const sources: RetailQueue['sources'] = directory.map(source => {
    const feed=feeds.get(source.id);
    const access=sourceAccess(source.id);
    if(scanners.has(source.id)){
      const authorized=(source.id==='beaverbrooks'&&!!process.env.BEAVERBROOKS_FEED_JSON)||(feed&&'run' in feed);
      return {...source,mode:authorized?'feed':'scan',programme:access.programme,
        ...(feed&&'problem' in feed?{setup:feed.problem}:{})};
    }
    return {...source,mode:'import',...access,setup:feed && 'problem' in feed?feed.problem:access.setup};
  });
  if (scanners.has('approved') || book.has('approved'))
    sources.push({id:'approved', name:'Approved merchant feeds',mode:scanners.has('approved')?'feed':'import'});
  for (const source of sources) {
    const latest = book.get(source.id);
    if (latest) Object.assign(source, { checkedAt: latest.checkedAt, checked: latest.checked, accepted: latest.accepted,
      issue: latest.issue, complete: latest.complete,
      ...(latest.candidates?.length && Date.now()-Date.parse(latest.checkedAt)<expiry
          && {candidates:reviewCandidates(source.id,latest.candidates)}) });
  }
  const byLink = new Map<string, RetailQueue['offers'][number]>();
  for (const [channel, snapshot] of book) {
    const missing=new Set(snapshot.unconfirmed);
    for (const item of snapshot.offers) {
      const offer = cleanOffer(item);
      if (!offer || !qualifyingDiscount(offer.pricePence,offer.rrpPence)) continue;
      const id = linkId(offer.url);
      const prior = byLink.get(id);
      // A matching catalogue observation cannot replace the reviewed seller
      // copy or reset its approval timestamp. Changed evidence still wins.
      const same=prior && prior.reference && offer.reference &&
        prior.retailer===offer.retailer && prior.reference===offer.reference &&
        prior.pricePence===offer.pricePence && prior.rrpPence===offer.rrpPence &&
        !prior.rrpConflict && !offer.rrpConflict;
      if (same && prior.channel==='manual' && !prior.stale) continue;
      const keepManual=same && channel==='manual' && !missing.has(id) &&
        Date.now()-Date.parse(offer.checkedAt)<expiry;
      if (prior && !keepManual && prior.checkedAt >= offer.checkedAt) continue;
      const stale = (channel==='manual' ? missing.has(id) : !scanners.has(channel)) ||
        (!snapshot.complete && (snapshot.unconfirmed ? missing.has(id) : offer.checkedAt < snapshot.checkedAt)) ||
        Date.now()-Date.parse(offer.checkedAt)>=expiry;
      let retailPricePence: number | null = null;
      let estimatedContributionPence:number|null=null;
      try {
        const pricing=pricingForItem({ category:Category.WATCH, priceGbp:offer.pricePence/100,shippingGbp:0 },settings);
        retailPricePence=pricing.retailPricePence;
        if(!stale) estimatedContributionPence=pricing.estimatedContributionPence;
      } catch { /* Leave a lead visible even if the price needs attention. */ }
      byLink.set(id,{...offer, channel, id, retailPricePence, estimatedContributionPence, stale,
        priority: !stale && priorityDiscount(offer.pricePence,offer.rrpPence),
        passesMargin: !stale && !offer.rrpConflict && retailPricePence !== null && qualifyingDiscount(retailPricePence,offer.rrpPence)});
    }
  }
  const offers=[...byLink.values()].sort(priorityOrder);
  for(const source of sources) if(source.candidates)
    source.candidates=source.candidates.filter(c=>!byLink.has(linkId(c.url))||byLink.get(linkId(c.url))?.stale);
  if(creamShopPreview() && offers.some(o=>o.channel==='manual' && checkPartner(o))) {
    sources.push({id:'manual',name:'Selected product pages',mode:'scan',...book.get('manual')?.productCheck});
  }
  for(const source of sources) source.priority=offers.filter(o=>o.priority && o.channel===source.id).length;
  return {sources,offers};
}

async function withNewPreview(data:RetailQueue) {
  if(creamShopPreview()) data.newPreview=(await newWatchRelease(data.offers)).review;
  return data;
}

async function recheckSelections(book:Book,settings:Awaited<ReturnType<typeof getSettings>>,automatic:boolean) {
  const prior=book.get('manual');
  if(!creamShopPreview() || !prior) throw Error('RETAIL_INVALID');
  const data=await withNewPreview(queue(book,settings));
  if(automatic && !checkDue(prior.productCheck?.checkedAt)) return data;
  const ids=new Set(data.newPreview?.selections.map(s=>s.offerId));
  const selected=prior.offers.filter(o=>ids.has(linkId(o.url)));
  const rows=selected.filter(checkPartner);
  const waiting=new Set(prior.pendingChecks);
  const pending=new Set(rows.filter(o=>waiting.has(linkId(o.url))).map(o=>o.url));
  const {offers,attempted}=await checkProducts(rows,retailerReader,pending);
  const pendingChecks=rows.filter(o=>!attempted.has(o.url)).map(o=>linkId(o.url));
  const renewed=new Map(offers.map(o=>[o.url,o]));
  const missing=new Set(prior.unconfirmed);
  for(const url of attempted) {
    if(renewed.has(url)) missing.delete(linkId(url));
    else missing.add(linkId(url));
  }
  const checked=attempted.size,accepted=renewed.size;
  const manual=selected.length-rows.length;
  const complete=accepted===selected.length;
  const productCheck={checkedAt:new Date().toISOString(),checked,accepted,complete,
    ...(!complete && {issue:`${checked-accepted} unconfirmed · ${pendingChecks.length} pending · ${manual} manual only. Review stock and pricing.`})};
  const next:Snapshot={...prior,revision:randomUUID(),productCheck,pendingChecks,unconfirmed:[...missing],
    offers:prior.offers.map(o=>renewed.get(o.url)??o)};
  await save('manual',next,prior);
  book.set('manual',next);
  return withNewPreview({...queue(book,settings),summary:{checked,accepted,skipped:checked-accepted}});
}

export async function newWatchCollection() {
  if(!creamShopPreview()) return [];
  const [book,settings]=await Promise.all([readBook(),getSettings()]);
  return (await newWatchRelease(queue(book,settings).offers)).listings;
}

export async function retailHandler(req: any, res: any) {
  try {
    const [book,settings] = await Promise.all([readBook(),getSettings()]);
    if (req.method === 'GET') return json(res,200,await withNewPreview(queue(book,settings)));
    let body;
    try { body = await readJson(req); } catch { return json(res,400,{error:'RETAIL_INVALID'}); }
    const action = body?.action;
    // Exercise the same bounded reader and parser without writing the offer
    // book, changing refresh dates or changing a selection.
    if(action==='checkDiscovery'){
      const run=connected().entries.get(body.source);
      if(!run)return json(res,400,{error:'RETAIL_INVALID'});
      const result=await run();
      return json(res,200,{readOnly:true,checked:result.checked,verified:result.offers.length,
        complete:result.complete,issue:result.issue});
    }
    if(action==='newPreview'){
      const data=queue(book,settings);
      data.newPreview=await setNewPreview(data,body);
      return json(res,200,data);
    }
    const channel = action === 'scan' ? body.source : 'manual';
    if(action==='scan' && channel==='manual')
      return json(res,200,await recheckSelections(book,settings,body.automatic===true));
    const previous = book.get(channel);
    let result: RetailScan;
    // Keep the previous record for review, but suppress a matching manual
    // selection if this file can no longer substantiate it. Never affect
    // a different product, a different retailer, or an independent feed.
    const csvMissing=new Set<string>();
    const checkedAt = new Date().toISOString();
    if (action === 'scan') {
      const run = connected().entries.get(channel);
      if (!run) return json(res,400,{error:'RETAIL_INVALID'});
      if (body.automatic===true && !checkDue(previous?.checkedAt))
        return json(res,200,await withNewPreview(queue(book,settings)));
      result = await run();
    } else if (action === 'csv') {
      const rows = readRetailCSV(body.csv,checkedAt);
      const offers=rows.map(cleanOffer).filter((o):o is RetailOffer=>!!o&&qualifyingDiscount(o.pricePence,o.rrpPence));
      const known=new Map([...(previous?.offers??[]),...offers].map(o=>[o.url,o]));
      for(const row of rows) {
        if(cleanOffer(row)&&qualifyingDiscount(row.pricePence,row.rrpPence)) continue;
        const old=known.get(productLink(row.url)??'');
        if(old && row.retailer===old.retailer && row.reference===old.reference) csvMissing.add(linkId(old.url));
      }
      result = { offers, complete:true, checked:rows.length };
    } else if (action === 'add') {
      const offer = cleanOffer({...body.offer,checkedAt});
      if (!offer) return json(res,400,{error:'RETAIL_INVALID'});
      if (!qualifyingDiscount(offer.pricePence,offer.rrpPence)) return json(res,400,{error:'RETAIL_DISCOUNT_TOO_LOW'});
      result = { offers:[offer],complete:true,checked:1 };
    } else return json(res,400,{error:'RETAIL_INVALID'});

    const candidates = new Map<string,RetailOffer>();
    const retained = new Map<string,RetailOffer>();
    if (channel === 'manual' || !result.complete) {
      for (const old of previous?.offers ?? []) retained.set(old.url,old);
    }
    for (const input of result.offers) {
      const offer = cleanOffer(input);
      if (!offer) continue;
      retained.delete(offer.url);
      candidates.delete(offer.url);
      if (qualifyingDiscount(offer.pricePence,offer.rrpPence)) candidates.set(offer.url,offer);
    }
    if (action === 'csv' && !candidates.size && !csvMissing.size) return json(res,400,{error:'RETAIL_INVALID_CSV'});
    const refreshed=new Set([...candidates.keys()].map(linkId));
    const unconfirmed = channel==='manual' ? [...new Set([
      ...(previous?.unconfirmed??[]).filter(id=>!refreshed.has(id)),...csvMissing
    ])]
      : !result.complete ? [...retained.keys()].map(linkId) : undefined;
    for (const [url,offer] of candidates) retained.set(url,offer);
    const snapshot: Snapshot = { ...result,offers:[...retained.values()],accepted:candidates.size,
      revision:randomUUID(),checkedAt,unconfirmed,...(channel==='manual' && {productCheck:previous?.productCheck,pendingChecks:previous?.pendingChecks}) };
    book.set(channel,snapshot);
    const data = queue(book,settings);
    data.summary = {checked:result.checked,accepted:candidates.size,skipped:result.checked-candidates.size};
    if (retained.size > 3000 || Buffer.byteLength(JSON.stringify(data)) > 3_900_000) throw Error('RETAIL_TOO_MANY');
    await save(channel,snapshot,previous);
    return json(res,200,await withNewPreview(data));
  } catch (e) {
    if (e instanceof Error && ['RETAIL_CONFLICT','RETAIL_TOO_MANY','RETAIL_INVALID_CSV','RETAIL_INVALID'].includes(e.message))
      return json(res,e.message==='RETAIL_CONFLICT'?409:400,{error:e.message});
    return json(res,503,{error:'RETAIL_UNAVAILABLE'});
  }
}
