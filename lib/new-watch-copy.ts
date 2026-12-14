// Share identity checks between the curation form and the preview release.
export const newWatchLimit = 100;

function containsToken(title:string,value:string,code=false) {
  const escaped=value.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&');
  const token=code ? '[\\p{L}\\p{N}/_-]' : '[\\p{L}\\p{N}]';
  return new RegExp('(?<!'+token+')'+escaped+'(?!'+token+')','iu').test(title);
}

export function matchesBrand(title:string,brand:string) {
  return brand.length>0 && /[\p{L}\p{N}]/u.test(brand) && containsToken(title,brand);
}

export const canonical=(s:string)=>s.toUpperCase().replace(/[\s-]+/g,'');

export function matchesReference(offer:{title:string;reference?:string},reference:string) {
  return /^[A-Za-z0-9][A-Za-z0-9 ._/-]{2,39}$/.test(reference) && /\d/.test(reference)
    && (offer.reference ? canonical(offer.reference)===canonical(reference)
      : containsToken(offer.title,reference,true));
}
