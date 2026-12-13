import assert from 'node:assert/strict';
import test from 'node:test';
import { readApprovedFeed, scanApprovedFeed } from '../server/retailers/approved-feed.js';
import { directory } from '../server/retailers/directory.js';

// Synthetic contracts only. No retailer website is contacted.
const checkedAt = '2026-12-13T11:00:00.000Z';
const now = Date.parse('2026-12-13T12:00:00Z');
const watch = {
  retailer: 'Chisholm Hunter', category: 'watch', condition: 'new', inStock: true, currency: 'GBP',
  title: 'Fixture watch', url: 'https://www.chisholmhunter.co.uk/fixture-watch.html', reference: 'TEST-1',
  pricePence: 85000, rrpPence: 100000, rrpEvidence: 'RRP £1,000.00',
};
const parse = (offers: unknown[], metadata = {}) => readApprovedFeed(JSON.stringify({
  commercialUseApproved: true, checkedAt, offers, ...metadata,
}), now);

test('approved feed is off without server configuration and reports no successful scan', async () => {
  const prior = process.env.MVW_RETAIL_FEED_JSON;
  try {
    delete process.env.MVW_RETAIL_FEED_JSON;
    const scan = await scanApprovedFeed();
    assert.equal(scan.complete, false);
    assert.equal(scan.checked, 0);
    assert.deepEqual(scan.offers, []);
  } finally {
    if (prior !== undefined) process.env.MVW_RETAIL_FEED_JSON = prior;
  }
});

test('verified multi-merchant snapshots preserve original timestamps and skip unavailable stock', () => {
  const earlier = '2026-12-13T10:20:00Z';
  const second = { ...watch, retailer: 'Goldsmiths', url: 'https://www.goldsmiths.co.uk/fixture/p/12345',
    rrpEvidence: 'Recommended retail price £1,000', checkedAt: earlier };
  const result = parse([{ ...watch, tracking: 'omit', image: 'omit' }, second,
    { ...watch, inStock: false, url: 'https://www.chisholmhunter.co.uk/other-watch.html' }]);
  assert.equal(result.complete, true);
  assert.equal(result.checked, 3);
  assert.equal(result.offers.length, 2);
  assert.deepEqual(result.offers.map(x => x.retailer), ['Chisholm Hunter', 'Goldsmiths']);
  assert.deepEqual(result.offers.map(x => x.checkedAt), [checkedAt, earlier]);
  assert.ok(!('tracking' in result.offers[0]) && !('image' in result.offers[0]));
});

test('stale, impossible, unapproved and conflicting snapshots never yield offers', () => {
  assert.equal(readApprovedFeed('{', now).complete, false);
  for (const meta of [
    { commercialUseApproved: false }, { checkedAt: '2026-12-13T12:00:01Z' },
    { checkedAt: '2026-12-12T12:00:00Z' }, { checkedAt: '2026-02-31T11:00:00Z' },
  ]) assert.equal(parse([watch], meta).complete, false);
  for (const change of [
    { checkedAt: '2026-12-12T11:59:59Z' }, { checkedAt: '2026-12-13T11:15:00Z' },
    { condition: 'used' }, { category: 'strap' }, { title: 'Pre-owned watch' }, { title: 'Watch winder' },
    { currency: 'USD' }, { inStock: 'true' }, { pricePence: -1 }, { pricePence: 1.5 },
    { rrpPence: 120000 }, { rrpEvidence: 'Was £1,000.00' }, { rrpEvidence: 'RRP £1,000 or £900' },
    { rrpEvidence: 'RRP 1000 USD' }, { rrpEvidence: 'Not RRP £1,000' },
  ]) assert.deepEqual(parse([{ ...watch, ...change }]).offers, []);
  const duplicates = parse([watch, { ...watch, pricePence: 84000 }]);
  assert.ok(!duplicates.complete && duplicates.offers.length === 0);
});

test('approved product links are bound to the correct merchant without URL actions or credential data', () => {
  for (const url of [
    watch.url.replace('https:', 'http:'), watch.url.replace('www.', 'guest:password@www.'),
    watch.url + '?affiliate=1', watch.url + '#fragment', watch.url.replace('.uk/', '.uk.example.com/'),
    'https://www.goldsmiths.co.uk/fixture/p/12345', 'https://www.chisholmhunter.co.uk/cart/add',
    'https://www.chisholmhunter.co.uk/pre-owned/fixture', 'https://127.0.0.1/watch',
  ]) assert.equal(parse([{ ...watch, url }]).complete, false);
  assert.equal(parse([{ ...watch, url: 'https://other-example.com/watch' }],
    { merchantDomains: { 'Chisholm Hunter': 'other-example.com' } }).complete, false);
  const other = { ...watch, retailer: 'Test merchant', url: 'https://www.example.com/fixture-watch' };
  assert.equal(parse([other]).complete, false);
  assert.equal(parse([other], { merchantDomains: { 'Test merchant': 'example.com' } }).complete, true);
});

test('every named directory merchant can supply an authorised feed from its own host', () => {
  for (const merchant of directory) {
    const path = merchant.name === 'Beaverbrooks' ? '/0000001/Fixture-Watch/p' : '/fixture/watch';
    const url = new URL(path, merchant.url).href;
    const result = parse([{ ...watch, retailer: merchant.name, url }]);
    assert.equal(result.offers[0]?.url, url, merchant.name);
  }
});
