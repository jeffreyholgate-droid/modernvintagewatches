import type { NewWatchCopy } from '../server/retailers/types.js';

export type ModelCard = NewWatchCopy & { stockImage: string };
export type Example = {
  id: string;
  titleBoutique: string;
  description: string;
  original: string;
} & ({portrait: string; alternate?: never} | {alternate: string; portrait?: never});

// Read only the release's same-origin files, never the private inventory.
export async function enquiryCatalogue(signal?: AbortSignal) {
  // A protected Vercel preview needs its same-origin session cookie. Never
  // follow an auth redirect or pass the session to another origin.
  const response = await fetch('/collection/index.json', { signal, credentials:'same-origin', redirect:'error' });
  if (!response.ok) throw new Error('Collection unavailable');
  const { examples, models } = await response.json() as { examples: Example[]; models: ModelCard[] };
  if (!Array.isArray(examples) || !Array.isArray(models)) throw new Error('Invalid collection');
  const items = examples.map(({id, titleBoutique, description, original, portrait, alternate}) => {
    const second = portrait ?? alternate;
    if (!original || !second || original===second || (portrait!==undefined && alternate!==undefined)) {
      throw new Error('Invalid photography');
    }
    return {
      id, titleBoutique, description, category:'WATCH',
      imageUrls:alternate ? [original,alternate] : [original],
      ...(portrait && {creamCover:{sourceUrl:original, imageUrl:portrait}}),
    };
  });
  return { items, models };
}

// Some browsers support fetch cancellation without AbortSignal's newer helpers.
function checkAborted(signal?:AbortSignal) {
  if(signal?.aborted) throw signal.reason ?? new DOMException('Request cancelled','AbortError');
}

// Both navigation and the individual pages use the same fixed, reviewed file.
// Share it in this tab only. A component going away must not cancel another
// component's request. A failed load must always be retryable.
export function createCatalogueReader(load=enquiryCatalogue, now=Date.now) {
  type Catalogue=Awaited<ReturnType<typeof enquiryCatalogue>>;
  let cached:{value:Catalogue; expires:number}|undefined;
  let pending:Promise<Catalogue>|undefined;
  async function request(){
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(new DOMException('Collection timed out','TimeoutError')),15_000);
    try {
      const value=await load(controller.signal);
      checkAborted(controller.signal);
      cached={value,expires:now()+15*60_000};
      return value;
    } finally {
      clearTimeout(timer);
    }
  }
  return async (signal?:AbortSignal)=>{
    checkAborted(signal);
    if(cached && now()<cached.expires) return cached.value;
    if(!pending) pending=request().finally(()=>{pending=undefined});
    const catalogue=await pending;
    checkAborted(signal);
    return catalogue;
  };
}

export const readReviewedCollection=/* @__PURE__ */ createCatalogueReader();
