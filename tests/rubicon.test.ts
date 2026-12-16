import test from 'node:test';
import assert from 'node:assert/strict';
import { recheckRubicon } from '../server/retailers/rubicon.js';
import { checkProducts } from '../server/retailers/recheck.js';
import type { RetailOffer } from '../server/retailers/types.js';

const previous: RetailOffer = {
  retailer: 'Rubicon Watches', title: 'Rotary Gents Lumen Automatic 40mm Sports Watch RGB10011/03',
  url: 'https://www.rubiconwatches.com/products/rotary-gents-lumen-automatic-40mm-sports-watch-rgb10011-03',
  reference: 'RGB10011/03', condition: 'new', inStock: true, pricePence: 14900, rrpPence: 29900,
  rrpEvidence: 'RRP £299.00', checkedAt: '2020-01-01T00:00:00.000Z'
};
const sku = 'RGB10011/03-NEW';
const variant = {
  '@type': 'Offer', sku, availability: 'http://schema.org/InStock', price: 149,
  priceCurrency: 'GBP', url: previous.url + '?variant=123'
};
const product = {
  '@type': 'Product', name: previous.title, brand: {name: 'Rotary'}, url: previous.url, sku, offers: [variant]
};
const markup = (data: unknown = product) =>
  '<link rel="canonical" href="' + previous.url + '"><meta property="og:url" content="' + previous.url + '">' +
  '<meta property="og:price:currency" content="GBP"><meta property="og:price:amount" content="149.00">' +
  '<script>Shopify.country = "GB"; Shopify.currency = {"active":"GBP","rate":"1.0"};</script>' +
  '<script type="application/ld+json">' + JSON.stringify(data) + '</script>' +
  '<span class="product-rrp__rrp">RRP £299.00</span>' + // unrelated header card
  '<h1 class="wt-product__name">' + previous.title + '</h1><p><span>Code: </span>RGB10011/03</p>' +
  '<span class="price-item price-item--regular wt-product__price__final"> £149.00 </span>' +
  '<span class="price-item price-item--sale wt-product__price__final"> £149.00 </span>' +
  '<span class="badge price__badge-sold-out">Sold out</span><span class="product-rrp__rrp">RRP £299.00</span>' +
  '<span class="product__inventory-status"><svg></svg> In Stock </span>' +
  '<input type="hidden" name="id" value="123" ><button aria-label="Add to Cart " name="add">Add to Cart</button>' +
  '<td>Model Number</td> <td class="product-specs__value">RGB10011/03</td>';

test('Rubicon renews only the timestamp for the matching UK Rotary and its single in-stock variant', () => {
  const now = Date.now();
  const result = recheckRubicon(previous, markup());
  assert.ok(result && Date.parse(result.checkedAt) >= now);
  assert.deepEqual(result, { ...previous, checkedAt: result.checkedAt });
  for (const change of [{ retailer: 'Other' }, { reference: 'RGB10010/06' }, { rrpConflict: true }, { inStock: false },
    { title: previous.title + ' used' }, { pricePence: 15000 }, { rrpPence: 30000, rrpEvidence: 'RRP £300.00' }]) {
    assert.equal(recheckRubicon({ ...previous, ...change }, markup()), null);
  }
  for (const url of [previous.url.replace('https:', 'http:'), previous.url.replace('.com', '.com.example'),
    previous.url + '?variant=123', previous.url.replace('rgb10011-03', 'rgb10010-06')]) {
    assert.equal(recheckRubicon({ ...previous, url }, markup().replaceAll(previous.url, url)), null);
  }
});

test('Rubicon requests GB without changing the stored product link or accepting ambiguous markets', async () => {
  const reads: string[] = [];
  const result = await checkProducts([previous], () => async url => { reads.push(url); return markup(); });
  assert.deepEqual(reads, [previous.url + '?country=GB']);
  assert.deepEqual([...result.attempted], [previous.url]);
  assert.deepEqual(result.offers, [{ ...previous, checkedAt: result.offers[0].checkedAt }]);
  for (const other of ['Shopify.country="US";', 'Shopify.currency={"active":"CAD"};']) {
    assert.equal(recheckRubicon(previous, markup() + '<script>' + other + '</script>'), null);
  }
});

test('Rubicon requires an unambiguous new product and matching structured offer', () => {
  for (const change of [{ sku: previous.reference }, { itemCondition: 'UsedCondition' }, { description: 'Ex-display' },
    { name: 'Another watch' }, { url: previous.url + '/' }, { brand: { name: 'Other' } },
    { offers: [variant, variant] }, { offers: [] }]) {
    assert.equal(recheckRubicon(previous, markup({ ...product, ...change })), null);
  }
  for (const change of [{ sku: 'RGB10011/03-USED' }, { price: 148 }, { priceCurrency: 'EUR' },
    { itemCondition: 'UsedCondition' }, { availability: 'http://schema.org/OutOfStock' }, { url: previous.url + '?variant=124' }]) {
    assert.equal(recheckRubicon(previous, markup({ ...product, offers: [{ ...variant, ...change }] })), null);
  }
  assert.equal(recheckRubicon(previous, markup().replace('{"@type"', '{broken')), null);
});

test('Rubicon rejects changed prices and unavailable variants even when the page header has a matching RRP', () => {
  for (const [from,to] of [['canonical','alternate'], ['"GB"', '"US"'], ['active":"GBP', 'active":"USD'],
    ['content="149.00"', 'content="147.00"'], ['£149.00', '£150.00'], ['03</h1>', '04</h1>'],
    ['03</td>', '06</td>'], ['03</p>', '08</p>'], ['RRP £299.00</span><span', 'Was £299.00</span><span'],
    ['In Stock', 'Out of Stock'], ['name="add"', 'name="add" disabled'], ['value="123"', 'value="345"']]) {
    const changed = markup().replace(from, to);
    assert.notEqual(changed, markup(), from);
    assert.equal(recheckRubicon(previous, changed), null, from);
  }
});
