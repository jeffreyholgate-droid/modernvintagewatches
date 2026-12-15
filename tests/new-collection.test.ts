import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement as h} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter, Route, Routes} from 'react-router-dom';
import {NewCollectionContext} from '../lib/new-collection.js';
import {EmptyCollection} from '../pages/CollectionHeader.js';
import NewWatches from '../pages/NewWatches.js';

const sample={brand:'Example',model:'Sample',reference:'ABC123',note:'A sample watch',estimatePence:10000};
function screen(path:string,available=false,state:'loading'|'ready'|'error'='ready'){
  const value={available,items:available?[sample]:[],state,retry(){}};
  return renderToStaticMarkup(h(MemoryRouter,{initialEntries:[path]},
    h(NewCollectionContext.Provider,{value},
      h(Routes,null,
        h(Route,{path:'/new',element:h(NewWatches)}),
        h(Route,{path:'/new/:brand/:code',element:h(NewWatches)}),
        h(Route,{path:'/pre-owned',element:h(EmptyCollection,{hasWatches:false,clear(){}})})))));
}

test('empty or expired collection offers a way out of saved links without promoting hidden stock',()=>{
  for(const path of ['/new','/new/Example/ABC123']){
    const html=screen(path);
    assert.match(html,/unavailable/);
    assert.match(html,/href="\/pre-owned"/);
    assert.doesNotMatch(html,/href="\/new|Search new|MVW estimate/);
  }
  assert.doesNotMatch(screen('/pre-owned'),/href="\/new/);
  assert.match(screen('/pre-owned',true),/href="\/new"/);
});

test('failed and pending collections never advertise watches and errors can be retried',()=>{
  assert.match(screen('/new',false,'loading'),/Loading watches/);
  const html=screen('/new/Example/ABC123',false,'error');
  assert.match(html,/Try again/);
  assert.doesNotMatch(html,/href="\/new|MVW estimate/);
});

test('available preview stays view-only and empty searches keep the clear control',()=>{
  assert.match(screen('/new',true),/href="\/new\/Example\/ABC123"/);
  assert.match(screen('/new?q=missing',true),/Clear search/);
  const detail=screen('/new/Example/ABC123',true);
  assert.match(detail,/For preview only/);
  assert.doesNotMatch(detail,/Add to bag/);
  assert.match(screen('/new/Example/gone',true),/This reference is unavailable/);
});
