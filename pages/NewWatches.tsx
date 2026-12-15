import WatchService from './WatchService.js';
import React, {useEffect, useState} from 'react';
import {Link,useParams,useLocation} from 'react-router-dom';
import {matchingModel,newPath} from '../lib/new-links.js';
import {useNewCollection} from '../lib/new-collection.js';
import {formatPence} from '../lib/cart-pricing.js';
import type { VisibleModel as NewWatchListing } from '../lib/new-collection.js';
import { enquiryOnly } from '../lib/release-mode.js';
import { CollectionHeader, EmptyCollection, useCollectionFilter } from './CollectionHeader.js';

const searchable=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]/g,'');

function StockView({item,priority}:{item:NewWatchListing; priority:boolean}){
  const dialog=React.useRef<HTMLDialogElement>(null);
  const [failed,setFailed]=useState<string>();
  const title=item.brand+' '+item.model+' · '+item.reference;
  if(!item.stockImage||failed===item.stockImage) return <div className="stock-photo text-sm text-muted">Photograph unavailable</div>;
  return <>
    <button type="button" className="stock-photo" aria-label={'Enlarge '+title}
      onClick={()=>dialog.current?.showModal()}>
      <img src={item.stockImage} alt={title} loading={priority?'eager':'lazy'} decoding="async"
        referrerPolicy="no-referrer" onError={()=>setFailed(item.stockImage)}/>
      <span aria-hidden="true">+</span>
    </button>
    <dialog ref={dialog} className="stock-dialog" aria-label={title}
      onClick={e=>{if(e.target===e.currentTarget)dialog.current?.close();}}>
      <div>
        <button type="button" aria-label="Close photograph" onClick={()=>dialog.current?.close()}>×</button>
        <img src={item.stockImage} alt={title} loading="lazy" referrerPolicy="no-referrer"/>
        <p className="font-serif">{item.brand} · {item.model}</p>
        <small>Ref. {item.reference} · Stock photograph</small>
      </div>
    </dialog>
  </>;
}

export default function NewWatches(){
  const filters=useCollectionFilter();
  const {items,state,available,retry}=useNewCollection();

  const {brand,code}=useParams();
  const location=useLocation();
  const from=typeof location.state?.collectionSearch==='string'&&location.state.collectionSearch.startsWith('?')?location.state.collectionSearch:'';
  const selected=matchingModel<NewWatchListing>(items,brand,code);
  useEffect(()=>{
    const title=selected?selected.brand+' '+selected.reference:state==='ready'&&!available?'Collection unavailable':'New watches';
    document.title=title+' | Modern Vintage Watches';
  },[selected,state,available]);
  if(!available)return <section className="reference-detail">
    <Link to="/pre-owned" className="journal-link">← Explore pre-owned watches</Link>
    {state==='loading'?<p role="status" className="py-12">Loading watches…</p>:
      state==='error'?<div role="alert" className="py-12"><p>We couldn’t check this collection.</p>
        <button type="button" className="mt-5 underline" onClick={retry}>Try again</button></div>:
      <h1 className="py-12">{brand&&code?'This reference is unavailable':'This collection is currently unavailable'}</h1>}
  </section>;
  if(brand&&code) return <section className="reference-detail">
    <Link to={'/new'+from} className="journal-link">← New watches</Link>
    {!selected?<div className="py-12"><h1>This reference is unavailable</h1><p>We’ve taken it out of the selection while pricing or availability needs checking.</p></div>:
     <div className="reference-body">
        <div key={selected.stockImage}>{selected.stockImage?<StockView item={selected} priority/>:<p>Photograph unavailable</p>}</div>
        <div><p className="eyebrow">{selected.brand}</p><h1>{selected.model}</h1>
        <p className="reference-note">{selected.note}</p>
        <dl>
          <div><dt>Reference</dt><dd>{selected.reference}</dd></div>
          <div><dt>Collection</dt><dd>New watches</dd></div>
          {!enquiryOnly && <>
            <div><dt>MVW estimate</dt><dd>{formatPence(selected.estimatePence)}</dd></div>
            <div><dt>UK delivery</dt><dd>Included in estimate</dd></div>
          </>}
        </dl>
        <aside className="view-only">{enquiryOnly ? 'This stock photograph illustrates the model. Please enquire for current availability and pricing.' : <><strong>For preview only.</strong> This stock photograph shows the model. We haven’t reserved an individual watch and we aren’t taking orders for this collection.</>}</aside>
        <WatchService model={selected.brand+' '+selected.model} reference={selected.reference} />
        <div className="mt-6 flex flex-wrap gap-6">
          <Link to={'/new?brand='+encodeURIComponent(selected.brand)} className="journal-link">Browse {selected.brand}</Link>
          <Link to="/ordering" className="journal-link">How sourcing works</Link>
        </div>
        </div>
     </div>}
  </section>;

  const q=searchable(filters.query);
  const brands=[...new Set<string>(items.map(item=>item.brand))].sort((a,b)=>a.localeCompare(b,'en-GB'));
  const rows=items.filter(item=>(!filters.brand||filters.brand===item.brand)
    && searchable([item.brand,item.model,item.reference,item.note].join(' ')).includes(q));
  if(filters.sort!=='DEFAULT')rows.sort((a,b)=>filters.sort==='PRICE_ASC'?a.estimatePence-b.estimatePence:b.estimatePence-a.estimatePence);

  return <div className="bg-page pt-24">
    <CollectionHeader isNew filters={filters} count={rows.length} ready={state==='ready'} brands={brands}/>
    <section aria-label="New watch selection" className="max-w-7xl mx-auto px-6 pb-16">
      {!rows.length?<EmptyCollection isNew hasWatches clear={filters.clearSearch}/>
       :<>
        <div className="new-index">
          <div className="new-caption"><span>{enquiryOnly?'Model guide':'Collection preview'}{rows.some(item=>item.stockImage)?' · Stock photographs':''}</span><span>{enquiryOnly?'By enquiry':'Unavailable to order'}</span></div>
          <ol className={rows.some(item=>item.stockImage)?'new-gallery':undefined}>
            {rows.map((item,i)=><li key={item.brand+'-'+item.reference} className="new-entry">
              <StockView item={item} priority={i<3}/>
              <div className="new-identity">
                <p className="new-brand">{item.brand}</p>
                <h2 className="font-serif"><Link to={newPath(item)} state={{collectionSearch:filters.search}}>{item.model}</Link></h2>
                <p className="new-ref">Ref. {item.reference}</p>
              </div>
              <p className="new-note">{item.note}</p>
              <Link to={newPath(item)} state={{collectionSearch:filters.search}} aria-label={'View ' + item.brand+' '+item.reference} className="journal-link">View details →</Link>
              {!enquiryOnly && <div className="new-price"><p>MVW estimate</p><strong>{formatPence(item.estimatePence)}</strong></div>}
            </li>)}
          </ol>
        </div>
        <div className="mt-9 flex gap-5 flex-wrap items-center justify-between text-sm">
          <p className="text-muted">{enquiryOnly?'Contact us for a current price.':'Estimates include UK delivery.'}</p>
          <Link className="underline underline-offset-4" to="/pre-owned">Explore pre-owned watches</Link>
        </div>
       </>}
    </section>
  </div>;
}
