import {useCatalogueRefresh} from '../lib/useCatalogueRefresh';
import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { AppStateItem } from '../lib/store';
import { fetchPublicItems } from '../lib/api';
import { Category, PublishState } from '../types';
import { canTestCheckout, formatPence, publicPrice } from '../lib/cart-pricing';
import { enquiryOnly } from '../lib/release-mode';
import { useNewCollection } from '../lib/new-collection.js';
import { storefrontPhotos } from '../lib/watch-photos';
import { watchMatcher } from '../lib/watch-presentation.js';
import { WatchPhoto } from './WatchPhoto';

import { CollectionHeader, EmptyCollection, useCollectionFilter } from './CollectionHeader';

const PublicStore: React.FC = () => {
  const filters=useCollectionFilter();
  const generation=useCatalogueRefresh();
  const {query,sort}=filters;
  const [items, setItems] = useState<AppStateItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const newCollection=useNewCollection();
  function retryCollection(){
    // Both enquiry tabs share one request. Recover the navigation and the
    // new-watch grid too, without retrying an unrelated trading API call.
    if(enquiryOnly && newCollection.state==='error')newCollection.retry();
    setRetry(value=>value+1);
  }

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setLoadError(false);
    fetchPublicItems()
      .then(value => { if (alive) setItems(value.filter(item => item.category === Category.WATCH &&
        (enquiryOnly ? storefrontPhotos(item).length>0 :
          item.publishStatus === PublishState.PUBLISHED || item.creamCover || item.espressoCover))); })
      .catch(() => { if (alive) setLoadError(true); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [retry,generation]);

  const filtered = useMemo(() => {
    const matches = watchMatcher(query);
    const base = items.filter(item => matches(item.titleBoutique, item.titleRaw, item.description));
    const sorted = [...base].sort((a, b) => {
      if (sort === 'PRICE_ASC' || sort === 'PRICE_DESC') {
        const left = publicPrice(a)?.retailPricePence;
        const right = publicPrice(b)?.retailPricePence;
        if (left === undefined || right === undefined) return left === right ? 0 : left === undefined ? 1 : -1;
        return sort === 'PRICE_ASC' ? left - right : right - left;
      }
      // NEWEST
      return String(b.lastSeenAt || '').localeCompare(String(a.lastSeenAt || ''));
    });
    return sorted;
  }, [items, query, sort]);

  // A deliberately small selection deserves a whole page. Keep the regular
  // grid when a shopper narrows a larger collection with search.
  if (!loading && !loadError && items.length === 1 && !query) {
    const watch = items[0];
    const title = watch.titleBoutique || watch.titleRaw;
    const price = publicPrice(watch);
    const summary = watch.description?.split(/\n\s*\n/)[0]?.trim();
    const path = `/item/${watch.id}`;
    return (
      <section className="bg-page max-w-6xl mx-auto px-6 pt-24 md:pt-32 pb-16">
        <div className="grid md:grid-cols-2 items-center gap-y-8 md:gap-x-14 lg:gap-x-24">
          <Link to={path} state={{collectionSearch:filters.search}} className="group block w-full max-w-md mx-auto">
            <WatchPhoto photo={storefrontPhotos(watch)[0]} alt={title} eager />
          </Link>
          <div className="max-w-md mx-auto w-full">
            <p className="text-[10px] tracking-[0.25em] uppercase text-muted">Pre-owned watches</p>
            <h1 className="mt-4 text-3xl lg:text-4xl leading-tight tracking-tight">{title}</h1>
            {summary && summary.length < 360 && <p className="mt-6 text-sm leading-relaxed text-muted">{summary}</p>}
            {!enquiryOnly && <div className="mt-7 pt-5 border-t border-line">
              <p className="text-xl">{price ? formatPence(price.retailPricePence) : 'Price unavailable'}</p>
              {!canTestCheckout(watch)
                ? <p className="mt-2 text-xs text-muted">Preview only · Unavailable to order</p>
                : price && <p className="mt-2 text-xs text-muted">UK delivery included · Test checkout only</p>}
            </div>}
            <Link to={path} state={{collectionSearch:filters.search}} className="mt-7 block text-center bg-black text-white text-xs uppercase tracking-widest px-5 py-4 hover:opacity-90">
              View watch and condition
            </Link>
            <Link to="/ordering" className="mt-5 inline-block text-sm underline underline-offset-4">{enquiryOnly?'Watch sourcing':'How ordering works'}</Link>
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className="bg-page min-h-screen pt-24">
      <CollectionHeader filters={filters} count={filtered.length} ready={!loading && !loadError}/>

      {/* Grid */}
      <section className="max-w-7xl mx-auto px-6 pb-20">
        {loading ? (
          <p className="py-24 text-muted" role="status">Loading watches…</p>
        ) : loadError ? (
          <div className="py-24" role="alert">
            <p className="text-muted">We couldn’t load the collection. Please try again.</p>
            <button onClick={retryCollection} className="mt-6 text-sm underline">Try again</button>
          </div>
        ) : filtered.length === 0 ? (
          <EmptyCollection hasWatches={!!items.length} clear={()=>filters.change('q','')}/>
        ) : (
          <div className={items.length === 2 ? 'max-w-4xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-12'
            : items.length === 3 ? 'grid grid-cols-1 md:grid-cols-3 gap-x-6 gap-y-12'
            : 'grid grid-cols-2 md:grid-cols-3 lg:grid-cols-3 gap-x-4 md:gap-x-8 gap-y-12'}>
            {filtered.map((item,index) => (
              <Link key={item.id} to={`/item/${item.id}`} state={{collectionSearch:filters.search}} className="group">
                <WatchPhoto photo={storefrontPhotos(item)[0]} alt={item.titleBoutique || item.titleRaw} eager={index<3} />
                <div className="mt-4">
                  <p className="text-[10px] uppercase tracking-[0.25em] text-muted">
                    {(item.titleBoutique || item.titleRaw || '').match(/^(Bell & Ross|\S+)/)?.[0] || 'Watch'}
                  </p>
                  <p className="mt-2 text-sm md:text-lg font-serif leading-snug">
                    {item.titleBoutique || item.titleRaw}
                  </p>
                  {enquiryOnly ? <p className="mt-3 text-xs text-muted">View photographs and condition →</p> : <>
                  <p className="mt-2 text-sm">{publicPrice(item) ? formatPence(publicPrice(item)!.retailPricePence) : 'Price unavailable'}</p>
                  {!canTestCheckout(item)
                    ? <p className="mt-1 text-xs text-muted">Preview only · Unavailable to order</p>
                    : publicPrice(item) && <p className="mt-1 text-xs text-muted">UK delivery included · Test checkout only</p>}
                  </>}
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

export default PublicStore;
