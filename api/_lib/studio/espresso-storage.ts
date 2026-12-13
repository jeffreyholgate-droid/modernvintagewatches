import sharp from 'sharp';
import { getSupabase } from '../db.js';

export const espressoPath = (itemId: string, hash: string) => `${itemId}/${hash}.webp`;

/** A preview can review proofs before its separate cover release migration. */
export async function espressoReleaseReady() {
  try {
    const db = getSupabase();
    if (!db) return false;
    const [column] = await Promise.all([
      db.from('items').select('espresso_preview_cover', { head: true }).limit(1),
      espressoStorage(),
    ]);
    return !column.error;
  } catch {
    return false;
  }
}

export async function espressoStorage() {
  const storage = getSupabase()?.storage;
  if (!storage) throw Error('STUDIO_STORAGE_UNAVAILABLE');
  const { data, error } = await storage.getBucket('mvw-espresso-covers');
  if (error || data?.public !== false) throw Error('STUDIO_STORAGE_UNAVAILABLE');
  return storage.from('mvw-espresso-covers');
}

export async function catalogueWebp(master: Buffer, square = false) {
  // Accept only the lossless, already framed master represented by the proof.
  const image = sharp(master, { limitInputPixels: 1600 * 2000 });
  const meta = await image.metadata();
  if (meta.format !== 'png' || !meta.width || !meta.height || meta.width < 800 ||
      (square ? (meta.width !== meta.height || ![1024, 1280, 1600].includes(meta.width)) :
        meta.width * 5 !== meta.height * 4) || (meta.pages ?? 1) !== 1) throw Error('INVALID_FORMAT');
  return image.resize(800, square ? 800 : 1000).webp({ quality: 88, smartSubsample: true }).toBuffer();
}
