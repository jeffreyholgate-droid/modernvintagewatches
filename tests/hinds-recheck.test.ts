import test from 'node:test';
import assert from 'node:assert/strict';
import { recheckHinds } from '../server/retailers/hinds.js';
import type { RetailOffer } from '../server/retailers/types.js';

const previous: RetailOffer = {
  retailer: 'F.Hinds', title: 'Example AB12-1 Automatic Watch', reference: 'AB12-1',
  url: 'https://www.fhinds.co.uk/Example-AB121-Automatic-Watch-W12345',
  pricePence: 31000, rrpPence: 62000, rrpEvidence: 'RRP £620.00',
  inStock: true, condition: 'new', checkedAt: '2025-01-01T00:00:00.000Z',
};
const was = '<span class="was-price">&pound;520.00</span>';
function detail(item: RetailOffer) {
  const name = item.title + ' - W12345';
  const product = { '@type': 'Product', sku: 'W12345', name, offers: [{
    url: item.url, price: '310.00', priceCurrency: 'GBP',
    itemCondition: 'NewCondition', availability: 'https://schema.org/InStock',
  }] };
  return '<h1 class="product product-heading" itemprop="name">' + name + '</h1>' +
    '<div class="prices-and-rating"><div class="product-prices">' +
    '<span class="price">&pound;310.00</span>' + was +
    '<span class="rrp-price">RRP &pound;620.00 </span></div><div class="product-rating"></div></div>' +
    '<script type="application/ld+json">' + JSON.stringify([product]) + '</script>';
}

test('both retailers refresh the timestamp alone with or without a previous price', () => {
  const chapelle = { ...previous, retailer: 'Chapelle', url: previous.url.replace('fhinds', 'chapelle') };
  for (const row of [previous, chapelle]) {
    for (const page of [detail(row), detail(row).replace(was, '')]) {
      const fresh = recheckHinds(row, page);
      assert.ok(fresh);
      assert.notEqual(fresh.checkedAt, row.checkedAt);
      assert.deepEqual(fresh, { ...row, checkedAt: fresh.checkedAt });
    }
  }
});

test('stock, condition, currency, explicit RRP and both prices must still match', () => {
  const html = detail(previous);
  for (const [from, to] of [
    ['InStock', 'OutOfStock'], ['NewCondition', 'UsedCondition'], ['GBP', 'EUR'],
    ['RRP ', 'Was '], ['620.00', '720.00'], ['310.00', '309.00'], ['"310.00"', '"305.00"'],
    ['"sku":"W12345"', '"sku":"W54321"'], ['AB12-1', 'AB12-2'], ['"name":"Example', '"name":"Other'],
    ['"url":"https:', '"url":"http:'], ['<h1', '<h2'],
  ]) assert.equal(recheckHinds(previous, html.replace(from, to)), null, from);
  assert.equal(recheckHinds(previous, html + html), null);
  assert.equal(recheckHinds(previous, html + html.slice(html.indexOf('<script'))), null);
  assert.equal(recheckHinds(previous, html.replace('<div class="prices-and-rating">', '<template><div class="prices-and-rating">')
    .replace('<script', '</template><script')), null);
});

test('require the approved retailer, watch path and complete reference', () => {
  for (const patch of [
    { retailer: 'Chapelle' }, { retailer: 'Other' }, { reference: 'AB12' },
    { reference: undefined }, { rrpConflict: true }, { inStock: false },
    ...['http://www.fhinds.co.uk/', 'https://www.fhinds.co.uk.evil.example/', 'https://www.fhinds.co.uk/../']
      .map(prefix => ({ url: previous.url.replace('https://www.fhinds.co.uk/', prefix) })),
    { url: previous.url + '?redirect=true' }, { url: previous.url.replace('Watch', 'Bag') },
    { url: previous.url.replace('W12345', 'W12346') },
  ]) {
    const changed = { ...previous, ...patch };
    assert.equal(recheckHinds(changed, detail(changed)), null);
  }
});
