export function creamShopPreview() {
  return process.env.VERCEL_ENV === 'preview' && process.env.MVW_CREAM_STOREFRONT === '1';
}
