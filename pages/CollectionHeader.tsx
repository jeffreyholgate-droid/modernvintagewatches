import React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {useNewCollection} from '../lib/new-collection.js';
import {enquiryOnly} from '../lib/release-mode.js';

export function useCollectionFilter() {
  const [params,setParams]=useSearchParams();
  const order=enquiryOnly?null:params.get('sort');
  const sort=order==='PRICE_ASC'||order==='PRICE_DESC'?order:'DEFAULT';
  const query=(params.get('q')||'').slice(0,100);
  function change(key:string,value:string) {
    const next=new URLSearchParams(params);
    if(value && value!=='DEFAULT') next.set(key,value);
    else next.delete(key);
    setParams(next,{replace:true});
  }
  function clearSearch() {
    const next=new URLSearchParams(params);
    next.delete('q');
    next.delete('brand');
    setParams(next,{replace:true});
  }
  return {sort,query,brand:params.get('brand')||'',change,clearSearch,search:params.size?'?'+params.toString():''};
}

export function CollectionHeader({isNew=false,filters,count,ready,brands}:{
  brands?:string[];
  isNew?:boolean; filters:ReturnType<typeof useCollectionFilter>; count:number; ready:boolean;
}) {
  return <>
    <section className="max-w-7xl mx-auto px-6 pt-6 md:pt-10 pb-7 border-b border-line">
      <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-[11px] uppercase tracking-[0.23em] text-muted">Modern Vintage Watches</p>
          <h1 className="collection-title mt-2 text-3xl md:text-4xl tracking-tight">{isNew?'New watches':'Pre-owned watches'}</h1>
          <p className="mt-3 text-sm text-muted max-w-xl leading-relaxed">
            {enquiryOnly ? (isNew?'Explore the range by reference. Stock photographs illustrate each model. Enquire for availability and a current price.':
              'Explore the original photographs and condition notes. Each example guides our search for a similar watch on your behalf.') : isNew?'Explore selected references and stock photographs. Prices are estimates. Orders are closed.':
              'Compare each studio portrait with the original photograph. UK delivery is included in the estimate.'}
          </p>
        </div>
        <div className="w-full md:w-[360px] md:shrink-0">
          <label htmlFor="watch-search" className="text-[10px] uppercase tracking-widest text-muted">Search {isNew?'new':'pre-owned'} watches</label>
          <input id="watch-search" type="search" maxLength={100} value={filters.query}
            onChange={e=>filters.change('q',e.target.value)} placeholder="Brand, model, reference…"
            className="mt-2 w-full border border-line px-4 py-3 text-base sm:text-sm outline-none focus:border-black"/>
        </div>
      </div>
    </section>
    <div className="max-w-7xl mx-auto px-6 py-5 flex flex-wrap items-center justify-between gap-3">
      <p className="text-xs text-muted" aria-live="polite">{ready?count+' '+(count===1?'watch':'watches'):''}</p>
      <div className="flex flex-wrap items-center gap-3">
        {brands && (brands.length>1 || filters.brand) && <div className="flex items-center gap-3">
          <label htmlFor="watch-brand" className="text-[10px] uppercase tracking-widest text-muted">Brand</label>
          <select id="watch-brand" value={filters.brand} onChange={e=>filters.change('brand',e.target.value)}
            className="border border-line px-3 py-2 text-sm bg-white focus:border-black">
            <option value="">All brands</option>
            {filters.brand && !brands.includes(filters.brand) && <option value={filters.brand} disabled>Unavailable</option>}
            {brands.map(brand=><option value={brand} key={brand}>{brand}</option>)}
          </select>
        </div>}
        {!enquiryOnly && <div className="flex items-center gap-3">
          <label htmlFor="watch-sort" className="text-[10px] uppercase tracking-widest text-muted">Sort</label>
          <select id="watch-sort" value={filters.sort} onChange={e=>filters.change('sort',e.target.value)}
            className="border border-line px-3 py-2 text-sm bg-white focus:border-black">
            <option value="DEFAULT">{isNew?'Our selection':'Newest'}</option>
            <option value="PRICE_ASC">Price: Low → High</option>
            <option value="PRICE_DESC">Price: High → Low</option>
          </select>
        </div>}
      </div>
    </div>
  </>;
}

export function EmptyCollection({isNew=false,hasWatches,clear}:{isNew?:boolean;hasWatches:boolean;clear:()=>void}) {
  const {showNewLink}=useNewCollection();
  return <div className="collection-empty text-center px-6">
    <h2 className="text-2xl tracking-tight">{hasWatches ? 'No watches match your search.' : isNew?'We’re checking prices and availability.':'Our pre-owned selection is being prepared.'}</h2>
    {enquiryOnly && hasWatches && <Link to="/ordering?topic=help" className="mt-4 inline-flex min-h-11 items-center px-5 py-3 bg-[#172d29] hover:bg-[#284640] text-white text-sm font-medium">
      Ask us to find a watch
    </Link>}
    <p className="mt-4 flex gap-x-5 justify-center text-sm flex-wrap">
      {hasWatches&&<button type="button" onClick={clear} className="min-h-11 underline underline-offset-4">Clear search</button>}
      {isNew||showNewLink?<Link className="inline-flex items-center min-h-11 underline underline-offset-4" to={isNew?'/pre-owned':'/new'}>Explore {isNew?'pre-owned':'new'} watches</Link>
        :!hasWatches&&<Link className="inline-flex items-center min-h-11 underline underline-offset-4" to="/">Return home</Link>}
    </p>
  </div>;
}
