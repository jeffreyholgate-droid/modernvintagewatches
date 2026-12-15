import type { NewWatchCopy } from '../server/retailers/types.js';

export type ModelCard = NewWatchCopy & { stockImage: string };
export type Example = {
  id: string;
  titleBoutique: string;
  description: string;
  original: string;
  portrait: string;
};

// Read only the release's same-origin files, never the private inventory.
export async function enquiryCatalogue(signal?: AbortSignal) {
  // A protected Vercel preview needs its same-origin session cookie. Never
  // follow an auth redirect or pass the session to another origin.
  const response = await fetch('/collection/index.json', { signal, credentials:'same-origin', redirect:'error' });
  if (!response.ok) throw new Error('Collection unavailable');
  const { examples, models } = await response.json() as { examples: Example[]; models: ModelCard[] };
  if (!Array.isArray(examples) || !Array.isArray(models)) throw new Error('Invalid collection');
  const items = examples.map(({id, titleBoutique, description, original, portrait}) => ({
    id, titleBoutique, description, imageUrls:[original],
    creamCover:{sourceUrl:original, imageUrl:portrait},
    category:'WATCH',
  }));
  return { items, models };
}

// Both navigation and the individual pages use the same fixed, reviewed file.
// Share it in this tab only. A component going away must not cancel another
// component's request. A failed load must always be retryable.
export function createCatalogueReader(load=enquiryCatalogue, now=Date.now) {
  type Catalogue=Awaited<ReturnType<typeof enquiryCatalogue>>;
  let cached:{value:Catalogue; expires:number}|undefined;
  let pending:Promise<Catalogue>|undefined;
  return async (signal?:AbortSignal)=>{
    signal?.throwIfAborted();
    if(cached && now()<cached.expires) return cached.value;
    if(!pending) {
      pending=load(AbortSignal.timeout(15_000)).then(value=>{
        cached={value,expires:now()+15*60_000};
        return value;
      }).finally(()=>{pending=undefined});
    }
    const catalogue=await pending;
    signal?.throwIfAborted();
    return catalogue;
  };
}

export const readReviewedCollection=/* @__PURE__ */ createCatalogueReader();
