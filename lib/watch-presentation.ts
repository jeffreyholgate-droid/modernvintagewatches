import type { DisplayPhoto } from './watch-photos.js';

// Normalisation is for discovery only. Keep exact references for links and email.
function searchable(value: string) {
  return value.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

export function watchMatcher(query: string) {
  const terms = query.split(/\s+/).map(searchable).filter(Boolean);
  return (...fields: (string | null | undefined)[]) => {
    if (!terms.length) return true;
    const text = fields.map(field => searchable(field ?? '')).join(' ');
    return terms.every(term => text.includes(term));
  };
}

// Only use a single explicit reference from the reviewed leading sentence.
// Other numbers can be dates, dimensions or alternative seller references.
export function preOwnedReference(description: unknown): string | undefined {
  if (typeof description !== 'string') return;
  const ref = /^\s*Reference\s+([A-Z0-9]+(?:[.\/-][A-Z0-9]+)*)\.(?:\s|$)/i.exec(description)?.[1];
  return ref && ref.length <= 48 && /\d/.test(ref) ? ref : undefined;
}

export function galleryDescription(title: string, photo: DisplayPhoto | undefined, original: boolean) {
  const studio = original ? null :
    photo?.espressoUrl ? 'Dark leather studio portrait' :
    photo?.creamUrl ? 'Cream studio portrait' :
    photo?.oak ? 'Oak Study portrait' :
    photo && (photo.mask || photo.tone !== 'original') ? 'Studio portrait' :
    null;
  const label = studio ?? 'Seller’s original photograph';
  return {
    alt: title + ' · ' + label,
    caption: studio ? studio + ' from the seller’s photograph.' : label + '.',
  };
}
