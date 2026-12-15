import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { fetchItem } from '../lib/api';
import { useCart } from '../lib/cart';
import { enquiryOnly } from '../lib/release-mode';
import { checkoutErrorMessage, checkoutNeedsPriceRefresh, hasCheckoutAttempt, requestCheckout, resumeExistingCheckout } from '../lib/checkout';
import { canTestCheckout, formatPence, publicPrice, quotedCartLine } from '../lib/cart-pricing';
import { storefrontPhotos, oakSourceUrl, type DisplayPhoto } from '../lib/watch-photos';
import WatchService from './WatchService.js';
import { WatchPhoto } from './WatchPhoto';

const PublicItem: React.FC = () => {
  const { id } = useParams();
  const location=useLocation();
  const filters=typeof location.state?.collectionSearch==='string' && location.state.collectionSearch.startsWith('?')
    ? location.state.collectionSearch : '';
  const cart = useCart();
  const [item, setItem] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [loadedId, setLoadedId] = useState<string | undefined>(undefined);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');

  useEffect(() => {
    let alive = true;
    setLoadedId(id);
    setLoading(true);
    setItem(null);
    setLoadError('');
    setCheckoutError('');
    (async () => {
      try {
        if (!id) return;
        const it = await fetchItem(id, false);
        if (alive) setItem(it);
      } catch (error: any) {
        if (alive) {
          setItem(null);
          if (error?.status !== 404) {
            setLoadError('We couldn’t load this watch right now. Please try again.');
          }
        }
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [id, attempt]);

  const title = useMemo(() => item?.titleBoutique || item?.titleRaw || 'Item', [item]);
  useEffect(()=>{if(item&&item.id===id)document.title=title+' | Modern Vintage Watches'},[item,id,title]);
  const photos = useMemo(() => storefrontPhotos(item), [item]);
  const viewOnly = enquiryOnly || !canTestCheckout(item);
  const pricing = publicPrice(item);

  const addToBag = () => {
    const line = quotedCartLine(item);
    if (line) cart.add(line);
  };

  const buyNow = async () => {
    if (viewOnly || !pricing || busy) return;
    setBusy(true);
    setCheckoutError('');
    try {
      window.location.href = await requestCheckout([{ id: item.id, qty: 1, expectedAmountPence: pricing.retailPricePence }]);
    } catch (error) {
      if (checkoutNeedsPriceRefresh(error)) {
        try { setItem(await fetchItem(item.id)); }
        catch { setLoadError('We couldn’t confirm the current price. Please try again.'); }
      }
      setCheckoutError(checkoutErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  // Hide a previous product immediately on navigation, before the effect runs.
  if (loading || loadedId !== id) {
    return (
      <div className="bg-page min-h-screen pt-28 flex items-center justify-center">
        <p className="text-xs uppercase tracking-widest text-muted">Loading…</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="bg-page min-h-screen pt-28 flex items-center justify-center">
        <div className="px-6 text-center">
          <p role="alert" className="text-muted">{loadError}</p>
          <button type="button" onClick={() => setAttempt(value => value + 1)} className="mt-6 text-sm underline">
            Try again
          </button>
          <Link to="/pre-owned" className="block mt-6 text-sm underline">Return to watches</Link>
        </div>
      </div>
    );
  }

  if (!item) {
    // The public API hides a reserved watch, even from the buyer who started checkout.
    // Resume only this tab’s existing single-item attempt, with no new price or purchase.
    const prior = id ? [{ id, qty: 1 }] : [];
    const canResume = !enquiryOnly && !!id && hasCheckoutAttempt(prior);
    const resume = async () => {
      if (!canResume || busy) return;
      setBusy(true);
      setCheckoutError('');
      try { window.location.href = await resumeExistingCheckout(prior); }
      catch (error) { setCheckoutError(checkoutErrorMessage(error)); }
      finally { setBusy(false); }
    };
    return (
      <div className="bg-page min-h-screen pt-28 flex items-center justify-center">
        <div className="px-6 text-center">
          {canResume ? <>
            <h1 className="font-serif text-3xl">Continue your test checkout</h1>
            <p className="mt-3 text-muted max-w-md">This watch is currently unavailable. Check your existing session to finish or view its payment status. Use test details only.</p>
            <button type="button" disabled={busy} onClick={resume}
              className="block mx-auto mt-6 bg-[#212722] text-white px-6 py-3 text-sm disabled:opacity-60">
              {busy ? 'Checking…' : 'Resume test checkout'}
            </button>
          </> : <p className="text-muted">This item isn’t available.</p>}
          {checkoutError && <p role="alert" className="mt-4 max-w-md text-sm">{checkoutError}</p>}
          <Link to="/pre-owned" className="inline-block mt-6 text-sm underline">Return to watches</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-page min-h-screen pt-24">
      <div className="max-w-7xl mx-auto px-6 py-10">
        <nav className="text-[10px] uppercase tracking-[0.25em] text-muted">
          <Link to={'/pre-owned'+filters} className="hover:text-black">Pre-owned watches</Link>
          <span className="mx-2">/</span>
          <span className="text-black">Watch details</span>
        </nav>

        <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-12">
          {/* Gallery */}
          <div key={item.id} className="lg:col-span-7">
            <WatchGallery photos={photos} title={title} />
          </div>

          {/* Details */}
          <div className="lg:col-span-5">
            <h1 className="text-3xl md:text-4xl tracking-tight">{title}</h1>
            {enquiryOnly ? <p className="mt-5 text-sm text-muted leading-relaxed">
              This is a photographed example. We’ll check the price and condition of a matching watch for you.
            </p> : <>
            <p className="mt-3 text-xl">{pricing ? formatPence(pricing.retailPricePence) : 'Price unavailable'}</p>
            {pricing ? <p className="mt-2 text-sm text-muted">UK delivery included</p>
              : <p className="mt-2 text-sm text-muted">We’re confirming the current price. Please try again shortly.</p>}

            {!viewOnly && <aside className="view-only mt-5">
              <strong>Test checkout only.</strong> No watch will be bought or dispatched. Use test details only.
              {' '}<Link className="underline" to="/ordering">How sourcing works</Link>
            </aside>}
            {viewOnly ? <p className="mt-6 text-sm text-muted">Preview listing · Available to view only</p> :
            <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                onClick={addToBag}
                disabled={!pricing || busy}
                className="w-full border border-black py-3 text-sm uppercase tracking-widest hover:bg-black hover:text-white transition disabled:opacity-50"
              >
                Add to bag
              </button>
              <button
                onClick={buyNow}
                disabled={busy || !pricing}
                className="w-full bg-black text-white py-3 text-sm uppercase tracking-widest hover:opacity-90 disabled:opacity-50"
              >
                {busy ? 'Starting checkout…' : 'Test checkout'}
              </button>
            </div>}

            {checkoutError ? <p role="alert" className="mt-4 text-sm text-red-700">{checkoutError}</p> : null}
            </>}

            <div className="mt-8 border-t border-line pt-8">
              <h2 className="text-xs uppercase tracking-[0.25em]">Details and condition</h2>
              <p className="mt-4 whitespace-pre-line text-sm text-muted leading-relaxed">
                {item.description ||
                  'Condition details are awaiting review.'}
              </p>
            </div>

            <p className="mt-3 text-xs text-muted leading-relaxed">{enquiryOnly ? 'Condition and accessories refer to the watch pictured and reflect the seller’s description.' : 'Condition and accessories are based on the seller’s listing. We check the watch in person before dispatch.'}</p>
            <WatchService model={title} />
          </div>
        </div>
      </div>
    </div>
  );
};

export default PublicItem;

function WatchGallery({ photos, title }: { photos: DisplayPhoto[]; title: string }) {
  const [index, setIndex] = useState(0);
  const [original, setOriginal] = useState(false);
  const activeIndex = Math.min(index, Math.max(0, photos.length - 1));
  const selected = photos[activeIndex];
  const originalUrl = selected?.oak || selected?.creamUrl || selected?.espressoUrl ? oakSourceUrl(selected.url) : selected?.url;
  return <>
    <WatchPhoto photo={original && originalUrl ? { url: originalUrl, tone: 'original', creamUrl: selected?.creamUrl, espressoUrl: selected?.espressoUrl } : selected}
      alt={photos.length > 1 ? `${title} · photo ${activeIndex + 1}` : title} eager originalView={original} />
    {photos.length > 1 && <div className="mt-3 flex flex-wrap gap-2" aria-label="Watch photos">
      {photos.map((photo, i) => <button key={photo.espressoUrl || photo.url} type="button" onClick={() => { setIndex(i); setOriginal(false); }}
        aria-label={`Show photo ${i + 1}`} aria-pressed={i === activeIndex}
        className={`w-16 shrink-0 border ${i === activeIndex ? 'border-black' : 'border-transparent'}`}>
        <WatchPhoto photo={photo} alt="" />
      </button>)}
    </div>}
    <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted">
      <p>{selected?.espressoUrl ? 'Dark leather studio portrait from the seller’s photograph.' :
        selected?.creamUrl ? 'Cream studio portrait from the seller’s photograph.' :
        selected?.oak ? 'Oak Study setting with the original watch photograph.' : 'Photos supplied by the source seller.'}</p>
      {selected && (selected.espressoUrl || selected.creamUrl || selected.oak || selected.mask || selected.tone !== 'original') &&
        <button type="button" onClick={() => setOriginal(value => !value)} className="underline">
          {original ? 'Show studio version' : 'Show original photo'}
        </button>}
      {originalUrl && <a href={originalUrl} target="_blank" rel="noopener noreferrer" className="underline">Open original photo</a>}
    </div>
  </>;
}
