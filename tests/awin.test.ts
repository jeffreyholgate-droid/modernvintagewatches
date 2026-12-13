import assert from 'node:assert/strict';
import test from 'node:test';
import { readAwinFeed } from '../server/retailers/awin.js';

const now = Date.parse('2025-05-16T14:00:00Z');
const item = {
  merchant_id:'2174', merchant_product_id:'TEST-100', merchant_deep_link:'https://www.goldsmiths.co.uk/sample-watch/p/123?utm_source=awin',
  product_name:'Test watch, "Example"', merchant_category:'Watches > Mechanical', search_price:'850.00',
  rrp_price:'1,000.00', currency:'GBP', condition:'New', in_stock:'1', last_updated:'2025-05-16 13:30:00',
  product_price_old:'1999.99', model_number:'TEST-X', description:'Two lines,\nwith "notes".',
  stock_quantity:'2', is_for_sale:'1', pre_order:'0', stock_status:'in stock', valid_from:'', valid_to:'',
};
const header = Object.keys(item).join(',');
const row = (data: Partial<typeof item> = {}) => Object.values({...item, ...data})
  .map(s => '"' + s.replaceAll('"','""') + '"').join(',');
const scan = (...rows: string[]) => readAwinFeed([header,...rows].join('\r\n'), 'goldsmiths', '2174', now);

test('Awin parses selected retailer CSV, uses labelled RRP, preserves check time and removes tracking', () => {
  const valid = readAwinFeed('\uFEFF'+header+'\n'+row(), 'goldsmiths', '2174', now);
  assert.equal(valid.checked,1);
  assert.equal(valid.complete,true);
  assert.deepEqual(valid.offers,[{
    retailer:'Goldsmiths',url:'https://www.goldsmiths.co.uk/sample-watch/p/123',title:item.product_name,
    reference:'TEST-X', pricePence:85000,rrpPence:100000,rrpEvidence:'RRP £1000.00 (Awin rrp_price)',
    inStock:true,condition:'new',checkedAt:'2025-05-16T13:30:00.000Z',
  }]);
  assert.equal(scan(row({search_price:'850.01'})).offers.length,0);
  assert.equal(scan(row({product_name:'Chronograph Watch with Leather Strap'})).offers.length,1);
  assert.equal(scan(row({search_price:'600.00'})).offers[0].pricePence,60000);
  assert.equal(scan(row({rrp_price:''})).offers.length,0);
  assert.equal(scan(row({search_price:'$100'})).offers.length,0);
});

test('Awin requires one authorised merchant, direct canonical links and distinct products', () => {
  const csv = header+'\n'+row();
  assert.equal(readAwinFeed(csv, 'unknown', '2174',now).complete,false);
  assert.equal(readAwinFeed(csv, 'goldsmiths','',now).complete,false);
  for (const url of ['https://www.goldsmiths.co.uk.bad.example/product', 'https://www.goldsmiths.co.uk/checkout',
    'https://user:password@www.goldsmiths.co.uk/test','https://www.goldsmiths.co.uk/test?token=private',
    'https://www.awin1.com/click','http://www.goldsmiths.co.uk/test']) {
    const result=scan(row({merchant_deep_link:url}));
    assert.equal(result.offers.length,0);
    assert.equal(result.complete,false);
    assert.ok(!JSON.stringify(result).includes(url));
  }
  for (const other of [{merchant_id:'99'}, {}, {merchant_product_id:'TEST-200'}]) {
    const result=scan(row(),row(other));
    assert.equal(result.complete,false);
    assert.equal(result.offers.length,0);
  }
});

test('Awin excludes missing evidence and stale or future timestamps without refreshing prior data', () => {
  for (const change of [{last_updated:''},{last_updated:'2025-05-16'},{last_updated:'2025-05-15T14:00:00Z'},
    {last_updated:'2025-05-16T14:00:01Z'},{last_updated:'2025-02-30T13:00:00Z'},
    {valid_from:'2025-05-16T16:00:00Z'},{valid_to:'2025-05-16T14:00:00Z'}]) {
    const result=scan(row(),row({...change,merchant_product_id:'TEST-200',merchant_deep_link:'https://www.goldsmiths.co.uk/example/p/456'}));
    assert.equal(result.complete,false);
    assert.equal(result.offers.length,1);
    assert.equal(result.checked,2);
  }
});

test('Awin requires new UK watches and rejects contradictory availability and non-watch categories', () => {
  for (const data of [{currency:'EUR'}, {condition:'refurbished'}, {condition:''}, {in_stock:'yes'}, {stock_status:'sold out'},
    {in_stock:'0'}, {pre_order:'1'}, {is_for_sale:'0'}, {stock_quantity:'0'}, {merchant_category:'Watch straps'}, {merchant_category:'Watches > Bracelets'},
    {merchant_category:'Second-hand watches'}, {merchant_category:'Jewellery'}, {product_name:'Ex-display Test watch'},
    {product_name:'Watch Winder'}, {merchant_deep_link:'https://www.goldsmiths.co.uk/pre-owned-test/p/123'}]) {
    assert.equal(scan(row(data)).offers.length,0);
  }
});

test('Awin rejects truncated, malformed and oversized feeds without returning raw feed text', () => {
  for (const csv of ['',header,header.replace('rrp_price','price')+'\n'+row(),
    header.replace('description','search_price')+'\n'+row(),header+'\n'+row()+'\n"broken',
    header+'\n'+row()+',extra',header+'\n'+row()+'\n'+'x'.repeat(4_000_001)]) {
    const result=readAwinFeed(csv,'goldsmiths','2174',now);
    assert.equal(result.complete,false);
    assert.equal(result.offers.length,0);
    assert.ok(!JSON.stringify(result).includes(item.merchant_product_id));
  }
});
