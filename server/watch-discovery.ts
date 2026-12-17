import { Category, type EbayItem } from '../types.js';
import { meetsRefreshPolicy, type RefreshPolicy } from './inventory-refresh.js';

// Keep a general search for independent brands. Rotate six specialist searches
// each UTC day so a daily import covers every group in four days.
const groups = [
  ['Omega Seamaster','Tudor Black Bay','Breitling Superocean','Cartier Tank','TAG Heuer Carrera','IWC Pilot'],
  ['Rolex Oyster','Omega Speedmaster','Breitling Navitimer','Longines','Grand Seiko','Zenith'],
  ['Panerai','Cartier Santos','Jaeger LeCoultre','Tudor Pelagos','Omega De Ville','Rolex Datejust'],
  ['Chopard','Bremont','Oris Aquis','Bell Ross','Breitling Chronomat','Cartier Ballon Bleu'],
];

export function discoveryQueries(now=Date.now()) {
  return ['watch', ...groups[Math.floor(now/86_400_000)%groups.length]];
}

export function hasReviewPhotos(item:EbayItem) {
  const photos=new Set(item.imageUrls);
  return photos.size>=5 && [...photos].every(url=>/^https:\/\/i\.ebayimg\.com\/images\//.test(url));
}

// Allocate scarce detail lookups across the searches, skipping every known ID
// (including holds) before counting towards the existing 50-item budget.
export function discoveryIds(pages:EbayItem[][], known:ReadonlySet<string>, policy:RefreshPolicy) {
  const ids=new Set<string>();
  for(let i=0;i<Math.max(0,...pages.map(page=>page.length));i++) {
    for(const page of pages) {
      const item=page[i];
      if(!item || !/^v1\|\d+\|\d+$/.test(item.ebayItemId) || known.has(item.ebayItemId) ||
        ids.has(item.ebayItemId) || item.category!==Category.WATCH || !hasReviewPhotos(item) ||
        !meetsRefreshPolicy(item,policy)) continue;
      ids.add(item.ebayItemId);
      if(ids.size===50) return [...ids];
    }
  }
  return [...ids];
}
