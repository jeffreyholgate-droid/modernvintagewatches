import assert from 'node:assert/strict';
import test from 'node:test';
import { readBeaverbrooksFeed } from '../server/retailers/beaverbrooks.js';

const checkedAt = '2026-12-13T11:00:00Z';
const now = Date.parse('2026-12-13T12:00:00Z');
const row = {
  category: 'watch', title: 'Fixture watch', url: 'https://www.beaverbrooks.co.uk/0000001/Fixture-Watch/p',
  condition: 'new', inStock: true, currency: 'GBP', pricePence: 85000, rrpEvidence: 'RRP £1,000.00',
};
const parse = (offers: unknown[], metadata = {}) => readBeaverbrooksFeed(JSON.stringify({
  commercialUseApproved: true, checkedAt, offers, ...metadata,
}), now);

test('Beaverbrooks requires commercial permission and fresh retailer verification', () => {
  assert.equal(readBeaverbrooksFeed(undefined).complete, false);
  for (const metadata of [
    { commercialUseApproved: false }, { commercialUseApproved: 'true' },
    { checkedAt: '2026-12-13T12:00:01Z' }, { checkedAt: '2026-12-12T11:00:00Z' }, { checkedAt: 'invalid' },
  ]) {
    const result = parse([row], metadata);
    assert.equal(result.complete, false);
    assert.deepEqual(result.offers, []);
  }
});

test('Beaverbrooks keeps verified timestamps and uses only explicit GBP RRP and current stock', () => {
  const result = parse([row, { ...row, inStock: false, url: row.url.replace('0000001', '0000002') }]);
  assert.equal(result.complete, true);
  assert.equal(result.checked, 2);
  assert.equal(result.offers.length, 1);
  assert.equal(result.offers[0].rrpPence, 100000);
  assert.equal(result.offers[0].checkedAt, checkedAt);
  assert.equal(parse([{ ...row, rrpEvidence: 'Recommended retail price £999.99' }]).offers[0].rrpPence, 99999);
});

test('Beaverbrooks rejects ambiguous prices, old stock, conflicting articles and untrusted URLs', () => {
  for (const change of [
    { rrpEvidence: 'Was £1,000' }, { rrpEvidence: 'Regular price £1,000' }, { rrpEvidence: 'RRP £10,00' },
    { rrpPence: 120000 }, { condition: 'used' }, { title: 'Ex-display watch' }, { inStock: '1' },
    { pricePence: 12.4 }, { currency: 'EUR' }, { category: 'jewellery' },
    { url: row.url.replace('.uk/', '.uk.invalid/') }, { url: row.url + '?tracking=1' }, { title: '<a>watch</a>' },
  ]) assert.equal(parse([{ ...row, ...change }]).complete, false);
  assert.deepEqual(parse([row, { ...row, pricePence: 75000 }]).offers, []);
});
