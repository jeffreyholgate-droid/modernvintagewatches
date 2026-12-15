import { matchesBrand, matchesReference, newWatchLimit } from '../lib/new-watch-copy';
import { carriageReview } from '../lib/watch-shipping.js';
import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { addRetailOffer, fetchRetailOffers, hasToken, importRetailCSV, scanRetailOffers, updateNewWatchPreview } from '../lib/api';
import { formatPence } from '../lib/cart-pricing';
import { checkDue, cleanOffer, pence, priorityOrder, productLink, qualifyingDiscount } from '../server/retailers/policy';
import type { NewWatchCopy, RetailEntry, RetailQueue } from '../server/retailers/types';
import './retail-offers.css';

type Source = RetailQueue['sources'][number];
type Offer = RetailQueue['offers'][number];
type Editor = 'manual' | 'csv';
type Preview = NonNullable<RetailQueue['newPreview']>;
type Selection = Preview['selections'][number];
type PreviewAction = { kind: 'select'; offer: Offer; selected?: Selection } | { kind: 'remove'; selected: Selection };
const header = 'retailer,url,title,reference,price_gbp,rrp_gbp,rrp_evidence,in_stock,condition';
const modes = { scan: 'Website scan', feed: 'Retailer feed', import: 'Feed needed' };
const states = { all: 'All offers', margin: 'Meets target', conflict: 'Verify RRP', blocked: 'Check pricing', stale: 'Recheck stock and price' };
const pageSize = 25;

// Truncate for display so a price just below the threshold never appears eligible.
function discount(price: number, rrp: number) {
  return Math.floor((rrp - price) * 10000 / rrp) / 100;
}

function safeUrl(value?: string) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url : null;
  } catch { return null; }
}

function isConnected(source: Source) {
  return source.mode === 'scan' || source.mode === 'feed';
}

function RetailLink({ source, selected = false }: { source: Source; selected?: boolean }) {
  const link = safeUrl(source.url);
  if (!link) return selected ? null : <>{source.name}</>;
  return <a href={link.href} className="ro-link" target="_blank" rel="noopener noreferrer"
    aria-label={selected ? `Open ${source.name} in a new tab` : source.name}>
    {selected ? 'Open retailer' : source.name} <span aria-hidden="true">↗︎</span>
  </a>;
}

function checkedAt(date?: string) {
  if (!date || !Number.isFinite(Date.parse(date))) return 'Awaiting check';
  return new Date(date).toLocaleString('en-GB', { timeZone: 'Europe/London', dateStyle: 'medium', timeStyle: 'short' });
}

function state(offer: Offer) {
  if (offer.stale || !offer.inStock) return 'stale';
  if (offer.rrpConflict) return 'conflict';
  return offer.passesMargin && offer.retailPricePence != null ? 'margin' : 'blocked';
}

function errorText(error: unknown) {
  const code = error instanceof Error ? error.message : '';
  switch (code) {
    case 'RETAIL_DISCOUNT_TOO_LOW': return 'The retailer must offer at least 15% off RRP.';
    case 'RETAIL_INVALID': return 'Check the product link, condition, stock, prices and explicit RRP evidence.';
    case 'RETAIL_CONFLICT': return 'Someone updated the queue. Reload it and check the latest offers.';
    case 'RETAIL_INVALID_CSV': return 'Check the CSV columns, currency amounts and evidence against the template.';
    case 'RETAIL_TOO_MANY': return 'This import is too large. Split it into smaller files.';
    case 'RETAIL_UNAVAILABLE': return 'The retailer queue is unavailable. Try again in a moment.';
    default: return 'The request could not be confirmed. Reload the queue before retrying.';
  }
}

function sourceStatus(source: Source) {
  if (!isConnected(source) && source.setup) return source.setup;
  const counts = source.checked != null ? `${source.checked} checked · ${source.accepted ?? 0} accepted · ${source.priority ?? 0} priority` : '';
  const status = source.issue || (source.complete === false ? 'Partial results' : '');
  return [counts, status].filter(Boolean).join(' · ') ||
    (isConnected(source) ? 'No scan recorded yet.' : 'Add a verified offer or import a CSV.');
}

function FindSale({ source }: { source: Source }) {
  const url = safeUrl(source.url);
  if (!url) return null;
  const query = `site:${url.hostname.replace(/^www\./, '')} "RRP" watch sale "in stock" -preowned -"pre-owned" -"ex-display"`;
  return <a className="ro-link" href={'https://www.google.co.uk/search?q=' + encodeURIComponent(query)}
    target="_blank" rel="noreferrer noopener" aria-label={`Search Google for ${source.name} watch offers`}>
    Search for offers ↗︎
  </a>;
}

