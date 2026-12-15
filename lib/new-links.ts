import type {NewWatchCopy} from '../server/retailers/types.js';
type Identity = Pick<NewWatchCopy,'brand'|'reference'>;
export const newPath=(item:Identity)=>'/new/'+encodeURIComponent(item.brand)+'/'+encodeURIComponent(item.reference);
export function matchingModel<T extends Identity>(items:T[],brand?:string,ref?:string){
  return items.find(x=>x.brand===brand&&x.reference===ref);
}
