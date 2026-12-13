import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { scanHinds } from '../server/retailers/hinds.js';

const root = 'https://www.fhinds.co.uk';
const path = '/Example-Watch-W1234';
const prices = '<span class="price">&#163;85.00</span><span class="rrp-price">RRP&nbsp;&#163;100.00</span>';
const card = '<div class="product-display-box "><a class="image-hover-zoom-wrapper" href="' + path + '"></a>' +
  prices + '<div class="product-actions"></div></div>';
const detail = '<div class="prices-and-rating">' + prices + '<div class="product-rating"></div></div>' +
  '<script type="application/ld+json">' + JSON.stringify([{ '@type': 'Product', sku: 'W1234', name: 'Example Watch - W1234',
    offers: [{ url: root + path, itemCondition: 'NewCondition', price: '85.00', priceCurrency: 'GBP',
      availability: 'http://schema.org/InStock' }] }]) + '</script>';

function fixture(t: TestContext, tile = card, html = detail, disallow = '/checkout') {
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(init.redirect, 'error');
    assert.equal(init.method, 'GET');
    calls.push(url);
    if (url === root + '/robots.txt') return new Response('User-agent: *\nDisallow: ' + disallow + '\n');
    const body = url === root + '/sale-and-offers/sale-and-offer-watches' ? tile : url === root + path ? html : '';
    return new Response(body, { headers: { 'Content-Type': 'text/html' } });
  });
  return calls;
}

test('F.Hinds cross-checks the sale card and individual offer, always reporting partial coverage', async t => {
  const calls = fixture(t);
  const result = await scanHinds();
  assert.equal(result.complete, false);
  assert.equal(result.checked, 1);
  assert.equal(result.offers[0].pricePence, 8500);
  assert.equal(result.offers[0].rrpPence, 10000);
  assert.equal(result.offers[0].title, 'Example Watch');
  assert.equal(calls.length, 3);
});

test('F.Hinds requires new, available, exact GBP stock with a matching labelled RRP', async t => {
  for (const page of [detail.replace('InStock','OutOfStock'), detail.replace('NewCondition','UsedCondition'),
    detail.replace('Example Watch','Ex-display Watch'), detail.replace('GBP','EUR'),
    detail.replace('100.00','150.00'), detail.replace('RRP','Was'), detail.replace('85.00','90.00')]) {
    fixture(t, card, page);
    assert.deepEqual((await scanHinds()).offers, []);
    t.mock.restoreAll();
  }
});

test('F.Hinds blocks disallowed paths and does not follow external links or compare against Was', async t => {
  const calls = fixture(t, card, detail, '/sale-and-offers/*');
  assert.deepEqual((await scanHinds()).offers, []);
  assert.equal(calls.length, 1);
  t.mock.restoreAll();
  const next = fixture(t, card.replace(path,'https://invalid.example/Example-Watch-W1234') + card.replace('RRP','Was'));
  assert.deepEqual((await scanHinds()).offers, []);
  assert.equal(next.length, 2);
});