type Lead = NonNullable<Source['candidates']>[number] & {retailer:string};

function ResearchList({sources,busy,open}:{sources:Source[];busy:boolean;open:(row:Lead)=>void}){
  const [filter,setFilter]=useState('');
  const options=sources.filter(s=>!!s.candidates?.length);
  const rows=options.flatMap(s=>(s.candidates??[]).map(c=>({...c,retailer:s.name,id:s.id})))
    .sort((a,b)=>a.pricePence/a.previousPence-b.pricePence/b.previousPence);
  const visible=rows.filter(row=>!filter||row.id===filter);
  if(!rows.length)return null;
  return <section className="ro-panel">
    <details className="ro-research">
      <summary>Price drops to verify · {rows.length} leads from {options.length} retailers</summary>
      <p>These prices are lower than a previous selling price. We need an explicit UK RRP, the exact reference, new condition and current stock before adding a watch to the offers below.</p>
      <label>Review retailer <select value={filter} onChange={e=>setFilter(e.target.value)}>
        <option value="">All retailers</option>
        {options.map(s=><option key={s.id} value={s.id}>{s.name} ({s.candidates?.length})</option>)}
      </select></label>
      <p role="status">{visible.length} for review · excluded from verified offers and the shop</p>
      <div className="ro-scroll" tabIndex={0}>
        <table><thead><tr><th>Watch</th><th>Retailer</th><th>Current</th><th>Previous</th><th>Review</th></tr></thead>
        <tbody>{visible.map(r=><tr key={r.url}>
          <td><a className="ro-link" target="_blank" rel="noreferrer noopener" href={r.url}>{r.title} ↗︎</a>
          {r.reference && <small>{r.reference}</small>}</td><td data-label="Retailer">{r.retailer}</td>
          <td data-label="Current">{formatPence(r.pricePence)}</td><td data-label="Previous">{formatPence(r.previousPence)}</td>
          <td><button className="ro-button" type="button" disabled={busy} onClick={()=>open(r)}>Check RRP</button></td>
        </tr>)}</tbody></table>
      </div>
      {!visible.length&&<button className="ro-link" type="button" onClick={()=>setFilter('')}>Clear retailer filter</button>}
    </details>
  </section>
}

function coverage(s:Source){
  if(!isConnected(s))return 'Import only';
  if(!s.checkedAt)return 'Awaiting check';
  if(Date.now()-Date.parse(s.checkedAt)>=86400000)return 'Overdue';
  if(s.accepted)return 'Offers found';
  if(s.candidates?.length)return 'Check RRP';
  if(!s.checked&&!s.complete)return 'Needs attention';
  return 'No eligible offers';
}

