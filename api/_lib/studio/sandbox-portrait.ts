import { getSupabase } from '../db.js';
import { creamShopPreview } from '../preview-scope.js';
import { photoHashPattern } from '../../../lib/watch-photos.js';

type Portrait = { itemId: string; sourceUrl: string; outputSha256: string };
type Approval = { item_id: string; cover_hash: string; source_url: string };

export function sandboxEnabled(env: NodeJS.ProcessEnv = process.env) {
  return env.VERCEL_ENV === 'preview' && env.MVW_CREAM_STOREFRONT === '1' &&
    env.CHECKOUT_ENABLED === 'true' && /^(sk|rk)_test_[A-Za-z0-9]+$/.test(env.STRIPE_SECRET_KEY ?? '') &&
    /^https:\/\/mvw-studio-preview\.vercel\.app\/?$/.test(env.PUBLIC_SITE_URL ?? '');
}

// A missing migration, a stale release or an offline database must leave the draft browse-only.
export async function sandboxApproval(): Promise<Approval | null> {
  if (!creamShopPreview() || !sandboxEnabled()) return null;
  try {
    const result = await getSupabase()?.rpc('mvw_sandbox_portrait');
    return !result?.error && Array.isArray(result?.data) && result.data.length === 1 ? result.data[0] : null;
  } catch { return null; }
}

export function approvedPortrait(cover: Portrait | undefined, approval: Approval | null) {
  return !!cover && !!approval && photoHashPattern.test(cover.outputSha256) &&
    cover.itemId === approval.item_id && cover.sourceUrl === approval.source_url &&
    cover.outputSha256 === approval.cover_hash;
}
