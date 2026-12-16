import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { scanJura } from '../server/retailers/jura.js';

const origin = 'https://www.jurawatches.co.uk';
const sale = origin + '/collections/watch-sale';
const market = 'Shopify.country = "GB"; Shopify.currency = {"active":"GBP"};';

function watch(ref: string, price: string, rrp = '100.00') {
  const path = '/products/watch-' + ref;
  const url = origin + path;
  const card = '<div class="product in-stock "><span class="product__label--sale">Sale</span>' +
    '<a class="product__info__title__link" href="' + path + '">Test Watch ' + ref + '</a>' +
    '<p class="product__info__price">Now £' + price + ' / RRP £' + rrp +
    '</p></div><span class="product__instock">In Stock</span>';
  const product = { '@type':'Product', url, sku:ref, name:'Test Watch ' + ref,
    offers:[{priceCurrency:'GBP', price, availability:'https://schema.org/InStock'}] };
  const detail = market + '<p class="product-item__price">£' + price + '</p><p>RRP £' + rrp + '</p></div>' +
    '<span class="product-item__stock__value__text--instock">In Stock</span>Buy Your New Watch From Jura Watches' +
    '<script type="application/ld+json">' + JSON.stringify(product) + '</script>';
  return { url:url + '?country=GB', card, detail };
}

function catalogue(t: TestContext, pages: ReturnType<typeof watch>[][], stopAfter = Infinity) {
  const pagesByUrl = new Map(pages.map((rows, i) => [
    sale + (i ? '?page=' + (i + 1) + '&' : '?') + 'country=GB',
    market + '<a data-maxpage="' + pages.length + '">' + rows.map(r => r.card).join('')
  ]));
  const reads: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: URL) => {
    if (url.href === origin + '/robots.txt') return new Response('User-agent: *\nDisallow: /checkout');
    const page = pagesByUrl.get(url.href);
    if (page) return new Response(page);
    reads.push(url.href);
    if (reads.length > stopAfter) throw new Error('timeout');
    const row = pages.flat().find(r => r.url === url.href);
    return row ? new Response(row.detail) : new Response(null, {status:404});
  });
  return reads;
}

test('Jura checks the largest discounts first even when time runs out mid-page', async t => {
  const ordinary = watch('A1', '85.00'), under = watch('A2', '85.01');
  const threshold = watch('A3', '60.00'), top = watch('A4', '95.00', '200.00');
  const reads = catalogue(t, [[ordinary, under, threshold, top, top]], 2);
  const result = await scanJura();
  assert.deepEqual(reads, [top.url, threshold.url, ordinary.url]);
  assert.deepEqual(result.offers.map(o => o.reference), ['A4', 'A3']);
  assert.equal(result.checked, 5);
  assert.equal(result.complete, false);
});

test('Jura skips repeated checks and withholds conflicting cards across sale pages', async t => {
  const ok = watch('B1', '85.00'), changed = watch('B2', '45.00'), mixed = watch('B3', '55.00');
  const reads = catalogue(t, [
    [ok, changed, mixed, watch('B3', '85.01'), mixed],
    [ok, watch('B2', '45.00', '120.00'), changed]
  ]);
  const result = await scanJura();
  assert.deepEqual(reads, [changed.url, ok.url]);
  assert.deepEqual(result.offers.map(o => o.reference), ['B1']);
  assert.equal(result.checked, 8);
});

test('Jura withdraws earlier results on a changed title or stock even if the next check times out', async t => {
  const renamed = watch('D1', '40.00'), gone = watch('D2', '45.00'), next = watch('D3', '60.00');
  const reads = catalogue(t, [
    [renamed, gone],
    [next, {...renamed, card:renamed.card.replace('Test Watch D1', 'Test Watch D9')},
      {...gone, card:gone.card.replace('product in-stock', 'product out-of-stock')}]
  ], 2);
  const result = await scanJura();
  assert.deepEqual(reads, [renamed.url, gone.url, next.url]);
  assert.deepEqual(result.offers, []);
  assert.equal(result.complete, false);
});

test('Jura still requires matching stock and RRP on the UK detail page', async t => {
  const sold = watch('C1', '40.00'), revised = watch('C2', '45.00'), foreign = watch('C3', '50.00');
  sold.detail = sold.detail.replace('InStock', 'OutOfStock');
  revised.detail = revised.detail.replace('RRP £100.00', 'RRP £120.00');
  foreign.detail = foreign.detail.replace('"GB"', '"US"');
  const reads = catalogue(t, [[watch('C4', '60.00'), sold, revised, foreign]]);
  const result = await scanJura();
  assert.deepEqual(reads, [sold.url, revised.url, foreign.url]);
  assert.deepEqual(result.offers, []);
  assert.equal(result.complete, false);
  assert.match(result.issue!, /UK price/);
});
