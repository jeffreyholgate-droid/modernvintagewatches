import { createHash, randomUUID } from 'node:crypto';
import { Category } from '../../types.js';
import { watchPhotoUrls } from '../../lib/watch-photos.js';
import { getItemById, getSupabase, type AppStateItem } from './db.js';

type Selection = NonNullable<AppStateItem['photoSelection']>;
type RecordData = Omit<Selection, 'version'> & { gallery: string; revision: string };
const memory = new Map<string, RecordData>();
const key = (item: AppStateItem) => 'photo-selection:' + item.id;
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const gallery = (item: AppStateItem) => digest([item.id, item.ebayItemId, item.imageUrls]);

// Use separate, service-only settings records. Never modify the default pricing
// record or change publication state just because a cover needs a better source.
async function readRecords(items: AppStateItem[]) {
  const db = getSupabase();
  if (!db) return memory;
  const records = new Map<string, RecordData>();
  const keys = [...new Set(items.map(key))];
  for (let i = 0; i < keys.length; i += 60) {
    const { data, error } = await db.from('settings').select('id,data').in('id', keys.slice(i, i + 60));
    if (error || !data) throw Error('PHOTO_SELECTION_UNAVAILABLE');
    for (const row of data) records.set(row.id, row.data);
  }
  return records;
}

function selection(item: AppStateItem, saved?: RecordData): Selection {
  const fingerprint = gallery(item);
  const version = digest([fingerprint, saved?.revision ?? null]);
  const current = saved?.gallery === fingerprint && typeof saved.revision === 'string';
  if (current && (saved.decision === 'hold' || saved.decision === 'suitable') &&
      typeof saved.note === 'string' && (saved.decision === 'hold' && saved.sourceUrl === null ||
      typeof saved.sourceUrl === 'string' && watchPhotoUrls(item.imageUrls).includes(saved.sourceUrl))) {
    return { decision: saved.decision, note: saved.note, sourceUrl: saved.sourceUrl, version };
  }
  return { decision: 'unreviewed', sourceUrl: null, version,
    note: saved ? 'The photo set has changed. Review it again.' : '' };
}

export async function withPhotoSelections(items: AppStateItem[]): Promise<AppStateItem[]> {
  const records = await readRecords(items);
  return items.map(item => ({ ...item, photoSelection: selection(item, records.get(key(item))) }));
}

export async function reviewedItem(id: string) {
  const item = await getItemById(id);
  return item ? (await withPhotoSelections([item]))[0] : null;
}

export function suitable(item: AppStateItem, source?: string) {
  const choice = item.photoSelection;
  return choice?.decision === 'suitable' && !!choice.sourceUrl &&
    (source === undefined || source === choice.sourceUrl);
}

export function matchesPublishedCover(item: AppStateItem) {
  const cover = item.photoReview?.[0]?.url ?? watchPhotoUrls(item.imageUrls)[0];
  return !!cover && suitable(item, cover);
}

export async function savePhotoSelection(item: AppStateItem, input: unknown): Promise<void> {
  const change = input as Partial<Selection> | null;
  if (item.category !== Category.WATCH || item.status !== 'ACTIVE' ||
      !change || !['suitable', 'hold'].includes(change.decision ?? '') ||
      typeof change.note !== 'string' || change.note.length > 240 || (change.decision === 'hold' && !change.note.trim()) ||
      typeof change.version !== 'string' ||
      !(change.decision === 'hold' && change.sourceUrl === null ||
        typeof change.sourceUrl === 'string' && watchPhotoUrls(item.imageUrls).includes(change.sourceUrl))) {
    throw Error('PHOTO_SELECTION_INVALID');
  }
  const id = key(item);
  const previous = (await readRecords([item])).get(id);
  if (change.version !== selection(item, previous).version) throw Error('PHOTO_SELECTION_CHANGED');
  const data: RecordData = {
    decision: change.decision!, sourceUrl: change.sourceUrl, note: change.note.trim(),
    gallery: gallery(item), revision: randomUUID(),
  };
  const db = getSupabase();
  if (!db) { memory.set(id, data); return; }
  const result = previous
    ? await db.from('settings').update({ data, updated_at: new Date().toISOString() })
        .eq('id', id).eq('data->>revision', previous.revision).select('id')
    : await db.from('settings').insert({ id, data }).select('id');
  if (result.error?.code === '23505' || (!result.error && result.data?.length !== 1)) throw Error('PHOTO_SELECTION_CHANGED');
  if (result.error) throw Error('PHOTO_SELECTION_UNAVAILABLE');
}
