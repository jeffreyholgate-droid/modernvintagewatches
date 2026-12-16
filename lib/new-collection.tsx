import React, {createContext, useContext, useEffect, useState} from 'react';
import type {NewWatchListing} from '../server/retailers/types.js';
import type {ModelCard} from './enquiry-catalogue.js';
import {enquiryOnly} from './release-mode.js';

export type VisibleModel = NewWatchListing | (ModelCard & {estimatePence?:never});
import {useCatalogueRefresh} from './useCatalogueRefresh.js';

type Collection = {
  items:VisibleModel[];
  state:'loading'|'ready'|'error';
};
type NewCollection = Collection & {available:boolean; retry:()=>void};
const pending:Collection={items:[],state:'loading'};
export const NewCollectionContext=createContext<NewCollection>({...pending,available:false,retry:()=>{}});
export function useNewCollection(){
  const collection=useContext(NewCollectionContext);
  // The static builder requires both collections. Keep the route to the
  // retry screen visible during loading and network errors. The trading
  // catalogue still depends on verified, unexpired offers.
  return {...collection,showNewLink:enquiryOnly || collection.available};
}

// The public API already applies the preview and offer expiry rules. Share one
// response across the menu, home page, collection and guide, including refreshes.
export function NewCollectionProvider({load,children}:{
  load?:(signal:AbortSignal)=>Promise<VisibleModel[]>;
  children:React.ReactNode;
}){
  const generation=useCatalogueRefresh();
  const [attempt,setAttempt]=useState(0);
  const [collection,setCollection]=useState<Collection>(pending);
  useEffect(()=>{
    if(!load){setCollection(pending);return;}
    const controller=new AbortController();
    const {signal}=controller;
    load(signal).then(items=>{
      if(!Array.isArray(items))throw new Error('Invalid collection');
      if(!signal.aborted)setCollection({items,state:'ready'});
    }).catch(()=>{if(!signal.aborted)setCollection({items:[],state:'error'});});
    return ()=>controller.abort();
  },[load,generation,attempt]);
  function retry(){
    setCollection(pending);
    setAttempt(n=>n+1);
  }
  const active=load?collection:pending;
  return <NewCollectionContext.Provider value={{...active,available:active.items.length>0,retry}}>
    {children}
  </NewCollectionContext.Provider>;
}
