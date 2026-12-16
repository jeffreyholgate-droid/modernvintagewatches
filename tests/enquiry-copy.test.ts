import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router-dom';
import CopyEmail from '../pages/CopyEmail.js';
import {WatchEnquiry} from '../pages/WatchService.js';

const support='help@fixture-shop.uk';
function watch(model:string,reference?:string,address:string|null=support) {
  return renderToStaticMarkup(createElement(MemoryRouter,{},
    createElement(WatchEnquiry,{model,reference,address})));
}

test('webmail and mailto share the same one-line model and reference, including punctuation',()=>{
  for (const [model,ref,expected] of [
    ['A & B\r\nÉdition', '01/02#3', 'A & B Édition · Ref. 01/02#3'],
    ['Model 16220', '16220', 'Model 16220'],
    ['Manual 🕰\uD800 model', undefined, 'Manual 🕰 model'],
    ['Model "A" <special>', '91+2', 'Model "A" <special> · Ref. 91+2'],
  ]) {
    const html=watch(model,ref);
    const subject='MVW enquiry — '+expected;
    const mailto=new URL(html.match(/href="(mailto:[^"]+)"/)![1]);
    assert.deepEqual([...mailto.searchParams],[['subject',subject]]);
    const title=html.match(/<button type="button" title="([^"]+)"[^>]*>Copy subject<\/button>/)?.[1];
    assert.equal(title,renderToStaticMarkup(subject));
    assert.match(html,/Copy email address/);
    assert.match(html,/role="status"/);
  }
});

test('the subject action is confined to available watch enquiries with a model',()=>{
  for (const address of [null,'bad?bcc=invalid']) {
    assert.doesNotMatch(watch('Model','123',address),/Copy subject|Copy email address|mailto:/);
  }
  const unnamed=watch('   ');
  assert.match(unnamed,/Copy email address/);
  assert.doesNotMatch(unnamed,/Copy subject|\?subject=/);
  const contact=renderToStaticMarkup(createElement(CopyEmail,{address:support}));
  assert.match(contact,/Copy email address/);
  assert.doesNotMatch(contact,/Copy subject/);
});
