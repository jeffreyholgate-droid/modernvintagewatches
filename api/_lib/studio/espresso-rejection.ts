import { portraitStorage } from './portraits.js';

export async function assertOperatorProofAvailable(itemId: string, outputSha256: string,
  bucket?: Awaited<ReturnType<typeof portraitStorage>>) {
  const storage = bucket ?? await portraitStorage();
  const file = outputSha256 + '.json';
  const result = await storage.list(`v1/espresso-pending/${itemId}/rejected`, { search: file });
  if (result.error || !result.data) throw Error('STUDIO_STORAGE_UNAVAILABLE');
  if (result.data.some(object => object.name === file)) throw Error('ESPRESSO_PROOF_UNAVAILABLE');
}
