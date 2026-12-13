import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchCoverProofs, type CoverProof } from '../lib/api';
import { oakSourceUrl } from '../lib/watch-photos';
import './cover-proofs.css';

const views = { espresso: 'Espresso', previous: 'Previous', cream: 'Cream', source: 'Original' };
type View = keyof typeof views;
const unavailable = {
  'source-changed': 'The selected photograph has changed. Choose a current source in the studio.',
  held: 'This watch needs further review in the studio.',
  rejected: 'The espresso proof was rejected. Choose a source to try again.',
  ready: 'This photograph is unavailable.',
};

function photoUrl(watch: CoverProof, view: View) {
  if (view === 'espresso') return watch.status === 'ready' ? watch.proofUrl : null;
  if (view === 'previous') return watch.previousUrl ?? null;
  if (view === 'cream') return watch.creamUrl;
  return watch.sourceUrl && oakSourceUrl(watch.sourceUrl);
}

function StudioLink({ watch }: { watch: CoverProof }) {
  const ready = !!photoUrl(watch, 'espresso');
  const query = new URLSearchParams({ item: watch.itemId });
  if (ready) query.set('espressoProof', '1');
  return <Link to={`/admin/studio?${query}`} className="cover-proof-link">
    {ready ? (watch.qualityHold ? 'Inspect in studio' : 'Review in studio') : 'Open photo studio'} <span aria-hidden="true">↗</span>
  </Link>;
}

function ViewSwitch({ view, change, watch, showPrevious = !!watch?.previousUrl }: {
  view: View; change: (next: View) => void; watch?: CoverProof; showPrevious?: boolean;
}) {
  return <div className="cover-proof-switch" role="group" aria-label={watch ? 'View this watch' : 'View all watches'}>
    {(Object.keys(views) as View[]).map(key => key === 'previous' && !showPrevious ? null : <button key={key} type="button"
      aria-pressed={view === key} disabled={!!watch && !photoUrl(watch, key)}
      onClick={() => change(key)}>{views[key]}</button>)}
  </div>;
}

function ProofTitle({ watch, id }: { watch: CoverProof; id?: string }) {
  return <h2 id={id}>{watch.title}
    {watch.qualityHold && <span className="cover-proof-hold">Inspection only</span>}
  </h2>;
}

