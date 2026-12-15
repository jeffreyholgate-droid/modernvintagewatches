import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchAllItems, fetchOrders, fetchRetailOffers, fetchSettings, runIngest } from '../lib/api';
import { inventorySummary, orderSummary, quoteScenario, retailSummary, type Candidate, type CostSettings } from '../lib/admin-overview';
import { formatPence } from '../lib/cart-pricing';

const card = 'min-w-0 rounded-xl border border-stone-700 bg-stone-900/50 p-5 md:p-6';
const label = 'text-xs tracking-widest text-amber-300 uppercase';
const field = 'block mt-2 w-full rounded border border-stone-600 bg-stone-950 text-white p-3 text-base';
const button = 'px-4 py-3 text-sm border border-stone-600 rounded-full hover:border-amber-300 disabled:opacity-60';
const refreshAge = 15 * 60_000;

function useSnapshot<T>(get: () => Promise<T>, refresh: number) {
  const [result, setResult] = useState<{ data?: T; loaded?: number; failed?: boolean }>({});
  useEffect(() => {
    let active = true;
    setResult({});
    const stop = window.setTimeout(() => { active = false; setResult({ failed: true }); }, 25000);
    get().then(data => {
      if (active) setResult(data == null ? { failed: true } : { data, loaded: Date.now() });
    }).catch(() => { if (active) setResult({ failed: true }); }).finally(() => window.clearTimeout(stop));
    return () => { active = false; window.clearTimeout(stop); };
  }, [get, refresh]);
  return result;
}

const inventoryRead = async () => inventorySummary(await fetchAllItems());
const ordersRead = async () => orderSummary(await fetchOrders());
const queueRead = async () => {
  const data = await fetchRetailOffers();
  if (!Array.isArray(data?.offers) || !Array.isArray(data?.sources) ||
      (data.newPreview && !Array.isArray(data.newPreview.selections))) throw Error('Unavailable');
  return data;
};

function Missing({ failed }: { failed?: boolean }) {
  return <p role="status" className="mt-4 text-stone-300">{failed ? 'Unavailable. Refresh the dashboard to try again.' : 'Loading…'}</p>;
}

function Metric({ name, value, flag }: { name: string; value: number; flag?: boolean }) {
  return <div className="flex items-baseline justify-between gap-3 py-2 border-b border-stone-800">
    <dt>{name}</dt><dd className={flag && value ? 'text-amber-300' : 'text-white'}>{value}</dd>
  </div>;
}

function Scenario({ choices, settings }: { choices: Candidate[]; settings: CostSettings }) {
  const [selected, select] = useState(() => choices[0]?.id);
  const [margin, setMargin] = useState('');
  const [extra, setExtra] = useState('');
  const watch = selected ? choices.find(c => c.id === selected) : choices[0];
  if (!watch) return <p role="status" className="mt-4">No current quote for this selection. Refresh to load available watches.</p>;
  const result = quoteScenario(watch, settings, extra, margin);
  const quote = result.quote;
  return <div className="mt-5 grid gap-6 lg:grid-cols-2">
    <div className="min-w-0 space-y-4">
      <label className="block">Watch
        <select className={field} value={watch.id} onChange={e => select(e.target.value)}>
          {choices.map(c => <option key={c.id} value={c.id}>{c.rrpPence ? 'New' : 'Pre-owned'} · {c.title}</option>)}
        </select>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>Gross margin target (%)<input className={field} inputMode="decimal" maxLength={5}
          placeholder={String(settings.marginPercent.WATCH)} value={margin} onChange={e => setMargin(e.target.value)} /></label>
        <label>Additional costs (£)<input className={field} inputMode="decimal" maxLength={9}
          placeholder="0.00" value={extra} onChange={e => setExtra(e.target.value)} /></label>
      </div>
      <p>Enter any extra postage, packaging, insurance or returns allowance beyond the saved costs. Extra costs reduce the estimated contribution. They do not increase the selling price.</p>
      {watch.rrpPence != null && <p className="text-amber-200">New offers assume £0 inbound postage. Verify the supplier’s charge.</p>}
      <button className="underline underline-offset-4" onClick={() => { setExtra(''); setMargin(''); }}>Reset to saved pricing</button>
    </div>
    <div aria-live="polite" className="min-w-0 bg-black/40 p-4 rounded-lg">
      {!quote ? <p className="text-amber-200">{result.error === 'inputs' ? 'Enter a margin from 5% to 60% and non-negative costs, each with up to two decimal places.'
        : result.error === 'changed' ? 'The saved quote and current settings differ. Refresh before using this estimate.'
        : 'Pricing data is incomplete. Review the settings and source costs.'}</p> : <>
        <dl className="space-y-2">
          {([
            ['Saved selling price', watch.retailPence], ['Scenario selling price', quote.retailPricePence],
            ['Watch and inbound postage', quote.sourceItemPence + quote.sourceShippingPence],
            ['Delivery allowance', quote.deliveryAllowancePence], ['Estimated payment fee', quote.estimatedFeePence],
            ['Additional costs', result.add],
          ] as const).map(([name,value]) => <div key={name} className="flex justify-between flex-wrap gap-1"><dt>{name}</dt><dd>{formatPence(value)}</dd></div>)}
        </dl>
        <p className="mt-4 pt-3 border-t border-stone-700">Estimated contribution</p>
        <p className={result.contribution <= 0 ? 'text-2xl text-amber-300' : 'text-2xl text-white'}>
          {formatPence(result.contribution)} · {result.rate.toFixed(1)}%
        </p>
        {watch.rrpPence != null && <p className={result.clearsDiscount ? 'mt-2' : 'mt-2 text-amber-300'}>
          {formatPence(watch.rrpPence)} RRP · {result.clearsDiscount ? 'Meets the 15% saving' : 'Below the 15% saving required'}
        </p>}
      </>}
    </div>
  </div>;
}

