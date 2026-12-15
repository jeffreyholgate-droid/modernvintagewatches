export type RetailEntry = {
  retailer: string;
  url: string;
  title: string;
  reference?: string;
  pricePence: number;
  rrpPence: number;
  rrpEvidence: string;
  rrpConflict?: boolean;
  inStock: boolean;
  condition: 'new';
};
export type RetailOffer = RetailEntry & { checkedAt: string };
export type RetailCandidate = { title:string; url:string; pricePence:number; previousPence:number; reference?:string };
export type RetailScan = { candidates?:RetailCandidate[]; offers: RetailOffer[]; complete: boolean; issue?: string; checked: number };
export type NewWatchCopy = {brand:string; model:string; reference:string; note:string};
export type NewWatchListing = NewWatchCopy & { estimatePence:number; stockImage?:string };
export type NewWatchReview = {
  revision:string;
  selections:Array<NewWatchCopy & {offerId:string; shown:boolean}>;
};
export type RetailQueue = {
  newPreview?: NewWatchReview;
  summary?: { checked: number; accepted: number; skipped: number };
  offers: Array<RetailOffer & {
    id: string; channel: string; retailPricePence: number | null; estimatedContributionPence?:number | null; passesMargin: boolean; stale: boolean; priority: boolean;
  }>;
  sources: Array<{ id: string; name: string; url?: string; mode?: 'scan' | 'feed' | 'import'; checkedAt?: string; complete?: boolean; issue?: string; checked?: number; accepted?: number; priority?: number; candidates?: RetailCandidate[]; setup?: string; programme?: string }>;
};
