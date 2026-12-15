import test from 'node:test';
import assert from 'node:assert/strict';
import {galleryDescription, preOwnedReference, watchMatcher} from '../lib/watch-presentation.js';
import {enquiryHref} from '../pages/WatchService.js';

test('watch search handles accents, punctuation and multiple words in both collections', () => {
  assert.ok(watchMatcher('cartier galbee')('Cartier Santos Galbée — White Dial'));
  assert.ok(watchMatcher('GUILLÓCHE')('Herbelin', 'Galet Silver Guilloché'));
  assert.ok(watchMatcher('junghans 27339800')('Junghans', 'Meister Pilot', '27/3398.00'));
  assert.ok(watchMatcher('23230422101003')('Omega Planet Ocean', undefined, 'Reference 232.30.42.21.01.003. Orange numerals.'));
  assert.ok(watchMatcher('IW 357411')('IWC Portofino', null, 'Reference IW357411. Slim markers.'));
  assert.ok(watchMatcher('')('Any watch'));
  assert.equal(watchMatcher('Omega 357411')('IWC Portofino', 'Reference IW357411.'), false);
});

test('pre-owned enquiry email preserves one reviewed reference without duplicating the title', () => {
  const subject = (title: string, description: string) =>
    new URL(enquiryHref('help@fixture-shop.uk',title,preOwnedReference(description))!).searchParams.get('subject');
  assert.equal(subject('Omega Planet Ocean', 'Reference 232.30.42.21.01.003. Orange numerals.'),
    'MVW enquiry — Omega Planet Ocean · Ref. 232.30.42.21.01.003');
  assert.equal(subject('IWC Portofino', 'Reference IW357411. Slim markers.'),
    'MVW enquiry — IWC Portofino · Ref. IW357411');
  assert.equal(subject('Rolex Datejust 16220', 'Reference 16220. Salmon dial.'),
    'MVW enquiry — Rolex Datejust 16220');
  for (const unknown of [null, 0, 'The seller lists references 368.1041 and 366.1041.',
    'Reference 123 or 456.', 'Reference unknown.', 'Reference ABC123?bcc=other.', 'Made in 1997.']) {
    assert.equal(preOwnedReference(unknown), undefined);
  }
});

test('original photo view changes both the caption and the accessible description', () => {
  const photo = {url:'original.jpg',tone:'original' as const,creamUrl:'cover.png'};
  const cover = galleryDescription('Watch', photo, false);
  assert.match(cover.alt, /Watch · Cream studio portrait/);
  assert.match(cover.caption, /Cream studio portrait from the seller’s photograph/);
  const original = galleryDescription('Watch', photo, true);
  assert.equal(original.alt, 'Watch · Seller’s original photograph');
  assert.equal(original.caption, 'Seller’s original photograph.');
  assert.deepEqual(galleryDescription('Watch',{url:'original.jpg',tone:'original'},false), original);
  assert.match(galleryDescription('Watch',{...photo,espressoUrl:'espresso.png'},false).caption, /Dark leather/);
});
