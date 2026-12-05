import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { fetchMattePortraits, studioSavedPhoto } from '../lib/api';
import type { MattePortrait, PortraitStatus } from '../lib/matte-portraits';
import { oakSourceUrl } from '../lib/watch-photos';

const statusLabel: Record<PortraitStatus, string> = {
  ready: 'Proof ready', selected: 'Source only', 'needs-source': 'Needs a source photo',
  'source-changed': 'Source changed',
};
const order: Record<PortraitStatus, number> = { ready: 0, selected: 1, 'source-changed': 2, 'needs-source': 3 };

function PortraitPhoto({ src, label, alt }: { src: string; label: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  return <figure className="min-w-0">
    <figcaption className="mb-2 text-xs font-semibold uppercase tracking-wider">{label}</figcaption>
    {failed ? <p role="status" className="rounded border border-stone-300 p-5 text-sm">Photograph unavailable.</p> :
      <a href={src} target="_blank" rel="noopener noreferrer" aria-label={`Open ${label.toLowerCase()} at full size`}
        className="block overflow-hidden rounded border border-stone-300 bg-stone-100">
        <img src={src} alt={alt} onError={() => setFailed(true)} className="h-auto max-h-[72vh] w-full object-contain" />
      </a>}
  </figure>;
}

function Comparison({ watch }: { watch: MattePortrait }) {
  const [proofUrl, setProofUrl] = useState('');
  const [failed, setFailed] = useState(false);
  const { itemId, outputSha256 } = watch;
  useEffect(() => {
    if (!outputSha256) return;
    const controller = new AbortController();
    let objectUrl = '';
    studioSavedPhoto(`/api/studio?portrait=${encodeURIComponent(itemId)}&hash=${outputSha256}`, controller.signal)
      .then(blob => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setProofUrl(objectUrl);
      }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [itemId, outputSha256]);

  return <section aria-label="Watch portrait comparison" className="min-w-0">
    <h2 className="text-2xl font-serif leading-tight text-stone-900">{watch.title}</h2>
    <p className="mt-2 text-sm text-stone-600">{statusLabel[watch.status]}{watch.sourcePhotoIndex ? ` · Seller photo ${watch.sourcePhotoIndex}` : ''}</p>
    {watch.qualityNote && <p className="mt-3 text-sm leading-relaxed text-stone-700">{watch.qualityNote}</p>}
    {watch.sourceUrl && <div className="mt-5 grid grid-cols-1 items-start gap-4 md:grid-cols-2">
      <PortraitPhoto src={oakSourceUrl(watch.sourceUrl)} label="Seller original" alt={`Original photograph of ${watch.title}`} />
      {proofUrl ? <PortraitPhoto src={proofUrl} label="Lighting-matched cream" alt={`Cream portrait of ${watch.title} using the lighting measured in this photograph`} /> :
        <p role="status" className="text-sm text-stone-600 md:pt-6">{failed ? 'The proof could not be loaded. Refresh this page to retry.' :
          (outputSha256 ? 'Loading the private proof…' : 'This photograph is held for source review.')}</p>}
    </div>}
    <div className="mt-6 flex flex-wrap gap-x-5 gap-y-3 text-sm">
      <Link className="underline underline-offset-4" to={`/admin/studio?item=${itemId}${watch.sourcePhotoIndex ? `&photo=${watch.sourcePhotoIndex}` : ''}`}>Inspect source gallery</Link>
      {watch.published && <Link className="underline underline-offset-4" to={`/item/${itemId}`}>Open storefront listing</Link>}
    </div>
  </section>;
}

export default function MattePortraits() {
  const [params, setParams] = useSearchParams();
  const [watches, setWatches] = useState<MattePortrait[] | null>(null);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    fetchMattePortraits(controller.signal).then(({ portraits }) => {
      if (!controller.signal.aborted) setWatches(portraits.sort((a, b) => order[a.status] - order[b.status] ||
        Number(b.published) - Number(a.published) || a.title.localeCompare(b.title)));
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, []);

  const matches = watches?.filter(watch => watch.title.toLowerCase().includes(query.trim().toLowerCase())) ?? [];
  const current = matches.find(watch => watch.itemId === params.get('item')) ?? matches[0];
  return <div className="mx-auto max-w-screen-2xl px-5 py-8 sm:px-8 lg:py-12">
    <header className="border-b border-stone-300 pb-5">
      <h1 className="text-3xl font-serif tracking-tight sm:text-4xl">Cream lighting proofs</h1>
      <p className="mt-2 text-sm text-stone-600">{watches ?
        `${watches.filter(watch => watch.status === 'ready').length} private proofs · ${watches.length} watches in this trial` : 'Private photo review'}</p>
    </header>
    {error ? <p role="alert" className="mt-5">The portrait register could not be loaded. Refresh this page to retry.</p> :
      !watches ? <p role="status" className="mt-5">Loading watches…</p> :
      <div className="mt-6 grid items-start gap-7 lg:grid-cols-[minmax(220px,285px)_minmax(0,1fr)]">
        <aside className="min-w-0">
          <label className="block text-xs font-semibold uppercase tracking-wider" htmlFor="portrait-search">Find a watch</label>
          <input id="portrait-search" type="search" value={query} onChange={event => setQuery(event.target.value)}
            placeholder="Brand, model or reference" className="mt-2 w-full rounded border border-stone-300 bg-white px-3 py-2 text-sm" />
          <ul aria-label="Trial watches" className="mt-3 max-h-40 overflow-y-auto rounded border border-stone-300 bg-white lg:max-h-[63vh]">
            {matches.map(watch => <li key={watch.itemId} className="border-b border-stone-200 last:border-0">
              <button type="button" aria-current={current?.itemId === watch.itemId ? 'true' : undefined}
                className={`w-full px-3 py-2.5 text-left text-sm hover:bg-stone-100 ${current?.itemId === watch.itemId ? 'bg-stone-100 font-semibold' : ''}`}
                onClick={() => setParams({ item: watch.itemId }, { replace: true })}>
                {watch.title}<span className="mt-1 block text-xs font-normal text-stone-600">{statusLabel[watch.status]}</span>
              </button>
            </li>)}
            {!matches.length && <li className="p-3 text-sm text-stone-600">{watches.length ? 'No matching watches.' : 'No watches selected.'}</li>}
          </ul>
        </aside>
        {current && <div key={current.itemId}><Comparison watch={current} /></div>}
      </div>}
  </div>;
}
