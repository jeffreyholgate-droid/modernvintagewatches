import test from 'node:test';
import assert from 'node:assert/strict';
import { approvedPortrait, sandboxEnabled } from '../api/_lib/studio/sandbox-portrait.js';

const env = { VERCEL_ENV:'preview', MVW_CREAM_STOREFRONT:'1', CHECKOUT_ENABLED:'true',
  STRIPE_SECRET_KEY:'sk_test_fixture', PUBLIC_SITE_URL:'https://mvw-studio-preview.vercel.app' };

test('test portraits require the enabled stable preview and an explicit sandbox configuration', () => {
  assert.equal(sandboxEnabled(env), true);
  for (const change of [{VERCEL_ENV:'production'}, {MVW_CREAM_STOREFRONT:''}, {CHECKOUT_ENABLED:'false'},
    {STRIPE_SECRET_KEY:'sk_live_fixture'}, {PUBLIC_SITE_URL:env.PUBLIC_SITE_URL+'.example.org'}]) {
    assert.equal(sandboxEnabled({...env,...change}), false);
  }
});

test('test approval is bound to the active release, item and original source', () => {
  const cover = {itemId:'watch-a',sourceUrl:'source',outputSha256:'a'.repeat(64)};
  const record = {item_id:'watch-a',source_url:'source',cover_hash:'a'.repeat(64)};
  assert.ok(approvedPortrait(cover,record));
  assert.equal(approvedPortrait(cover,null),false);
  for (const change of [{itemId:'watch-b'}, {sourceUrl:'another'}, {outputSha256:'f'.repeat(64)}]) {
    assert.equal(approvedPortrait({...cover,...change},record),false);
  }
});
