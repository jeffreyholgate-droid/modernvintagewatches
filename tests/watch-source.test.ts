import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { scanWatchSource, confirmWatchSource } from '../server/retailers/watch-source.js';

const root = 'https://www.thewatchsource.co.uk';
const sale = '/luxury-watches-on-sale.html';
const warranty = '<p>TheWatchSource.co.uk confirms all watches to be brand new, genuine and free of defects.</p>';
const robots = 'User-Agent: *\nDisallow: /cart.php\nDisallow: /account/\n';
const url = root + '/Example/W-01.html';
const card = '<div class="items-thumbs-main"><a href="' + url + '" title="Example Three Hands">' +
  '<img src="no-image-requests.png"><div class="instock-47"></div></a></div>' +
  '<div class="items-model" id="model_no-12">W-01</div>' +
  '<div class="items-rrp">RRP: &pound;1,200 (SAVE 15%)</div>' +
  '<div class="items-price" id="price-12">Sale Price &pound;1,020.01</div><div class="items-buy"></div>';
const product = '<title>New Example Three Hands</title>' + warranty +
  '<script type="application/ld+json">{"mpn":"W-01","itemCondition":"http://schema.org/NewCondition",' +
  '"offers":{"availability":"http://schema.org/InStock"}}</script>' +
  '<div id="watch-pricing"><p><del>OUR PRICE: £1,050</del></p>' +
  '<p>SALE PRICE: <span>&pound;1,020.01</span></p><p>RRP: £1,200<br> YOU SAVE 15%</p><form></form></div>' +
  '<table id="availability"><tr><td>In Stock</td><td>Yes</td></tr><tr><td>Bank transfer price £960</td></tr></table>';

function catalogue(cards = card, page = 1, next = false) {
  return '<html><title>Luxury Watches on Sale - Page ' + page + '</title>' +
    '<input name="in_stock_special" value="1"/><ul class="pagination"><li class="active">' + page + '</li>' +
    (next ? '<li><a href="' + sale + '&page=2" rel="next">Next</a></li>' : '') +
    '</ul><div id="items-thumbs">' + cards + '</div></html>';
}

function mockPages(t: TestContext, pages: Record<string, string>) {
  const calls: string[] = [];
  const fixtures: Record<string, string> = { '/robots.txt': robots, '/pages/warranty.html': warranty, ...pages };
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const path = input.slice(root.length);
    calls.push(path);
    assert.ok(input.startsWith(root + '/'));
    assert.equal(init.method, 'GET');
    assert.equal(init.redirect, 'error');
    assert.ok(init.signal);
    const content = fixtures[path];
    if (!content) throw Error('Private provider details');
    return new Response(content, { headers: { 'Content-Type': path.endsWith('.txt') ? 'text/plain' : 'text/html' } });
  });
  return calls;
}

test('The Watch Source reads every sale page and leaves the 15% calculation to the common rule', async t => {
  const second = card.replaceAll('W-01', 'W%7E02').replace('W%7E02</div>', 'W/02</div>')
    .replace('instock-47', 'instock-next').replace('1,020.01', '999');
  const calls = mockPages(t, { [sale]: catalogue(card, 1, true), [sale + '&page=2']: catalogue(second, 2) });
  const result = await scanWatchSource();
  assert.equal(result.complete, true);
  assert.equal(result.checked, 2);
  assert.equal(result.offers.length, 2);
  assert.deepEqual(result.offers.map(o => [o.reference, o.pricePence, o.rrpPence, o.condition, o.inStock]),
    [['W-01', 102001, 120000, 'new', true], ['W/02', 99900, 120000, 'new', true]]);
  assert.ok(result.offers.every(o => o.rrpEvidence === 'RRP: £1,200' && !JSON.stringify(o).includes('<')));
  assert.deepEqual(calls, ['/robots.txt', '/pages/warranty.html', sale, sale + '&page=2']);
});

test('The Watch Source rejects ambiguous prices, used watches, missing stock badges and non-product links', async t => {
  const denied = [
    card.replace('RRP:', 'Regular Price:'), card.replace('RRP:', 'Was:'), card.replace('1,200', '1,20'),
    card.replace('Sale Price &pound;', 'Sale Price $'), card.replace('instock-47', 'outofstock'),
    card.replace('Example Three Hands', 'Ex-display Example'), card.replace('Example Three Hands', 'Pre-Owned Example'),
    card.replace(url, root + '/cart.php'), card.replace(root, root + '.invalid'), card.replace('price-12', 'price-11'),
  ];
  mockPages(t, { [sale]: catalogue(denied.join('')) });
  const result = await scanWatchSource();
  assert.equal(result.checked, denied.length);
  assert.equal(result.offers.length, 0);
  assert.equal(result.complete, false);
});

test('The Watch Source never guesses new condition or reads a disallowed route', async t => {
  const calls = mockPages(t, { '/robots.txt': robots + 'Disallow: /luxury-watches-on-sale.html', [sale]: catalogue() });
  assert.equal((await scanWatchSource()).complete, false);
  assert.ok(!calls.includes(sale));
  t.mock.restoreAll();
  const next = mockPages(t, { '/pages/warranty.html': 'Warranty terms', [sale]: catalogue() });
  assert.equal((await scanWatchSource()).complete, false);
  assert.ok(!next.includes(sale));
});

test('The Watch Source preserves partial results and hides provider errors on a failed next page', async t => {
  mockPages(t, { [sale]: catalogue(card, 1, true) });
  const result = await scanWatchSource();
  assert.equal(result.complete, false);
  assert.equal(result.offers.length, 1);
  assert.ok(!JSON.stringify(result).includes('Private provider details'));
});

test('The Watch Source rechecks one product against its visible GBP amounts, stock, reference and condition', async t => {
  const calls = mockPages(t, { [sale]: catalogue(), '/Example/W-01.html': product });
  const [watch] = (await scanWatchSource()).offers;
  assert.equal(await confirmWatchSource(watch), true);
  assert.equal(await confirmWatchSource({ ...watch, pricePence: 96000 }), false);
  assert.equal(await confirmWatchSource({ ...watch, rrpPence: 105000 }), false);
  assert.equal(await confirmWatchSource({ ...watch, reference: 'W-02' }), false);
  const before = calls.length;
  assert.equal(await confirmWatchSource({ ...watch, url: root + '/cart.php' }), false);
  assert.equal(calls.length, before);
  t.mock.restoreAll();
  mockPages(t, { '/Example/W-01.html': product.replace('>Yes<', '>No<') });
  assert.equal(await confirmWatchSource(watch), false);
});
