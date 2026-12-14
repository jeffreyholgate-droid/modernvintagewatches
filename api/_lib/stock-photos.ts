import { getSupabase } from './db.js';
import { creamShopPreview } from './studio/preview-collection.js';
import { stockCovers } from './stock-covers.js';
import type { NewWatchListing } from '../../server/retailers/types.js';

const bucketName='mvw-new-stock-preview';
const key=(brand:string,ref:string)=>JSON.stringify([brand,ref]);
const index=new Map(stockCovers.map(([brand,ref,object])=>[key(brand,ref),object]));

// Only the exact reviewed brand and reference can obtain a short-lived cover.
// Do not accept URLs or storage paths from retail feeds, admin copy or clients.
export function stockPath(watch:Pick<NewWatchListing,'brand'|'reference'>){
  return index.get(key(watch.brand,watch.reference));
}

type Signed = {path?:string|null;signedUrl?:string|null};
type Signer = (paths:string[])=>Promise<Signed[]>;
async function signStock(paths:string[]):Promise<Signed[]> {
  const storage=getSupabase()?.storage;
  if(!storage) return [];
  const meta=await storage.getBucket(bucketName);
  if(meta.error || meta.data?.public!==false) return [];
  const signed=await storage.from(bucketName).createSignedUrls(paths,3600);
  return signed.error ? [] : signed.data;
}

export async function stockPhotos(rows:NewWatchListing[],sign:Signer=signStock):Promise<NewWatchListing[]> {
  if(!creamShopPreview() || !rows.length) return rows;
  const paths=[...new Set(rows.map(stockPath).filter((p):p is string=>!!p))];
  if(!paths.length) return rows;
  try {
    const signed=await sign(paths);
    const urls=new Map<string,string>();
    const origin=new URL(process.env.SUPABASE_URL!).origin;
    for(const {path,signedUrl} of signed){
      if(!path || !signedUrl || !paths.includes(path)) continue;
      const u=new URL(signedUrl);
      if(u.protocol==='https:' && u.origin===origin && !u.username && !u.password &&
        u.pathname==='/storage/v1/object/sign/'+bucketName+'/'+path && u.searchParams.get('token'))
        urls.set(path,signedUrl);
    }
    return rows.map(watch=>{
      const stockImage=urls.get(stockPath(watch)??'');
      return stockImage?{...watch,stockImage}:watch;
    });
  } catch {
    // An unavailable image store must not take the collection offline.
    return rows;
  }
}
