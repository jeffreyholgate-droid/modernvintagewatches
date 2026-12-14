import test from 'node:test';
import assert from 'node:assert/strict';
import { recheckWatcho } from '../server/retailers/specialist-uk.js';
import type { RetailOffer } from '../server/retailers/types.js';

const original: RetailOffer = {
  retailer: 'WATCHO', url: 'https://www.watcho.co.uk/Watches/Example/Example-Sport-Watch-39-5mm-Blue.html',
  title: 'Example watch AB123', reference: 'AB123', pricePence: 110000, rrpPence: 200000,
  rrpEvidence: 'RRP £2000.00', inStock: true, condition: 'new', checkedAt: '2020-01-01T00:00:00.000Z'
};
const page = '<meta property="og:url" content="' + original.url + '">' +
  '<meta property="product:price:amount" content="1100"><meta property="product:price:currency" content="GBP">' +
  '<div class="productView relative" data-product-brand="Example">' +
  '<h1 class="productView-title">Example Sport Watch | 39.5mm | Blue</h1>' +
  '<span data-copy-ref="AB123"></span><span data-product-price-with-tax class="price">£1,100</span>' +
  'RRP <span data-product-rrp-with-tax class="price">£2,000</span>' +
  '<meta itemprop="price" content="1100"><meta itemprop="priceCurrency" content="GBP">' +
  '<meta itemprop="currency" content="GBP"><meta itemprop="addressCountry" content="GB">' +
  '<meta itemprop="availability" content="https://schema.org/InStock">' +
  '<meta itemprop="itemCondition" content="https://schema.org/NewCondition">' +
  '<span class="add-to-cart-in-stock">✓ In stock</span></div>';

test('WATCHO renews only the timestamp for an unchanged UK product', () => {
  for (const url of [original.url, 'https://www.watcho.co.uk/watches/example-sport-watch-39-5mm-blue/',
    'https://www.watcho.co.uk/watches/example-sport-watch-39-5mm-blue/.html']) {
    const previous = { ...original, url };
    const now = Date.now();
    const refreshed = recheckWatcho(previous, page.replace(original.url, url));
    assert.ok(refreshed && Date.parse(refreshed.checkedAt) >= now);
    assert.deepEqual(refreshed, { ...previous, checkedAt: refreshed.checkedAt });
    assert.equal(previous.checkedAt, original.checkedAt);
  }
});

test('WATCHO requires the same reviewed UK product, reference and price evidence', () => {
  for (const change of [{ retailer: 'Watcho' }, { reference: undefined }, { reference: 'AB124' },
    { title: 'Example watch AB124' }, { inStock: false }, { rrpConflict: true }, { rrpEvidence: 'Was £2000.00' },
    { pricePence: 110001 }, { rrpPence: 210000, rrpEvidence: 'RRP £2100.00' }]) {
    assert.equal(recheckWatcho({ ...original, ...change }, page), null);
  }
  for (const url of [original.url.replace('https:', 'http:'), original.url.replace('.uk', '.uk.example'),
    original.url.replace('www.', 'name@www.'), original.url.replace('Watches', 'account'),
    original.url.replace('/Example/', '/a/../'), original.url + '?action=buy', original.url + '#fragment']) {
    assert.equal(recheckWatcho({ ...original, url }, page.replace(original.url, url)), null, url);
  }
});

test('WATCHO checks the reference printed inside the product heading against the copy control', () => {
  const embedded = page.replace('</h1><span data-copy-ref="AB123"></span>',
    '<dd data-product-mpn><span data-copy-ref="AB123">Ref: AB123</span></dd></h1>');
  assert.ok(recheckWatcho(original, embedded));
  assert.equal(recheckWatcho(original, embedded.replace('Ref: AB123', 'Ref: AB124')), null);
});

test('WATCHO rejects changes to individual price, model, condition, market and availability signals', () => {
  for (const [from, to] of [['RRP', 'Was'], ['£1,100', '£1,099'], ['£2,000', '£2,010'],
    ['"1100"', '"1101"'], ['price" content="1100', 'price" content="1101'], ['AB123', 'AB124'],
    ['Sport Watch', 'Dress Watch'], ['Blue</h1>', 'Green</h1>'], ['brand="Example', 'brand="Another'],
    ['NewCondition', 'UsedCondition'], ['InStock', 'OutOfStock'], ['✓ In stock', 'Sold out'],
    ['GBP', 'EUR'], ['"GB"', '"US"'], ['currency" content="GBP', 'currency" content="USD'],
    [original.url, original.url + 'other']]) {
    assert.equal(recheckWatcho(original, page.replace(from, to)), null, from);
  }
  assert.equal(recheckWatcho(original, page + '<meta itemprop="availability" content="https://schema.org/OutOfStock">'), null);
  assert.equal(recheckWatcho(original, '<!--' + page + '-->'), null);
  assert.equal(recheckWatcho(original, '<script>' + page + '</script>'), null);
});
