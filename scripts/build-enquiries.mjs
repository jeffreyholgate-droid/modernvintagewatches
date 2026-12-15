// Produce a standalone, read-only site using only explicitly reviewed copy and
// photographs. Build outside the sales workflow, without a database credential.
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir,readdir,rename} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {build} from 'vite';
import {stockCovers} from '../api/_lib/stock-covers.ts';
import {supportEmail} from '../lib/business-profile.ts';

const project = fileURLToPath(new URL('..',import.meta.url));
const source = process.argv[2];
const approved = process.argv[3];
const sha = b=>createHash('sha256').update(b).digest('hex');
assert(source && /^[a-f0-9]{64}$/.test(approved), 'Expected a review directory and the SHA-256 of its approved index.json');
const path=resolve(source);
const outDir=join(project,'dist-enquiries');
assert(!path.startsWith(outDir),'Keep the source outside the output directory');
const email=supportEmail(process.env.VITE_MVW_SUPPORT_EMAIL);
assert(email, 'Set a validated support address for customer enquiries');

const content=await readFile(join(path,'index.json'));
assert.equal(sha(content),approved,'Collection changed, review it again');
const catalogue=JSON.parse(content.toString('utf8'));
const {examples,models}=catalogue;
const fields=(o,keys)=>assert.deepEqual(Object.keys(o).sort(),keys.split(' ').sort(),'Unexpected field in public collection');
fields(catalogue,'examples models');
assert(Array.isArray(examples) && examples.length && Array.isArray(models) && models.length);
const kept=new Map();
const identifiers=new Set();
async function image(url){
  const match=/^\/collection\/([a-f0-9]{64})\.(jpg|jpeg|png|webp)$/.exec(url);
  assert(match,'Expected a local photograph identified by its SHA-256');
  const name=url.slice('/collection/'.length);
  const bytes=await readFile(join(path,name));
  assert.equal(sha(bytes),match[1],'Photograph has changed');
  kept.set(name,bytes);
}
for(const item of examples){
  fields(item,'id titleBoutique description original portrait');
  assert(/^[a-z0-9-]+$/.test(item.id) && !identifiers.has(item.id) && item.portrait!==item.original);
  identifiers.add(item.id);
  await image(item.original);
  await image(item.portrait);
}
for(const item of models){
  fields(item,'brand model reference note stockImage');
  const key=JSON.stringify([item.brand,item.reference]);
  assert(!identifiers.has(key));
  identifiers.add(key);
  const allowed=stockCovers.find(([brand,ref])=>brand===item.brand && ref===item.reference);
  assert(allowed && item.stockImage==='/collection/'+allowed[2].slice(3),'Photo does not match this reference');
  await image(item.stockImage);
}
for(const row of [...examples,...models]) for(const v of Object.values(row)){
  assert(typeof v==='string' && v.trim() && !/https?:|@|[<>£$]|supabase|token=|preview|sandbox|test checkout/i.test(v),'Private or unreviewed text');
}
const businessFields=['SUPPORT_EMAIL','PRIVACY_EMAIL','SELLER_TYPE','SELLER_NAME','BUSINESS_ADDRESS','RETURNS_ADDRESS'];
const define=Object.fromEntries(businessFields.map(name=>{
  const key='VITE_MVW_'+name;
  return ['import.meta.env.'+key,JSON.stringify(process.env[key]||'')];
}));
await build({root:project,mode:'enquiries',envFile:false,define,build:{outDir,emptyOutDir:true,sourcemap:false}});
const assets=await readdir(join(outDir,'assets'));
assert(assets.every(n=>/^index-[\w-]+\.(js|css)$/.test(n)), 'Unexpected chunks in the customer bundle');
const javascript=await readFile(join(outDir,'assets',assets.find(n=>n.endsWith('.js'))),'utf8');
assert(javascript.includes(email) && javascript.includes('/collection/index.json'),'Missing enquiry config');
assert(!/sk_(?:test|live)_|SUPABASE_SERVICE_ROLE_KEY|\/storage\/v1\/object\/sign\/|\/api\/auth\/login/.test(javascript),'Unexpected private dependency');
await mkdir(join(outDir,'collection'));
await writeFile(join(outDir,'collection','index.json'),content);
for(const [name,bytes] of kept)await writeFile(join(outDir,'collection',name),bytes);
const {headers}=JSON.parse(await readFile(join(project,'vercel.json'),'utf8'));
for(const header of headers[0].headers){
  if(header.key==='Content-Security-Policy')header.value=header.value.replace('img-src \'self\' https: data: blob:',"img-src 'self' data:");
}
// An explicit runtime avoids the original Vercel project's retired default.
await writeFile(join(outDir,'package.json'),JSON.stringify({private:true,engines:{node:'24.x'}}));
await writeFile(join(outDir,'vercel.json'),JSON.stringify({
  framework:null,installCommand:'',buildCommand:'',outputDirectory:'site',headers
},null,2));
await mkdir(join(outDir,'site'));
for(const file of ['index.html','collection','assets']){
  await rename(join(outDir,file),join(outDir,'site',file));
}
console.log('Checked %d examples, %d references and %d photos',examples.length,models.length,kept.size);