export default function AdminDashboard() {
  const [refresh, bump] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [importing, setImporting] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  const inventory = useSnapshot(inventoryRead, refresh);
  const orders = useSnapshot(ordersRead, refresh);
  const retail = useSnapshot(queueRead, refresh);
  const settings = useSnapshot(fetchSettings, refresh);
  const used = inventory.data, work = orders.data;
  const offers = retail.data && retailSummary(retail.data, now);
  const sources = [inventory, orders, retail, settings];
  const oldest = Math.min(...sources.map(s => s.loaded ?? Infinity));
  const outdated = now - oldest >= refreshAge;
  const reload = () => { setNow(Date.now()); bump(n => n + 1); };
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = window.setInterval(tick, 60000);
    window.addEventListener('focus', tick);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', tick); };
  }, []);

  async function importWatches() {
    if (importing) return;
    setImporting(true);
    let message: string;
    try {
      const result = await runIngest();
      message = `Found ${result.discovered} candidates and saved ${result.upserted} listings. Review the source photos in Inventory.`;
    } catch {
      message = 'Import could not be confirmed. Check the audit logs before trying again.';
    }
    setLogs(list => [new Date().toLocaleTimeString('en-GB', { timeZone: 'Europe/London' }) + ' · ' + message, ...list].slice(0, 10));
    setImporting(false);
    reload();
  }

  const ready = settings.data?.pricingPolicy && Number.isFinite(settings.data?.marginPercent?.WATCH);
  return <div className="bg-[#0c0a09] px-4 py-8 md:p-10 min-h-screen text-sm leading-relaxed text-stone-300 tabular-nums">
    <div className="max-w-7xl mx-auto space-y-6">
      <header className="flex flex-wrap gap-4 justify-between items-center">
        <div>
          <h1 className="text-3xl font-serif text-white">Trading dashboard</h1>
          <p className="mt-2" role="status">{Number.isFinite(oldest) ?
            'Data loaded ' + new Date(oldest).toLocaleString('en-GB', { timeZone:'Europe/London', dateStyle:'medium', timeStyle:'short' }) + ' UK time' :
            sources.some(s => s.failed) ? 'Some data is unavailable' : 'Loading dashboard…'}</p>
        </div>
        <button className={button} disabled={importing} onClick={reload}>Refresh dashboard</button>
      </header>
      {outdated && <p className="text-amber-300" role="alert">Snapshot over 15 minutes old. Refresh before making decisions.</p>}
      <div className="grid gap-4 lg:grid-cols-3">
        <section className={card}>
          <h2 className={label}>Test orders</h2>
          {work ? <>
            <h3 className="mt-3 mb-2 text-2xl text-white">{work.open} to review</h3>
            <dl>
              <Metric name="Payment or link review" value={work.review} flag/>
              <Metric name="Refund requests" value={work.refunds} flag/>
              <Metric name="Sourcing" value={work.sourcing}/>
              <Metric name="Awaiting inspection" value={work.inspection}/>
              <Metric name="Awaiting dispatch" value={work.dispatch}/>
              {work.unknown > 0 && <Metric name="Unrecognised status" value={work.unknown} flag/>}
            </dl>
            <p className="mt-3">{work.pending} awaiting payment. Only the latest 50 sandbox orders are checked.</p>
          </> : <Missing failed={orders.failed}/>}
          <Link className="block mt-5 text-amber-200 underline" to="/admin/orders">Review orders</Link>
        </section>
        <section className={card}>
          <h2 className={label}>Pre-owned inventory</h2>
          {used ? <>
            <h3 className="mt-3 mb-2 text-2xl text-white">{used.active} active listings</h3>
            <dl>
              <Metric name="Marked published" value={used.published}/>
              <Metric name="Drafts" value={used.drafts}/>
              <Metric name="Photo review or hold" value={used.photos}/>
              <Metric name="Missing price" value={used.unpriced} flag/>
              <Metric name="Reserved outside active" value={used.reserved}/>
            </dl>
            <p className="mt-3">The private preview can include selected drafts. Confirm availability before purchase.</p>
          </> : <Missing failed={inventory.failed}/>}
          <Link className="block mt-5 text-amber-200 underline" to="/admin/inventory">Review inventory</Link>
        </section>
        <section className={card}>
          <h2 className={label}>New watch sourcing</h2>
          {offers ? <>
            {offers.selected === null ? <p className="mt-3">Preview selection unavailable.</p> : <>
              <h3 className="mt-3 mb-2 text-2xl text-white">{offers.candidates.length} of {offers.selected} eligible</h3>
              <dl>
                <Metric name="At least 40% off at source" value={offers.priority}/>
                <Metric name="Due or blocked" value={offers.recheck.length} flag/>
                <Metric name="Of those, ineligible" value={offers.hidden} flag/>
              </dl>
              {offers.recheck.length > 0 && <details className="mt-3"><summary className="cursor-pointer underline">References to recheck</summary>
                <p className="mt-2 break-words">{offers.recheck.join(' · ')}</p></details>}
            </>}
            <p className="mt-3">{offers.due.length} of {offers.scanners} configured scans due or incomplete.</p>
            <p className="mt-2">Check every 12 hours. Offers expire after 24 hours. Dashboard refresh reads saved results only.</p>
          </> : <Missing failed={retail.failed}/>}
          <Link className="block mt-5 text-amber-200 underline" to="/admin/retail">New watch offers</Link>
        </section>
      </div>
      <section className={card}>
        <h2 className={label}>Price a watch</h2>
        <p className="mt-3">One-watch forecast before unentered costs and overheads. Changes here stay local and do not change shop prices.</p>
        {outdated ? <p className="mt-3 text-amber-300">Refresh for current pricing.</p> :
          ready && (offers || used) ? <div key={refresh}><Scenario choices={[...(offers?.candidates ?? []), ...(used?.candidates ?? [])]} settings={settings.data}/></div> :
          <Missing failed={settings.failed || (!!settings.data && !ready) || (inventory.failed && retail.failed)}/>}
      </section>
      <section className={card}>
        <div className="flex flex-wrap gap-4 items-center justify-between">
          <div><h2 className={label}>eBay import</h2><p className="mt-2">Only import when you want to update inventory.</p></div>
          <button onClick={importWatches} disabled={importing} className={button}>{importing ? 'Importing eBay listings…' : 'Import eBay listings'}</button>
        </div>
        <div aria-live="polite">{logs.map((log,i) => <p key={i} className="mt-2">{log}</p>)}</div>
        <Link className="mt-3 inline-block underline text-amber-200" to="/admin/sync">View audit logs</Link>
      </section>
    </div>
  </div>;
}