function OfferEditor({ mode, onClose, onSave, retailers, seed }: {
  seed?:Lead;
  mode: Editor;
  onClose: () => void;
  onSave: (result: RetailQueue) => void;
  retailers: string[];
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [sale, setSale] = useState(seed?(seed.pricePence/100).toFixed(2):'');
  const [rrp, setRRP] = useState('');
  const pricePence = pence(sale);
  const rrpPence = pence(rrp);
  const eligible = qualifyingDiscount(pricePence, rrpPence);

  useEffect(() => {
    const node = ref.current!;
    node.showModal();
    return () => node.close();
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const data = new FormData(event.currentTarget);
    const text = (key: string) => String(data.get(key) ?? '').trim();
    setError('');
    try {
      setSaving(true);
      if (mode === 'csv') {
        const file = data.get('file');
        if (!(file instanceof File) || !file.size || file.size > 3_000_000 || !/\.csv$/i.test(file.name)) {
          setError('Select a non-empty CSV file up to 3 MB.'); return;
        }
        const contents = await file.text();
        if (contents.includes('\0')) { setError('Save the CSV as plain UTF-8 text.'); return; }
        onSave(await importRetailCSV(contents));
      } else {
        if (!productLink(text('url'))) { setError('Use an HTTPS link to the specific product page.'); return; }
        if (pricePence < 50 || rrpPence < 50) { setError('Enter GBP prices from £0.50 to £999,999.99 with up to two decimal places.'); return; }
        if (!eligible) { setError(errorText(new Error('RETAIL_DISCOUNT_TOO_LOW'))); return; }
        const input: RetailEntry = {
          retailer: text('retailer'), title: text('title'), url: text('url'),
          reference: text('reference') || undefined, rrpEvidence: text('evidence').replace(/\s+/g, ' '),
          pricePence, rrpPence, inStock: true, condition: 'new',
        };
        if (!cleanOffer({ ...input, checkedAt: new Date().toISOString() })) {
          setError('Check that this is a new, in-stock watch. Use the explicit RRP label followed by the same GBP amount you entered above.'); return;
        }
        onSave(await addRetailOffer(input));
      }
    } catch (caught) {
      setError(errorText(caught));
    } finally { setSaving(false); }
  }

  return <dialog ref={ref} aria-labelledby="retail-dialog-title" onCancel={event => {
    event.preventDefault();
    if (!saving) onClose();
  }}>
    <form onSubmit={submit}>
      <div className="ro-row">
        <h2 id="retail-dialog-title">{mode === 'csv' ? 'Import retailer offers' : 'Add an offer'}</h2>
        <button className="ro-link" type="button" disabled={saving} onClick={onClose}>Cancel</button>
      </div>
      <fieldset disabled={saving}>
        {mode === 'csv' ? <>
          <p>Use one row per watch from any UK retailer. Save as a comma-separated UTF-8 file with up to 3,000 watches and a maximum size of 3 MB.</p>
          <a className="ro-link" href={'data:text/csv;charset=utf-8,' + encodeURIComponent(header + '\r\n')} download="MVW-retail-offers.csv">Download CSV template</a>
          <p>Enter prices in pounds, with up to two decimal places. Use <b>true</b> or <b>false</b> for stock and <b>new</b> for condition. Add the product link and the retailer’s explicit RRP label followed by the matching amount. Quote fields containing commas.</p>
          <label>Offers CSV<input type="file" name="file" accept=".csv,text/csv" required /></label>
        </> : <>
          <div className="ro-pair">
            <label>Retailer<input name="retailer" defaultValue={seed?.retailer} list="ro-retailers" required minLength={2} maxLength={80} /></label>
            <datalist id="ro-retailers">{retailers.map(name => <option key={name} value={name} />)}</datalist>
            <label>Reference (optional)<input name="reference" defaultValue={seed?.reference} maxLength={100} /></label>
          </div>
          <label>Product URL<input type="url" name="url" defaultValue={seed?.url} required maxLength={2048} placeholder="https://" /></label>
          <label>Watch title<input name="title" defaultValue={seed?.title} required minLength={3} maxLength={200} /></label>
          <div className="ro-pair">
            <label>Sale price (£)<input required inputMode="decimal" value={sale} name="price" onChange={e => setSale(e.target.value)} /></label>
            <label>RRP (£)<input required inputMode="decimal" value={rrp} name="rrp" onChange={e => setRRP(e.target.value)} /></label>
          </div>
          <div className="ro-note" data-status={eligible ? 'margin' : undefined} role="status">
            {pricePence && rrpPence ? (eligible ? `${discount(pricePence, rrpPence)}% off RRP · Meets the 15% minimum` :
              `For 15% off, the sale price must be ${formatPence(Math.floor(rrpPence * 85 / 100))} or less.`) : 'The retailer must offer at least 15% off RRP.'}
          </div>
          <label>RRP evidence<textarea name="evidence" required rows={2} minLength={3} maxLength={240}
            placeholder="Copy the retailer’s label and matching amount, e.g. RRP £2,000" /></label>
          <small>“Was” and “original price” alone cannot establish RRP.</small>
        </>}
        <label className="ro-confirm"><input type="checkbox" required />
          {mode === 'csv' ? 'I have checked the watch condition, stock, sale prices and RRP evidence in this file.' :
            'I have confirmed this watch is brand new and in stock, and checked the sale price and RRP.'}
        </label>
      </fieldset>
      {error && <p className="ro-error" role="alert">{error}</p>}
      <button type="submit" className="ro-button ro-primary" disabled={saving}>
        {saving ? 'Saving…' : mode === 'csv' ? 'Import for review' : 'Save for review'}
      </button>
    </form>
  </dialog>;
}

function PreviewEditor({ action, revision, onClose, onSave }: {
  action: PreviewAction;
  revision: string;
  onClose: () => void;
  onSave: (queue: RetailQueue) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const offer = action.kind === 'select' ? action.offer : undefined;
  const link = safeUrl(offer?.url);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    const text = (key: string) => String(form.get(key) ?? '').trim().replace(/\s+/g, ' ');
    let selection: NewWatchCopy | null = null;
    if (offer) {
      const brand = text('brand'), model = text('model'), reference = text('reference'), note = text('note');
      if (!brand || !model || !reference || note.length < 10 || !form.has('verified')) {
        setError('Complete all fields and enter a note of at least 10 characters.'); return;
      }
      if (!matchesBrand(offer.title,brand)) {
        setError('Match the brand as it appears in the source title.'); return;
      }
      if (!matchesReference(offer,reference)) {
        setError('Use the full model reference from the source, including its digits.'); return;
      }
      selection = { brand, model, reference, note };
    }
    setSaving(true); setError('');
    try {
      const id = action.kind === 'select' ? action.offer.id : action.selected.offerId;
      onSave(await updateNewWatchPreview(revision, id, selection));
    } catch (caught) {
      const code = caught instanceof Error ? caught.message : '';
      setError(code === 'RETAIL_INVALID' ? 'Check the offer is still eligible and the reference is unique. Use plain text without prices or links.'
        : code === 'RETAIL_TOO_MANY' ? `The preview holds up to ${newWatchLimit} watches. Remove one before adding another.`
        : errorText(caught));
    } finally { setSaving(false); }
  }

  return <dialog ref={dialog} aria-labelledby="ro-preview-title" onCancel={event => {
    event.preventDefault(); if (!saving) onClose();
  }}>
    <form onSubmit={submit}>
      <div className="ro-row">
        <h2 id="ro-preview-title">{offer ? 'New watch preview' : 'Remove this watch?'}</h2>
        <button type="button" className="ro-link" disabled={saving} onClick={onClose}>Cancel</button>
      </div>
      {offer && <fieldset disabled={saving}>
        <div className="ro-note ro-preview-copy">
          <strong>{offer.title}</strong>
          {offer.reference && <small>Ref. {offer.reference}</small>}
          {offer.retailPricePence != null && <small>MVW estimate {formatPence(offer.retailPricePence)}</small>}
          {link && <a className="ro-link" href={link.href} target="_blank" rel="noopener noreferrer">
            Check {offer.retailer} ↗︎
          </a>}
        </div>
        <p>Write the customer-facing text in your own words. Leave out sourcing details, stock claims, prices and links.</p>
        <div className="ro-pair">
          <label>Brand<input name="brand" required maxLength={50} defaultValue={action.selected?.brand} /></label>
          <label>Model<input name="model" required maxLength={90} defaultValue={action.selected?.model} /></label>
        </div>
        <label>Reference<input name="reference" required minLength={3} maxLength={40} aria-describedby="ro-preview-ref"
          defaultValue={action.selected?.reference} /></label>
        <small id="ro-preview-ref">Match the source reference or the reference in the watch title.</small>
        <label>Short note<textarea name="note" required minLength={10} maxLength={280} rows={3}
          defaultValue={action.selected?.note} /></label>
        <label className="ro-confirm"><input type="checkbox" name="verified" required />
          I checked the brand, model, reference and note against the source. This preview cannot be ordered.
        </label>
      </fieldset>}
      {action.kind === 'remove' && <p>Remove <strong>{action.selected.brand} {action.selected.model}</strong> (ref. {action.selected.reference})
        {' '}from the New watches preview? This hides the listing and its photograph from the preview.</p>}
      {error && <p className="ro-error" role="alert">{error}</p>}
      <button type="submit" className="ro-button ro-primary" disabled={saving}>
        {saving ? 'Saving…' : offer ? 'Save preview' : 'Remove from preview'}
      </button>
    </form>
  </dialog>;
}

function OfferTable({ offers, preview, busy, onSelect }: {
  offers: Offer[];
  preview?: Preview;
  busy: boolean;
  onSelect: (offer: Offer) => void;
}) {
  const [filter, setFilter] = useState<keyof typeof states>('all');
  const [priorityOnly,setPriorityOnly]=useState(false);
  const [shortlist,setShortlist]=useState(false);
  const [retailer, setRetailer] = useState('');
  const [query, setQuery] = useState('');
  const [order, setOrder] = useState('priority');
  const [page, setPage] = useState(0);
  const names = [...new Set(offers.map(item => item.retailer))].sort();
  const search = query.trim().toLowerCase();
  const available = offers.filter(item => (!retailer || item.retailer === retailer) &&
    [item.title, item.retailer, item.reference].join(' ').toLowerCase().includes(search));
  const priority = available.filter(item=>item.priority);
  const viable=priority.filter(item=>state(item)==='margin'&&(item.estimatedContributionPence??0)>=10000);
  const matched = shortlist ? viable : priorityOnly ? priority : available;
  const filtered = matched.filter(item => filter === 'all' || state(item) === filter).sort((a, b) =>
    order === 'priority' ? priorityOrder(a,b)
      : order === 'newest' ? Date.parse(b.checkedAt) - Date.parse(a.checkedAt)
      : order === 'price' ? a.pricePence - b.pricePence
      : a.pricePence / a.rrpPence - b.pricePence / b.rrpPence);
  const start = Math.min(page, Math.max(0, Math.ceil(filtered.length / pageSize) - 1)) * pageSize;
  const rows = filtered.slice(start, start + pageSize);
  return <section className="ro-panel">
    <div className="ro-row">
      <h2>Review queue <span>{offers.length}</span></h2>
      {offers.length > 0 && <div className="ro-tools">
        <input type="search" value={query} aria-label="Search offers" placeholder="Watch, reference or retailer"
          onChange={e => { setQuery(e.target.value); setPage(0); }} />
        <select value={retailer} aria-label="Filter by retailer" onChange={e => { setRetailer(e.target.value); setPage(0); }}>
          <option value="">All retailers</option>
          {names.map(value => <option key={value}>{value}</option>)}
        </select>
        <select value={order} aria-label="Sort offers" onChange={e => { setOrder(e.target.value); setPage(0); }}>
          <option value="priority">40%+ first</option><option value="discount">Highest discount</option><option value="newest">Latest check</option><option value="price">Lowest sale price</option>
        </select>
      </div>}
    </div>
    <p>MVW estimates include the standard margin and delivery allowance. Check inbound postage separately. The target keeps the MVW price at least 15% below RRP.</p>
    <p>Contribution is the amount left after the watch, delivery allowance and estimated payment fees. Inspection, returns, overheads and any extra insurance still come out of this amount.</p>
    {offers.length > 0 && <div role="group" aria-label="Filter by review status" className="ro-filters">
      <button type="button" className="ro-priority" aria-pressed={priorityOnly}
        onClick={()=>{setShortlist(false);setPriorityOnly(!priorityOnly);setFilter('all');setPage(0);}}>
        40%+ only <span>{priority.length}</span>
      </button>
      <button type="button" className="ro-priority" aria-pressed={shortlist}
        onClick={()=>{setPriorityOnly(false);setShortlist(!shortlist);setFilter('all');setPage(0)}}>
        40%+ · meets target · £100+ left <span>{viable.length}</span>
      </button>
      {(Object.keys(states) as Array<keyof typeof states>).map(key =>
        <button key={key} type="button" aria-pressed={filter === key && (key !== 'all' || (!priorityOnly&&!shortlist))}
          onClick={() => { if(key==='all'){setPriorityOnly(false);setShortlist(false);}setFilter(key); setPage(0); }}>
          {states[key]} <span>{key === 'all' ? available.length : matched.filter(item => state(item) === key).length}</span>
        </button>)}
    </div>}
    {rows.length ? <table className="ro-offers">
      <thead><tr><th>Watch and source</th><th>Retailer price</th><th>RRP</th><th>MVW estimate</th><th>Review</th></tr></thead>
      <tbody>{rows.map(item => {
        const link = safeUrl(item.url);
        const status = state(item);
        const price = item.retailPricePence;
        const selected = preview?.selections.find(s => s.offerId === item.id);
        return <tr key={item.id} data-priority={item.priority?'yes':'no'}>
          <td>
            <strong>{item.title}</strong>
            {item.reference && <small>Ref. {item.reference}</small>}
            {link ? <a className="ro-link" href={link.href} target="_blank" rel="noopener noreferrer" title={link.hostname}>{item.retailer} ↗︎</a> : <small>{item.retailer}</small>}
            <small>Checked {checkedAt(item.checkedAt)}</small>
          </td>
          <td data-label="Retailer price">
            <b>{formatPence(item.pricePence)}</b>
            <small>{discount(item.pricePence, item.rrpPence)}% off RRP</small>
            {item.priority && <span className="ro-flag">40%+ priority</span>}
          </td>
          <td data-label="RRP">{formatPence(item.rrpPence)}
            {item.rrpConflict && <small>Confirm conflicting RRP</small>}
            <details><summary>Evidence</summary>{item.rrpEvidence}</details>
          </td>
          <td data-label="MVW estimate">{price == null ? 'Unavailable' : formatPence(price)}
            {item.estimatedContributionPence!=null&&<small><b>{formatPence(item.estimatedContributionPence)}</b> contribution</small>}
            {price != null && price > 250000 && <small className="text-amber-900">{carriageReview(price).note}</small>}
            {price != null && <small>{price > item.rrpPence ? 'Above RRP' : `${discount(price, item.rrpPence)}% below RRP`}</small>}
          </td>
          <td data-label="Review"><span className="ro-tag" data-status={status}>{states[status]}</span>
            <small>{status === 'stale' ? 'Confirm availability and current prices.' : status === 'conflict'
              ? 'Check the manufacturer’s UK price for this reference.' : status === 'blocked'
              ? 'Margin and 15% saving need review.' : 'Confirm costs and image rights.'}</small>
            {preview && (selected ? <small>{selected.shown ? 'In preview' : 'Selected · Hidden'}</small> :
              item.passesMargin && (/\d/.test(item.reference || item.title)
                ? <button type="button" className="ro-link ro-select-preview"
                    disabled={busy} onClick={() => onSelect(item)}>Select for preview</button>
                : <small>Source reference required for preview.</small>))}
          </td>
        </tr>;
      })}</tbody>
    </table> : <div className="ro-empty">{offers.length
      ? <><p>No offers match your filters.</p><button className="ro-link" onClick={() => { setQuery(''); setRetailer(''); setPriorityOnly(false); setFilter('all'); setPage(0); }}>Clear filters</button></>
      : <><strong>No offers saved yet</strong><p>Choose a retailer above or import verified sale prices.</p></>}</div>}
    {filtered.length > pageSize && <div className="ro-row">
      <button className="ro-button" disabled={start === 0} onClick={() => setPage(start / pageSize - 1)}>Previous</button>
      <span>{start + 1}–{start + rows.length} of {filtered.length}</span>
      <button className="ro-button" disabled={start + pageSize >= filtered.length} onClick={() => setPage(start / pageSize + 1)}>Next</button>
    </div>}
  </section>;
}

export default function RetailOffers() {
  const [queue, setQueue] = useState<RetailQueue>();
  const [sourceId, setSourceId] = useState('');
  const [busy, setBusy] = useState<'load' | 'scan' | 'batch' | null>('load');
  const [editor, setEditor] = useState<Editor | null>(null);
  const [lead,setLead]=useState<Lead>();
  const [previewAction, setPreviewAction] = useState<PreviewAction | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const sources = queue?.sources ?? [];
  const connected = sources.filter(isConnected);
  const merchants=sources.filter(s=>s.id!=='manual'&&s.id!=='approved');
  const checked=merchants.filter(s=>s.checkedAt&&s.checked&&Date.now()-Date.parse(s.checkedAt)<86400000);
  const needingHelp=merchants.filter(s=>['Needs attention','Overdue','Import only'].includes(coverage(s)));
  const source = sources.find(s => s.id === sourceId) ?? connected[0] ?? sources[0];
  const requestId = useRef(0);
  const lastAutoAttempt = useRef(0);
  const stopBatch = useRef(false);

  function showResults(result: RetailQueue, action: 'load' | 'scan' | Editor) {
    setQueue(result); setError(''); setEditor(null); setLead(undefined);
    const scanned = result.sources.find(s => s.id === source?.id);
    const counts = result.summary;
    if (action === 'scan') {
      setNotice(scanned ? `${scanned.name} · ${sourceStatus(scanned)}` : 'Check source coverage below.');
      return;
    }
    const message = action === 'load' ? '' : action === 'manual' ? 'Offer saved for private review.' : 'Import complete.';
    setNotice(message && counts ? `${message} ${counts.checked} checked · ${counts.accepted} accepted · ${counts.skipped} skipped` : message);
  }

  async function scanAll(automatic=false) {
    const pending = (automatic ? connected.filter(s=>checkDue(s.checkedAt)) : [...connected])
      .sort((a,b)=>Number(b.id==='manual')-Number(a.id==='manual'));
    if (busy || !pending.length) return;
    stopBatch.current=false;
    lastAutoAttempt.current=Date.now();
    const id = ++requestId.current;
    setBusy('batch'); setError('');
    let checked = 0, accepted = 0;
    const incomplete: string[] = [];
    const failures: string[] = [];
    try {
      for (const [index, current] of pending.entries()) {
        if (stopBatch.current) { setNotice('Checks stopped. Completed results have been saved.');return; }
        if (id !== requestId.current || !hasToken()) return;
        setNotice(`Checking ${index + 1} of ${pending.length} · ${current.name}`);
        try {
          const next = await scanRetailOffers(current.id,automatic);
          if (id !== requestId.current) return;
          setQueue(next);
          const scanned = next.sources.find(entry => entry.id === current.id);
          if (!scanned || scanned.complete !== true || scanned.issue) incomplete.push(current.name);
          checked += scanned?.checked ?? next.summary?.checked ?? 0;
          accepted += scanned?.accepted ?? next.summary?.accepted ?? 0;
        } catch {
          failures.push(current.name);
        }
      }
      if (id !== requestId.current) return;
      const messages = [`${checked} checked · ${accepted} accepted across ${pending.length} connected sources.`];
      if (incomplete.length) messages.push(`Limited coverage on ${incomplete.length} checks. See Source coverage for details.`);
      setNotice(messages.join(' '));
      if (failures.length) setError(`Could not confirm results for ${failures.join(', ')}. Reload the queue before retrying.`);
    } finally {
      if (requestId.current === id) setBusy(null);
    }
  }

  async function refresh(scan?: string) {
    const id = ++requestId.current;
    setBusy(scan ? 'scan' : 'load'); setError(''); setNotice('');
    try {
      const result = await (scan ? scanRetailOffers(scan) : fetchRetailOffers());
      if (requestId.current === id) showResults(result, scan ? 'scan' : 'load');
    } catch (caught) {
      if (requestId.current === id) setError(errorText(caught));
    } finally {
      if (requestId.current === id) setBusy(null);
    }
  }
  useEffect(() => {
    void refresh();
    return () => { requestId.current++; };
  }, []);

  // Opening the private page checks overdue sources. Skip hidden tabs, the
  // import dialog and manual checks. Limit retries after a network failure.
  useEffect(()=>{
    if(!queue || editor || previewAction || busy) return;
    const run=()=>{
      if(!document.hidden && hasToken() && Date.now()-lastAutoAttempt.current>=15*60_000)
        void scanAll(true);
    };
    const first=window.setTimeout(run,500);
    const timer=window.setInterval(run,15*60_000);
    document.addEventListener('visibilitychange',run);
    return ()=>{
      window.clearTimeout(first);window.clearInterval(timer);
      document.removeEventListener('visibilitychange',run);
    };
  },[queue,editor,previewAction,busy]);

  return <div className="retail-offers">
    <div className="ro-wrap">
      <div className="ro-row">
        <Link className="ro-link" to="/admin/inventory">← Curation Queue</Link>
        <button type="button" disabled={!!busy} className="ro-link" onClick={() => refresh()}>Reload queue</button>
      </div>
      <header className="ro-row">
        <div><h1>New watch offers</h1>
          <p>New watches from UK retailers at least 15% below RRP. Offers of 40% or more appear first.</p>
        </div>
        <div className="ro-tools">
          <button type="button" className="ro-button" disabled={!!busy || !queue} onClick={() => setEditor('csv')}>Import CSV</button>
          <button type="button" className="ro-button ro-primary" disabled={!!busy || !queue} onClick={() => setEditor('manual')}>Add an offer</button>
        </div>
      </header>
      {busy === 'load' && <p role="status">Loading retailer offers…</p>}
      {error && <p className="ro-error" role="alert">{error}</p>}
      {queue && <>
        <section className="ro-panel">
          {source ? <>
            <div className="ro-row">
              <div>
                <div className="ro-tools"><h2>Retailer source</h2><RetailLink source={source} selected /><FindSale source={source} /></div>
                <p>{modes[source.mode ?? 'import']} · {checkedAt(source.checkedAt)}</p>
              </div>
              <div className="ro-tools">
                <select aria-label="Retailer source" value={source.id} disabled={!!busy}
                  onChange={event => { setSourceId(event.target.value); setNotice(''); }}>
                  {sources.map(s => <option key={s.id} value={s.id}>{s.name} · {modes[s.mode ?? 'import']}</option>)}
                </select>
                {isConnected(source) &&
                  <button type="button" className="ro-button ro-primary" disabled={!!busy}
                    onClick={() => refresh(source.id)}>{busy === 'scan' ? 'Scanning…' : 'Scan retailer'}</button>}
                {connected.length > 0 && <button type="button" className="ro-button" disabled={!!busy}
                  onClick={()=>scanAll()}>{busy === 'batch' ? 'Checking sources…' : 'Check connected sources'}</button>}
                {busy==='batch' && <button type="button" className="ro-link" onClick={()=>{stopBatch.current=true;}}>Stop after this check</button>}
              </div>
            </div>
            {(!notice && (source.issue || source.complete === false)) || !isConnected(source)
              ? <p className="ro-note">{sourceStatus(source)}</p> : null}
            <p>{queue.newPreview?'The preview checks for due scans in the background. ':''}This page also checks while open. Scans are due every 12 hours. Offers expire after 24 hours.</p>
            <details>
              <summary>Source coverage · {checked.length} of {merchants.length} retailers returned products · {needingHelp.length} need attention</summary>
              <p>Use each search link to find other sale pages. Check the RRP and stock on the product page before importing a result.</p>
              <div className="ro-scroll ro-coverage" tabIndex={0}><table>
                <thead><tr><th>Retailer</th><th>Method</th><th>Last check</th><th>Results</th><th>Search</th></tr></thead>
                <tbody>{sources.map(s => <tr key={s.id}><td><RetailLink source={s} /></td><td data-label="Method">{modes[s.mode ?? 'import']}
                  {s.programme && <small><a className="ro-link" href={s.programme} target="_blank" rel="noopener noreferrer">Partner programme ↗︎</a></small>}</td>
                  <td data-label="Last check">{checkedAt(s.checkedAt)}</td><td><strong>{coverage(s)}</strong><small>{sourceStatus(s)}</small>{isConnected(s)&&s.setup&&<small>{s.setup}</small>}</td><td><FindSale source={s} /></td></tr>)}</tbody>
              </table></div>
            </details>
          </> : <p>No connected sources yet. Use Import CSV or Add an offer to review a UK retailer.</p>}
          <p><strong>Private review only.</strong> Confirm availability, margin and permission to use photographs before listing. Offers never publish automatically.</p>
        </section>
        {notice && <p className="ro-note" role="status">{notice}</p>}
        {queue.newPreview && <section className="ro-panel" aria-labelledby="ro-new-preview">
          <div className="ro-row">
            <h2 id="ro-new-preview">New watch preview <span>{queue.newPreview.selections.length} selected</span></h2>
            {queue.newPreview.selections.some(s=>s.shown)&&<Link className="ro-link" to="/new">View New watches</Link>}
          </div>
          <p>Choose an offer marked “Meets target” to review its copy. Approved stock photographs appear in the preview. Ordering and publication stay disabled.</p>
          {queue.newPreview.selections.length > 0 && <details open={queue.newPreview.selections.length<=6}>
            <summary className="ro-link">Review selection · {queue.newPreview.selections.filter(s=>s.shown).length} visible · {queue.newPreview.selections.filter(s=>!s.shown).length} hidden</summary>
            <p>Choose “Selected product pages” to recheck supported models from F.Hinds, Chapelle, WATCHO, Rubicon, Francis &amp; Gaye and Watches of Switzerland. Other imports need a fresh manual check within 24 hours.</p>
            <ul className="ro-preview-list">
            {queue.newPreview.selections.map(selection => {
              const offer = queue.offers.find(item => item.id === selection.offerId);
              return <li key={selection.offerId}>
                <div className="ro-preview-copy">
                  <strong>{selection.brand} {selection.model}</strong>
                  <small>Ref. {selection.reference} · {selection.shown ? 'In preview' : 'Hidden · Recheck the source'}</small>
                  <p>{selection.note}</p>
                </div>
                <div className="ro-preview-actions">
                  {offer?.passesMargin && <button type="button" className="ro-link" disabled={!!busy}
                    onClick={() => setPreviewAction({ kind: 'select', offer, selected: selection })}>
                    {selection.shown ? 'Edit preview' : 'Review again'}
                  </button>}
                  <button type="button" className="ro-link" disabled={!!busy}
                    onClick={() => setPreviewAction({ kind: 'remove', selected: selection })}>Remove</button>
                </div>
              </li>;
            })}
          </ul></details>}
        </section>}
        <ResearchList sources={sources} busy={!!busy} open={r=>{setLead(r);setEditor('manual')}} />
        <OfferTable offers={queue.offers} preview={queue.newPreview} busy={!!busy}
          onSelect={offer => setPreviewAction({ kind: 'select', offer })} />
      </>}
      {queue?.newPreview && previewAction && <PreviewEditor action={previewAction}
        revision={queue.newPreview.revision} onClose={() => setPreviewAction(null)}
        onSave={result => {
          setQueue(result); setPreviewAction(null); setError('');
          setNotice(previewAction.kind === 'select' ? 'New watch preview saved.' : 'Watch removed from preview.');
        }} />}
      {editor && <OfferEditor mode={editor} seed={lead} retailers={sources.map(s => s.name)} onClose={() => {setEditor(null);setLead(undefined)}}
        onSave={result => showResults(result, editor)} />}
    </div>
  </div>;
}
