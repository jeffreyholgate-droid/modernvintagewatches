import type { RetailScan } from './types.js';
import { readApprovedFeed } from './approved-feed.js';

// https://www.beaverbrooks.co.uk/info/terms-and-conditions
// Orders for resale and commercial data use require separate permission.
// No requests to the consumer site or inference of RRP from crossed-out prices.
export function readBeaverbrooksFeed(raw: string | undefined, now = Date.now()): RetailScan {
  return readApprovedFeed(raw, now, true);
}

export async function scanBeaverbrooks(): Promise<RetailScan> {
  return readBeaverbrooksFeed(process.env.BEAVERBROOKS_FEED_JSON);
}
