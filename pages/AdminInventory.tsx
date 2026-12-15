
import { carriageReview } from '../lib/watch-shipping.js';
import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Link, useSearchParams } from 'react-router-dom';
import { globalStore, AppStateItem } from '../lib/store';
import { PublishState } from '../types';
import { checkPhotoSource, runCurate, patchItem, savePhotoSelection } from '../lib/api';
import { formatPence, publicPrice } from '../lib/cart-pricing';
import type { PricingQuote } from '../api/_lib/pricing';
import { displayWatchPhotos, oakSourceUrl, reviewedOakGallery, watchPhotoUrls, type WatchPhoto } from '../lib/watch-photos';
import { PhotoReview } from './PhotoReview';
import { WatchPhoto as PhotoTile } from './WatchPhoto';
import './inventory-photos.css';

type Selection = NonNullable<AppStateItem['photoSelection']>;
const decisions = { unreviewed: 'Needs review', suitable: 'Suitable', hold: 'Hold for photos' };

function selectedPhoto(item: AppStateItem) {
  const selection = item.photoSelection;
  return selection?.decision === 'suitable' && selection.sourceUrl &&
    watchPhotoUrls(item.imageUrls).includes(selection.sourceUrl) ? selection.sourceUrl : null;
}

function blockedByPhotos(item: AppStateItem) {
  return Boolean(item.photoSelection && !selectedPhoto(item));
}

function selectionError(error: unknown) {
  const code = error instanceof Error ? error.message : '';
  if (code === 'PHOTO_SELECTION_CHANGED') return 'The photographs or review changed. Reload the queue and check the latest photos.';
  if (code === 'PHOTO_SELECTION_INVALID') return 'Choose a current photograph or add a short reason for the hold.';
  if (code === 'PHOTO_SELECTION_REQUIRED') return 'Review the source photos and mark one suitable before continuing.';
}