function Inspector({ watch, initial, close, reload }: {
  watch: CoverProof; initial: View; close: () => void; reload: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const focus = useRef({ x: .5, y: .5 });
  const [view, setView] = useState(initial);
  const [zoom, setZoom] = useState(false);
  const [failed, setFailed] = useState(false);
  const src = photoUrl(watch, view);

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  useLayoutEffect(() => {
    const frame = stage.current;
    if (frame && zoom) {
      frame.scrollLeft = focus.current.x * frame.scrollWidth - frame.clientWidth / 2;
      frame.scrollTop = focus.current.y * frame.scrollHeight - frame.clientHeight / 2;
      frame.focus({ preventScroll: true });
    }
  }, [zoom]);

  return <dialog ref={dialog} aria-labelledby="proof-viewer-title" className="cover-proof-dialog"
    onCancel={close} onClick={event => { if (event.target === dialog.current) close(); }}>
    <div className="cover-proof-inspector">
      <div className="cover-proof-toolbar">
        <ProofTitle watch={watch} id="proof-viewer-title" />
        <button type="button" className="cover-proof-close" onClick={close} aria-label="Close photograph">×</button>
      </div>
      <div ref={stage} tabIndex={0} role="region" aria-label={zoom ? 'Full-size photograph, scroll to inspect' : 'Fitted photograph'}
        className={`cover-proof-stage${zoom ? ' is-zoomed' : ''}`}>
        {failed || !src ? <p role="alert">This image could not be loaded. <button type="button" onClick={reload}>Reload proofs</button></p> :
          <img key={src} src={src} alt={`${watch.title} · ${views[view]}`} draggable={false}
            referrerPolicy="no-referrer" onError={() => setFailed(true)}
            onClick={event => {
              const box = event.currentTarget.getBoundingClientRect();
              focus.current = { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height };
              setZoom(!zoom);
            }} />}
      </div>
      <div className="cover-proof-toolbar">
        <ViewSwitch view={view} watch={watch} change={value => { setFailed(false); setZoom(false); setView(value); }} />
        <button type="button" className="cover-proof-zoom" disabled={failed} aria-pressed={zoom}
          onClick={() => { focus.current = { x: .5, y: .5 }; setZoom(!zoom); }}>
          {zoom ? 'Fit to screen' : 'View at 100%'}
        </button>
        <StudioLink watch={watch} />
      </div>
    </div>
  </dialog>;
}

export default function CoverProofs() {
  const [proofs, setProofs] = useState<CoverProof[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<View>('espresso');
  const [selected, setSelected] = useState<CoverProof | null>(null);
  const [broken, setBroken] = useState<Set<string>>(new Set());

  useEffect(() => {
    const controller = new AbortController();
    fetchCoverProofs(controller.signal).then(({ proofs }) => {
      if (!Array.isArray(proofs)) throw Error('Invalid proof list');
      if (!controller.signal.aborted) {
        if (!proofs.some(watch => watch.previousUrl)) setView(current => current === 'previous' ? 'espresso' : current);
        setProofs(proofs);
      }
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [attempt]);

  function reload() {
    setSelected(null);
    setFailed(false);
    setBroken(new Set());
    setProofs(null);
    setAttempt(value => value + 1);
  }

  const ready = proofs?.filter(watch => photoUrl(watch, 'espresso') && !watch.qualityHold).length ?? 0;
  const inspectionOnly = proofs?.filter(watch => photoUrl(watch, 'espresso') && watch.qualityHold).length ?? 0;
  return <div className="cover-proofs">
    <header className="cover-proof-toolbar">
      <div>
        <h1>Cover proofs</h1>
        {proofs && proofs.length > 0 && <p>
          {ready} of {proofs.length} espresso proofs ready for review
          {inspectionOnly > 0 && ` · ${inspectionOnly} inspection only`}
        </p>}
      </div>
      {!!proofs?.length && <ViewSwitch view={view} change={setView} showPrevious={proofs.some(watch => watch.previousUrl)} />}
    </header>
    {failed ? <p className="cover-proof-message" role="alert">
      The private proofs could not be loaded. <button onClick={reload}>Try again</button>
    </p> : !proofs ? <p className="cover-proof-message" role="status">Loading private proofs…</p> :
      !proofs.length ? <p className="cover-proof-message">There are no covers to review. <Link to="/admin/studio">Open photo studio</Link></p> :
        <section aria-label={`${views[view]} photographs`} className="cover-proof-grid">
          {proofs.map(watch => {
            const src = photoUrl(watch, view);
            const tile = 'cover-proof-tile' + (view === 'espresso' && watch.square ? ' is-square' : '');
            const note = watch.qualityNote || (watch.status === 'ready' ? '' : unavailable[watch.status]);
            return <article key={watch.itemId}>
              {src && !broken.has(src) ? <button type="button" className={tile}
                aria-label={`Inspect ${views[view]} photograph of ${watch.title}`} onClick={() => setSelected(watch)}>
                <img key={src} src={src} loading="lazy" decoding="async" alt={watch.title}
                  referrerPolicy="no-referrer" onError={() => setBroken(previous => new Set(previous).add(src))} />
              </button> : <div className={`${tile} cover-proof-empty`}>
                {src ? <p>Image unavailable. <button onClick={reload}>Reload proofs</button></p> :
                  <p>{view === 'espresso' && watch.status === 'rejected' ? 'Proof rejected' :
                    view === 'espresso' && watch.status === 'held' ? 'On hold' :
                    view === 'espresso' && watch.status === 'source-changed' ? 'Source changed' :
                    `${views[view]} photograph unavailable`}</p>}
              </div>}
              <ProofTitle watch={watch} />
              {note && <p>{note}</p>}
              <StudioLink watch={watch} />
            </article>;
          })}
        </section>}
    {selected && <Inspector watch={selected} initial={view} close={() => setSelected(null)} reload={reload} />}
  </div>;
}
