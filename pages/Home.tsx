import {useCatalogueRefresh} from '../lib/useCatalogueRefresh';
import React, {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import {fetchPublicItems} from '../lib/api';
import {useNewCollection} from '../lib/new-collection';
import type {AppStateItem} from '../lib/store';
import type {VisibleModel} from '../lib/new-collection';
import {enquiryOnly} from '../lib/release-mode';
import {storefrontPhotos} from '../lib/watch-photos';
import {WatchPhoto} from './WatchPhoto';
import {newPath} from '../lib/new-links';
import {Category,PublishState} from '../types';
import './boutique.css';

export default function Home(){
  const generation=useCatalogueRefresh();
  const [feature,setFeature]=useState<AppStateItem>();
  const {items,available}=useNewCollection();
  const fresh=React.useMemo(()=>{
    const selection:VisibleModel[]=[];
    const preferred=['Grand Seiko','Herbelin','Maurice Lacroix','Seiko','Raymond Weil','Citizen'];
    for(const brand of [...preferred,...items.map(x=>x.brand)]){
      if(selection.length===3)break;
      const watch=items.find(x=>x.brand===brand && x.stockImage);
      if(watch&&!selection.includes(watch))selection.push(watch);
    }
    return selection;
  },[items]);
  const [loaded,setLoaded]=useState(false);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    fetchPublicItems().then(items=>{
      if(controller.signal.aborted)return;
      const eligible=items.filter(x=>x.category===Category.WATCH && (enquiryOnly || x.status==='ACTIVE') &&
        (x.publishStatus===PublishState.PUBLISHED||x.creamCover||x.espressoCover) && storefrontPhotos(x).length);
      setFailed(false);
      setFeature(eligible.find(x=>x.titleBoutique?.includes('Santos Galbée'))||eligible[0]);
    }).catch(()=>{if(!controller.signal.aborted)setFeature(undefined)}).finally(()=>{if(!controller.signal.aborted)setLoaded(true)});
    return ()=>controller.abort();
  },[generation]);
  const title=feature?.titleBoutique||feature?.titleRaw||'';
  return <div className="boutique">
    <section className={'boutique-lead'+(loaded&&(!feature||failed)?' lead-simple':'')}>
      <div className="lead-copy">
        <p className="eyebrow">Modern Vintage Watches</p>
        <h1>Watches worth<br/><em>a closer look.</em></h1>
        <p className="lead-intro">{enquiryOnly
          ? 'Explore our selection of pre-owned watches and new references. Tell us what you’re looking for and we’ll check availability and price.'
          : <>Explore pre-owned watches with their original photographs{available?', or browse new models selected by reference':''}.</>}</p>
        <div className="lead-links"><Link className="shop-button" to="/pre-owned">Explore pre-owned</Link>
          {available&&<Link className="shop-button shop-outline" to="/new">Discover new watches</Link>}</div>
      </div>
      {feature&&!failed?<Link className="lead-portrait" to={'/item/'+feature.id}>
        <WatchPhoto photo={storefrontPhotos(feature)[0]} alt={title} eager onReady={ok=>{if(!ok)setFailed(true)}}/>
        <span>{title} <span aria-hidden="true">↗</span></span>
      </Link>:!loaded&&<div aria-hidden="true" className="lead-portrait"/>}
    </section>
    {fresh.length>0&&<section className="home-selection">
      <div><h2>From the new collection</h2><Link className="journal-link" to="/new">View all new watches →</Link></div>
      <ul>{fresh.map(w=><li key={newPath(w)}><Link to={newPath(w)}>
        <img key={w.stockImage} loading="lazy" src={w.stockImage} alt={w.brand+' '+w.model} referrerPolicy="no-referrer" onError={e=>{e.currentTarget.hidden=true}}/>
        <span className="eyebrow">{w.brand}</span><h3>{w.model}</h3>
        <small>Ref. {w.reference} · Stock photograph</small>
      </Link></li>)}</ul>
    </section>}
    <section className="home-notes">
      <div><p className="eyebrow">Our approach</p><h2>What the photograph tells you</h2></div>
      <div><p>Look at the edges of the case, the finish on the bracelet and the surface of the dial. These details matter when choosing a pre-owned watch. Each studio cover can be compared with the seller’s original photograph.</p>
      <p>{enquiryOnly ? 'The watches shown are examples. If a particular dial, bracelet or year matters to you, include it in your enquiry.' : 'We source watches after an order. We explain how availability, inspection and delivery work before you commit.'}</p>
      <Link className="journal-link" to="/ordering">{enquiryOnly?'Watch sourcing':'How ordering works'} →</Link></div>
    </section>
  </div>;
}
