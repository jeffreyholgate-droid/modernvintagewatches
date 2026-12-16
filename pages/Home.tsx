import React, {useState} from 'react';
import {Link} from 'react-router-dom';
import {useNewCollection} from '../lib/new-collection';
import type {VisibleModel} from '../lib/new-collection';
import {enquiryOnly} from '../lib/release-mode';
import {newPath} from '../lib/new-links';
import gmtSmall from './editorial/gmt-pepsi-800.jpg';
import gmtLarge from './editorial/gmt-pepsi-1600.jpg';
import './boutique.css';

export default function Home(){
  const [photoFailed,setPhotoFailed]=useState(false);
  const {items,available,showNewLink}=useNewCollection();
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
  return <div className="boutique">
    <section className={'boutique-lead'+(photoFailed?' lead-simple':'')}>
      <div className="lead-copy">
        <p className="eyebrow">Modern Vintage Watches</p>
        <h1>Watches worth<br/><em>a closer look.</em></h1>
        <p className="lead-intro">{enquiryOnly
          ? 'Explore new and pre-owned watches. If you have a particular model in mind, we’ll check its availability and price for you.'
          : <>Explore pre-owned watches with their original photographs{available?', or browse new models selected by reference':''}.</>}</p>
        <div className="lead-links"><Link className="shop-button" to="/pre-owned">Explore pre-owned</Link>
          {showNewLink&&<Link className="shop-button shop-outline" to="/new">Discover new watches</Link>}</div>
      </div>
      {/* This is editorial photography. It must never open a listing or imply availability. */}
      {!photoFailed&&<figure className="lead-portrait">
        <img src={gmtSmall} srcSet={gmtSmall+' 800w, '+gmtLarge+' 1600w'}
          sizes="(max-width: 800px) min(90vw, 26rem), min(46vw, 37rem)"
          width={800} height={800} fetchPriority="high"
          alt="Rolex GMT-Master II with a red and blue bezel and black dial"
          onError={()=>setPhotoFailed(true)}/>
        <figcaption>Rolex GMT-Master II “Pepsi” <span>For illustration only</span></figcaption>
      </figure>}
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