const AdminInventory: React.FC = () => {
  const [items, setItems] = useState<AppStateItem[]>([]);
  const [processingState, setProcessingState] = useState<Record<string, string | null>>({});
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<{ item: AppStateItem; title: string; description: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [photoApproval, setPhotoApproval] = useState<WatchPhoto[] | null>(null);
  const [oakCover, setOakCover] = useState('');
  const [params, setParams] = useSearchParams();
  const scope = params.get('view');
  const view = scope === 'published' || scope === 'all' || scope === 'active' ? scope : 'candidates';
  const decision = params.get('photos');
  const selectionFilter = decision === 'hold' || decision === 'suitable' || decision === 'unreviewed' ? decision : 'all';
  const [checking, setChecking] = useState<AppStateItem | null>(null);
  const [notice, setNotice] = useState('');
  const inView = items.filter(item => view === 'all' || (view === 'active' && item.status === 'ACTIVE') || (view === 'published'
    ? item.publishStatus === PublishState.PUBLISHED
    : item.status === 'ACTIVE' && item.publishStatus !== PublishState.PUBLISHED));
  const visible = inView.filter(item => selectionFilter === 'all' || item.photoSelection?.decision === selectionFilter);
  useEffect(() => {
    const init = async () => {
      try { await globalStore.refresh({ admin: true }); }
      catch { setError('Inventory could not be loaded. Check the connection and try again.'); }
    };
    init();
    setItems(globalStore.getItems());
    return globalStore.subscribe(() => setItems(globalStore.getItems()));
  }, []);

  const handleExecuteWorkflow = async (item: AppStateItem) => {
    if (blockedByPhotos(item)) return;
    const id = item.id;
    try {
      setError(null);
      setProcessingState(prev => ({ ...prev, [id]: 'Generating draft…' }));
      await runCurate(id);
      await globalStore.refresh({ admin: true });

      setProcessingState(prev => ({ ...prev, [id]: null }));
    } catch (err) {
      setError(selectionError(err) || 'The draft could not be generated. Please try again.');
      setProcessingState(prev => ({ ...prev, [id]: null }));
    }
  };

  const handleWithdraw = (id: string) => {
    patchItem(id, { publishStatus: PublishState.UNPUBLISHED })
      .then(() => globalStore.refresh({ admin: true }))
      .catch(() => setError('The listing could not be withdrawn. Please try again.'));
  };

  function openReview(item: AppStateItem) {
    setError(null);
    setPhotoApproval(null);
    setOakCover(selectedPhoto(item) || item.photoReview?.[0]?.url || watchPhotoUrls(item.imageUrls)[0] || '');
    setReview({ item, title: item.titleBoutique || item.titleRaw, description: item.description || '' });
  }

  const reviewUrls = watchPhotoUrls(review?.item.imageUrls);
  const oakGallery = reviewedOakGallery(reviewUrls, review?.item.oakPhotoReview ?? [], oakCover);
  const oldGallery = review?.item.publishStatus === PublishState.PUBLISHED &&
    !review.item.photoReview?.some(photo => photo.oak);
  const differentCover = review?.item.photoSelection && photoApproval && photoApproval[0]?.url !== oakCover;
  const canPublish = Boolean(review && !blockedByPhotos(review.item) &&
    (oakGallery || oldGallery && photoApproval && !differentCover));

  const saveReview = async (publish: boolean) => {
    if (!review || !review.title.trim() || !review.description.trim()) return;
    if (publish && (review.item.status !== 'ACTIVE' || !canPublish)) return;
    setSaving(true);
    setError(null);
    try {
      await patchItem(review.item.id, {
        titleBoutique: review.title.trim(), description: review.description.trim(),
        publishStatus: publish ? PublishState.PUBLISHED : PublishState.DRAFT,
        ...(publish ? oakGallery ? { oakCoverUrl: oakCover } : { photoReview: photoApproval ?? undefined } : {}),
      });
      await globalStore.refresh({ admin: true });
      setReview(null);
    } catch (caught) {
      const code = caught instanceof Error ? caught.message : '';
      setError(selectionError(caught) || (code === 'OAK_STUDIO_REVIEW_REQUIRED'
        ? 'Approve every current source photograph in Oak Study before publishing.'
        : code === 'LISTING_COPY_REQUIRED'
          ? 'Add a reviewed title and a factual description before publishing.'
        : ['PHOTO_REVIEW_REQUIRED', 'LISTING_CHANGED'].includes(code)
        ? 'The source photos or availability changed. Refresh the inventory and review the current listing.'
        : 'Your changes could not be saved. The review is still open.'));
    } finally { setSaving(false); }
  };

  return (
    <div className="p-4 lg:p-8 space-y-6 bg-stone-100 min-h-screen">
      <div className="flex flex-wrap justify-between items-end gap-4">
        <div>
          <h1 className="text-2xl font-bold text-stone-900 uppercase tracking-tight">Curation Queue</h1>
          <p className="text-stone-600 text-sm">Check the original photographs before drafting a listing.</p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <Link to="/admin/retail" className="text-sm text-amber-900 underline underline-offset-4">New watch offers</Link>
          <label className="text-sm text-stone-700">Show
            <select value={view} onChange={event => setParams({ view: event.target.value, photos: selectionFilter }, { replace: true })}
              className="ml-2 border border-stone-300 bg-white p-2">
              <option value="candidates">Active candidates</option>
              <option value="active">All active watches</option>
              <option value="published">Published watches</option>
              <option value="all">All watches</option>
            </select>
          </label>
        </div>
      </div>

      {items.some(item => item.photoSelection) && <div className="inventory-photo-filters" role="group" aria-label="Filter by source photo review">
        {(['all', 'unreviewed', 'suitable', 'hold'] as const).map(key =>
          <button key={key} type="button" aria-pressed={selectionFilter === key}
            onClick={() => { setNotice(''); setParams({ view, photos: key }, { replace: true }); }}>
            {key === 'all' ? 'All decisions' : decisions[key]}
            <span>{key === 'all' ? inView.length : inView.filter(item => item.photoSelection?.decision === key).length}</span>
          </button>)}
      </div>}
      {notice && <p role="status" className="text-sm text-emerald-800">{notice}</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}

      <div className="inventory-table bg-white border border-stone-200 rounded-xl overflow-x-auto shadow-sm">
        <table className="min-w-full divide-y divide-stone-200">
          <thead className="bg-stone-50">
            <tr>
              <th className="px-6 py-3 text-left text-[10px] font-bold uppercase text-stone-400">Discovery</th>
              <th className="px-6 py-3 text-left text-[10px] font-bold uppercase text-stone-400">Boutique Identity</th>
              <th className="px-6 py-3 text-left text-[10px] font-bold uppercase text-stone-400">Score</th>
              <th className="px-6 py-3 text-left text-[10px] font-bold uppercase text-stone-400">Costs & retail price</th>
              <th className="px-6 py-3 text-right text-[10px] font-bold uppercase text-stone-400">Workflow</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-200 text-sm bg-white">
            {!visible.length && <tr><td colSpan={5} className="px-6 py-8 text-stone-500">No watches in this view.</td></tr>}
            {visible.map(item => {
              const urls = watchPhotoUrls(item.imageUrls);
              const cover = selectedPhoto(item);
              return <tr key={item.id} className="inventory-row hover:bg-stone-50 transition">
                <td className="px-6 py-4 max-w-xs">
                  {item.status === 'ACTIVE' && item.photoSelection ? <div className="inventory-photo-choice">
                    <button type="button" aria-haspopup="dialog" disabled={!!processingState[item.id]}
                      aria-label={`Review source photos for ${item.titleBoutique || item.titleRaw} · ${decisions[item.photoSelection.decision]}`}
                      onClick={() => { setError(null); setNotice(''); setChecking(item); }}>
                      <span className="inventory-photo-thumb">
                        {urls.length ? <img src={cover || urls[0]}
                          alt="" loading="lazy" referrerPolicy="no-referrer" /> : 'No photo'}
                      </span>
                      <span><span className="inventory-photo-status" data-status={item.photoSelection.decision}>
                        {decisions[item.photoSelection.decision]}</span>
                        <span className="inventory-review-link">Review source photos</span>
                      </span>
                    </button>
                    {item.photoSelection.note && <p>{item.photoSelection.note}</p>}
                  </div> : <div className="mb-2 w-16">
                      <PhotoTile photo={displayWatchPhotos(item.imageUrls, item.photoReview)[0]} alt="" />
                    </div>}
                  <div className="text-[11px] font-medium text-stone-400 italic line-clamp-1">"{item.titleRaw}"</div>
                  <div className="text-[9px] text-amber-600 font-bold uppercase tracking-widest mt-1">{item.sellerName}</div>
                  <div className="text-[10px] text-stone-500 mt-1">Source status: {item.status}</div>
                  {item.status === 'ACTIVE' && <Link to={studioListing(item.id, cover ? urls.indexOf(cover) : undefined)}
                    className="text-xs text-amber-800 underline">
                    Oak Study · {item.oakPhotoReview?.length ?? 0} of {urls.length} approved
                  </Link>}
                </td>
                <td className="px-6 py-4" data-heading="Listing">
                  {item.titleBoutique ? (
                    <div className="space-y-1">
                      <div className="font-bold text-stone-900">{item.titleBoutique}</div>
                      <div className="flex space-x-2">
                        <span className="text-[9px] border border-stone-200 px-1 rounded uppercase font-bold">
                          {item.publishStatus === PublishState.PUBLISHED
                            ? blockedByPhotos(item) ? 'Hidden pending photo review' : 'Published'
                            : 'Draft — review needed'}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="text-stone-500 italic text-[11px]">Awaiting draft</div>
                  )}
                </td>
                <td className="px-6 py-4" data-heading="Score">
                   <span className="font-mono font-bold text-amber-600">{item.score > 0 ? item.score : 'Not scored'}</span>
                </td>
                <td className="px-6 py-4 text-stone-900"><InventoryPricing item={item} /></td>
                <td className="px-6 py-4 text-right">
                  {item.publishStatus !== PublishState.PUBLISHED ? (
                    <div className="flex flex-col items-end gap-2">
                      <button
                        onClick={() => openReview(item)}
                        disabled={!!processingState[item.id]}
                        className="border border-stone-900 px-4 py-2 rounded text-[10px] font-bold uppercase tracking-widest disabled:opacity-50"
                      >{item.status !== 'ACTIVE' || blockedByPhotos(item) ? 'Review listing' : item.titleBoutique && item.description ? 'Review & publish' : 'Write & review listing'}</button>
                    <button 
                      onClick={() => handleExecuteWorkflow(item)}
                      disabled={!!processingState[item.id] || blockedByPhotos(item)}
                      className="bg-stone-900 text-white px-4 py-2 rounded text-[10px] font-bold uppercase tracking-widest hover:bg-amber-600 transition shadow-md disabled:opacity-50 min-w-[140px]"
                    >
                      {processingState[item.id] || (item.titleBoutique ? 'Regenerate draft' : 'Generate draft')}
                    </button>
                    {blockedByPhotos(item) && <p className="text-xs text-amber-900">Choose a suitable source photo first.</p>}
                    </div>
                  ) : (
                    <div className="flex flex-col items-end gap-2">
                    <button type="button" onClick={() => openReview(item)}
                      className="border border-stone-900 px-4 py-2 rounded text-[10px] font-bold uppercase tracking-widest">
                      Review photos
                    </button>
                    <button 
                      onClick={() => handleWithdraw(item.id)}
                      className="text-stone-600 hover:text-red-600 text-[10px] font-bold uppercase tracking-widest transition"
                    >
                      Withdraw
                    </button>
                    </div>
                  )}
                </td>
              </tr>;
            })}
          </tbody>
        </table>
      </div>

      {checking && checking.photoSelection && createPortal(<SourcePhotoReview item={checking} selection={checking.photoSelection}
        close={() => setChecking(null)} saved={async decision => {
          setChecking(null);
          setNotice(`${checking.titleBoutique || checking.titleRaw} · ${decisions[decision]}${
            decision === 'hold' ? ' · Hidden from the shop' : ''}`);
          try { await globalStore.refresh({ admin: true }); }
          catch { setError('The decision was saved. Reload the queue to see the updated inventory.'); }
        }} />, document.body)}
      {review && (
        <div role="dialog" aria-modal="true" aria-labelledby="review-title" className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white p-6 rounded-xl w-full max-w-3xl max-h-[90vh] overflow-y-auto space-y-4">
            <h2 id="review-title" className="text-xl font-semibold">Review listing</h2>
            <p className="text-sm text-stone-600">Bring the watch’s overlooked features forward using verified details. Check the title, condition, reference and any claims against the seller’s listing.</p>
            {review.item.status !== 'ACTIVE' && <p className="text-sm text-amber-800">This source listing is not active. You can save a draft, but it cannot be published.</p>}
            {blockedByPhotos(review.item) && <p className="text-sm text-amber-900">Review the source photos in the queue and mark a suitable cover before publishing.</p>}
            <a href={review.item.url} target="_blank" rel="noopener noreferrer" className="text-sm underline">Open source listing</a>
            <div className="border border-stone-200 p-4"><InventoryPricing item={review.item} /></div>
            {review.item.status === 'ACTIVE' && <fieldset className="border border-stone-200 p-4 space-y-2">
              <legend className="px-1 font-medium">Oak Study gallery</legend>
              <p className="text-sm text-stone-600">{oakGallery
                ? review.item.photoSelection ? 'Every source photograph is approved.' : 'Every source photograph is approved. Choose the cover before publishing.'
                : reviewUrls.length
                  ? 'Open each photo in Oak Study. Check the watch’s wear, mask edges and contact shadows before approving it.'
                  : 'This listing has no source photographs and cannot be published.'}</p>
              <div className="flex flex-wrap gap-3">
                {reviewUrls.map((url, index) => <Link key={url} to={studioListing(review.item.id, index)}
                  className="text-sm underline">Photo {index + 1}{review.item.oakPhotoReview?.some(photo => photo.url === url) ? ' · approved' : ' · pending'}</Link>)}
              </div>
              {review.item.photoSelection && selectedPhoto(review.item) &&
                <p className="text-sm">Photo {reviewUrls.indexOf(oakCover) + 1} is the selected cover. To change it, review the source photos again in the queue.</p>}
              {oakGallery && !review.item.photoSelection && <label className="block text-sm">Cover photo
                <select value={oakCover} onChange={event => setOakCover(event.target.value)}
                  className="ml-2 border border-stone-300 bg-white p-1">
                  {reviewUrls.map((url, index) => <option key={url} value={url}>Photo {index + 1}</option>)}
                </select>
              </label>}
            </fieldset>}
            {oldGallery && !oakGallery && <PhotoReview photos={displayWatchPhotos(review.item.imageUrls, review.item.photoReview)
              .sort((a, b) => review.item.photoSelection ? Number(b.url === oakCover) - Number(a.url === oakCover) : 0)}
              onApproval={setPhotoApproval} disabled={saving} />}
            {differentCover && !blockedByPhotos(review.item) && <p role="alert" className="text-sm text-amber-900">
              Use the selected cover, or review the source photos again in the queue to change it.
            </p>}
            <label className="block text-sm">Title
              <input value={review.title} onChange={e => setReview({ ...review, title: e.target.value })} className="block w-full border border-stone-300 p-2 mt-1" />
            </label>
            <label className="block text-sm">Description
              <textarea value={review.description} onChange={e => setReview({ ...review, description: e.target.value })} rows={10} className="block w-full border border-stone-300 p-2 mt-1" />
            </label>
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            <div className="flex flex-wrap gap-3">
              {review.item.status === 'ACTIVE' && <button disabled={saving || !canPublish || !review.title.trim() || !review.description.trim()} onClick={() => saveReview(true)} className="bg-stone-900 text-white px-4 py-2 rounded disabled:opacity-50">
                {review.item.publishStatus === PublishState.PUBLISHED ? 'Save reviewed listing' : 'Publish reviewed listing'}
              </button>}
              {review.item.publishStatus !== PublishState.PUBLISHED && <button disabled={saving || !review.title.trim() || !review.description.trim()} onClick={() => saveReview(false)} className="border border-stone-300 px-4 py-2 rounded disabled:opacity-50">Save draft</button>}
              <button disabled={saving} onClick={() => setReview(null)} className="px-4 py-2">Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function studioListing(id: string, index?: number) {
  const params = new URLSearchParams({ item: id });
  if (index !== undefined) params.set('photo', String(index + 1));
  return '/admin/studio?' + params;
}

const qualityChecks = [
  'The watch faces the camera and the dial details are legible.',
  'The crown and case edges are visible without obstructive glare.',
  'The photograph shows the actual watch and its wear faithfully.',
];

type SourceCheck = Awaited<ReturnType<typeof checkPhotoSource>>;

function sourceCheckMessage(result: SourceCheck) {
  if (result.status === 'current') return 'Available on eBay. The listing matches this import.';
  if (result.status === 'unavailable') return 'Unavailable on eBay. Hold this watch and refresh inventory.';
  if (result.status === 'changed') {
    const detail = result.photosChanged && result.priceChanged ? 'The photos and price have changed.'
      : result.photosChanged ? 'The photos have changed.' : result.priceChanged ? 'The price has changed.'
      : 'The listing has changed.';
    return detail + ' Refresh inventory before selecting a cover.';
  }
  return 'Could not verify the listing. Try again or inspect it on eBay.';
}

function SourcePhotoReview({ item, selection, close, saved }: {
  item: AppStateItem;
  selection: Selection;
  close: () => void;
  saved: (decision: 'suitable' | 'hold') => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const urls = watchPhotoUrls(item.imageUrls);
  const [index, setIndex] = useState(Math.max(0, urls.indexOf(selection.sourceUrl ?? '')));
  const [loaded, setLoaded] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [checks, setChecks] = useState(() => qualityChecks.map(() => false));
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const [checkingSource, setCheckingSource] = useState(false);
  const [sourceCheck, setSourceCheck] = useState<SourceCheck | null>(null);
  const chosen = urls[index];
  const original = chosen && oakSourceUrl(chosen);
  const canChoose = !!original && loaded === 'ready' && checks.every(Boolean) && !checkingSource &&
    sourceCheck?.status !== 'unavailable' && sourceCheck?.status !== 'changed';
  const name = item.titleBoutique || item.titleRaw;

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  useEffect(() => {
    const tray = strip.current;
    const thumb = tray?.children[index] as HTMLElement | undefined;
    if (tray && thumb) {
      tray.scrollLeft = thumb.offsetLeft - (tray.clientWidth - thumb.offsetWidth) / 2;
    }
  }, [index]);

  function choose(next: number) {
    if (saving || next === index) return;
    setIndex(next);
    setLoaded('loading');
    setChecks(qualityChecks.map(() => false));
    if (!stale) setError('');
  }

  async function checkListing() {
    if (checkingSource || stale || saving) return;
    setCheckingSource(true);
    try { setSourceCheck(await checkPhotoSource(item.id)); }
    catch { setSourceCheck({ status: 'unknown', checkedAt: '' }); }
    finally { setCheckingSource(false); }
  }

  async function decide(decision: 'suitable' | 'hold') {
    if (saving || stale || (decision === 'suitable' ? !canChoose : !note.trim())) return;
    setSaving(true);
    setError('');
    try {
      await savePhotoSelection(item.id, {
        decision, note: note.trim() || (chosen === selection.sourceUrl && selection.decision === decision ? selection.note : ''),
        version: selection.version, sourceUrl: chosen || null,
      });
      await saved(decision);
    } catch (caught) {
      setError(selectionError(caught) || 'Could not save the decision. Your review is still open.');
      if (caught instanceof Error && caught.message === 'PHOTO_SELECTION_CHANGED') {
        setStale(true);
        try {
          await globalStore.refresh({ admin: true });
          setError('The photos or decision changed. The queue has been refreshed. Reopen this review to see the latest details.');
        } catch {
          setError('The photos or decision changed. Reload the queue to check the latest details.');
        }
      }
      setSaving(false);
    }
  }

  return <dialog ref={dialog} aria-labelledby="source-review-title" className="inventory-photo-review"
    onCancel={event => { event.preventDefault(); if (!saving) close(); }}>
    <div className="inventory-review-head">
      <div>
        <p>Source photo review</p>
        <h2 id="source-review-title">{name}</h2>
      </div>
      <button type="button" aria-label="Close source photo review" onClick={close} disabled={saving}>×</button>
    </div>
    <div className="inventory-review-body">
      <div className="inventory-photo-viewer">
        <div className="inventory-original">
          {!original ? <p>No photographs are available. Record a reason to hold this watch.</p> :
            loaded === 'failed' ? <p role="alert">The full-size photograph could not be loaded. Check another photo or hold this watch.</p> :
              <img key={original} src={original} referrerPolicy="no-referrer" alt={`${name} · Source photograph ${index + 1}`}
                onLoad={() => setLoaded('ready')} onError={() => setLoaded('failed')} />}
        </div>
        {original && <>
          <div className="inventory-photo-tools">
            <span aria-live="polite">Photo {index + 1} of {urls.length}</span>
            <a href={original} target="_blank" rel="noopener noreferrer">Open full size ↗</a>
            <Link to={studioListing(item.id, index)} target="_blank" rel="noopener noreferrer">Open in studio ↗</Link>
          </div>
          <div className="inventory-source-controls">
            <button type="button" aria-label="Previous photo" disabled={saving || index === 0}
              onClick={() => choose(index - 1)}>‹</button>
            <div className="inventory-source-strip" ref={strip} role="group" aria-label="Source photographs">
              {urls.map((url, i) => <button key={url} type="button" onClick={() => choose(i)} disabled={saving}
                aria-label={`Select photo ${i + 1}`} aria-pressed={i === index}>
                <img loading="lazy" src={url} alt="" referrerPolicy="no-referrer" />
                <span>{i + 1}</span>
              </button>)}
            </div>
            <button type="button" aria-label="Next photo" disabled={saving || index === urls.length - 1}
              onClick={() => choose(index + 1)}>›</button>
          </div>
        </>}
      </div>
      <div className="inventory-photo-form">
        <div>
          <div className="inventory-source-check">
            <span className="inventory-photo-status" data-status={selection.decision}>
              {decisions[selection.decision]}{selection.sourceUrl && ` · Photo ${urls.indexOf(selection.sourceUrl) + 1}`}
            </span>
            <button type="button" disabled={saving || stale || checkingSource} onClick={checkListing}>
              {checkingSource ? 'Checking eBay…' : 'Check eBay listing'}
            </button>
          </div>
          <p role="status" data-check={sourceCheck?.status}>
            {!checkingSource && sourceCheck && sourceCheckMessage(sourceCheck)}
          </p>
          {selection.note && <p className="mt-2 break-words">{selection.note}</p>}
        </div>
        <fieldset disabled={saving || stale || !chosen || loaded !== 'ready'}>
          <legend>Is this a suitable cover?</legend>
          {qualityChecks.map((label, i) => <label key={label}>
            <input type="checkbox" checked={checks[i]} onChange={e => {
              const value = e.currentTarget.checked;
              setChecks(prev => prev.map((flag, ix) => ix === i ? value : flag));
            }} />
            <span>{label}</span>
          </label>)}
        </fieldset>
        <label className="inventory-note">Review note
          <textarea rows={3} maxLength={240} value={note} disabled={saving || stale}
            onChange={event => setNote(event.target.value)} placeholder="e.g. Request a sharper front view with the crown visible." />
          <span>Required for a hold · {note.length}/240</span>
        </label>
        <p>{item.publishStatus === PublishState.PUBLISHED
          ? 'A hold hides the watch immediately. Changing the source photo may also hide it until a matching cover is approved.'
          : 'A suitable photo lets you draft a listing. Publishing still requires approval. A hold keeps the watch off the shop.'}</p>
        {error && <p role="alert">{error}</p>}
        <div className="inventory-photo-actions">
          <button type="button" disabled={saving || stale || !canChoose} onClick={() => decide('suitable')}>Mark suitable</button>
          <button type="button" disabled={saving || stale || !note.trim()} onClick={() => decide('hold')}>Hold for photos</button>
        </div>
        {saving && <span role="status">Saving photo review…</span>}
      </div>
    </div>
  </dialog>;
}

const InventoryPricing: React.FC<{ item: AppStateItem }> = ({ item }) => {
  const pricing = (item as AppStateItem & { pricing?: PricingQuote | null }).pricing;
  const cost = (value: number) => Number.isFinite(value) ? formatPence(Math.round(value * 100)) : 'Unavailable';
  return <div className="space-y-1 text-xs min-w-[210px]">
    <p>Source item: {cost(item.priceGbp)}</p>
    <p>Source postage: {cost(item.shippingGbp)}</p>
    {publicPrice(item) && pricing ? <>
      <p>Delivery allowance: {formatPence(pricing.deliveryAllowancePence)}</p>
      <p>Target gross margin: {(pricing.marginBps / 100).toFixed(2)}%</p>
      <p className="font-semibold text-sm">Retail: {formatPence(pricing.retailPricePence)}</p>
      <p>UK delivery included</p>
      <p className="text-amber-900 max-w-xs">{carriageReview(pricing.retailPricePence).note}</p>
      <p>Estimated payment fee: {formatPence(pricing.estimatedFeePence)}</p>
      <p>Est. contribution after fee: {formatPence(pricing.estimatedContributionPence)}</p>
      <p className="text-[10px] text-stone-500">Fee allowance only; no customer surcharge. Other business costs are not deducted.</p>
    </> : <p className="text-amber-800">Retail price unavailable — review source costs and pricing settings.</p>}
  </div>;
};

export default AdminInventory;
