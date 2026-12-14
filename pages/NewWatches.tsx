import React, {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import {fetchNewWatches} from '../lib/api';
import {formatPence} from '../lib/cart-pricing';
import type { NewWatchListing } from '../server/retailers/types';
import { CollectionHeader, EmptyCollection, useCollectionFilter } from './CollectionHeader';

const searchable=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]/g,'');

function StockView({item,priority}:{item:NewWatchListing; priority:boolean}){
  const dialog=React.useRef<HTMLDialogElement>(null);
  const [failed,setFailed]=useState(false);
  const title=item.brand+' '+item.model+' · '+item.reference;
  if(!item.stockImage||failed) return null;
  return <>
    <button type="button" className="stock-photo" aria-label={'Enlarge '+title}
      onClick={()=>dialog.current?.showModal()}>
      <img src={item.stockImage} alt={title} loading={priority?'eager':'lazy'} decoding="async"
        referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>
      <span aria-hidden="true">+</span>
    </button>
    <dialog ref={dialog} className="stock-dialog" aria-label={title}
      onClick={e=>{if(e.target===dialog.currentTarget)dialog.current?.close();}}>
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
  const [items,setItems]=useState<NewWatchListing[]>([]);
  const [state,setState]=useState<'loading'|'error'|'ready'>('loading');
  const [attempt,setAttempt]=useState(0);

  useEffect(()=>{
    const controller=new AbortController();
    setState('loading');
    fetchNewWatches(controller.signal).then(watches=>{
      if(!controller.signal.aborted){setItems(watches);setState('ready');}
    }).catch(()=>{if(!controller.signal.aborted)setState('error');});
    return ()=>controller.abort();
  },[attempt]);

  const q=searchable(filters.query);
  const brands=[...new Set<string>(items.map(item=>item.brand))].sort((a,b)=>a.localeCompare(b,'en-GB'));
  const rows=items.filter(item=>(!filters.brand||filters.brand===item.brand)
    && searchable([item.brand,item.model,item.reference,item.note].join(' ')).includes(q));
  if(filters.sort!=='DEFAULT')rows.sort((a,b)=>filters.sort==='PRICE_ASC'?a.estimatePence-b.estimatePence:b.estimatePence-a.estimatePence);

  return <div className="bg-page pt-24">
    <CollectionHeader isNew filters={filters} count={rows.length} ready={state==='ready'} brands={brands}/>
    <section aria-label="New watch selection" className="max-w-7xl mx-auto px-6 pb-16">
      {state==='loading'?<p role="status" className="text-muted py-24">Loading watches…</p>
       :state==='error'?<div className="py-24" role="alert">
          <p className="text-muted">We couldn’t load the new watches.</p>
          <button className="mt-4 underline" onClick={()=>setAttempt(v=>v+1)}>Try again</button>
        </div>
       :!rows.length?<EmptyCollection isNew hasWatches={!!items.length} clear={filters.clearSearch}/>
       :<>
        <div className="new-index">
          <div className="new-caption"><span>Collection preview{rows.some(item=>item.stockImage)?' · Stock photographs':''}</span><span>Unavailable to order</span></div>
          <ol className={rows.some(item=>item.stockImage)?'new-gallery':undefined}>
            {rows.map((item,i)=><li key={item.brand+'-'+item.reference} className="new-entry">
              <StockView item={item} priority={i<3}/>
              <div className="new-identity">
                <p className="new-brand">{item.brand}</p>
                <h2 className="font-serif">{item.model}</h2>
                <p className="new-ref">Ref. {item.reference}</p>
              </div>
              <p className="new-note">{item.note}</p>
              <div className="new-price"><p>MVW estimate</p><strong>{formatPence(item.estimatePence)}</strong></div>
            </li>)}
          </ol>
        </div>
        <div className="mt-9 flex gap-5 flex-wrap items-center justify-between text-sm">
          <p className="text-muted">Estimates include UK delivery.</p>
          <Link className="underline underline-offset-4" to="/pre-owned">Explore pre-owned watches</Link>
        </div>
       </>}
    </section>
  </div>;
}
