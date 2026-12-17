// Produce a standalone, read-only site using only explicitly reviewed copy and
// photographs. Build outside the sales workflow, without a database credential.
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir,readdir,rename,copyFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {build} from 'vite';
import {stockCovers} from '../api/_lib/stock-covers.ts';
import {enquiryBuildFields} from '../lib/business-profile.ts';
import {checkEnquiryAssets} from './check-enquiry-assets.mjs';
import sharp from 'sharp';

const project = fileURLToPath(new URL('..',import.meta.url));
// Reviewed originals held only in the offline release. Do not ask the
// database-backed shop to sign files that are absent from its storage bucket.
const releaseCovers = [...stockCovers,
  ["Raymond Weil","2490-ST-50051","v1/a6a413218ee8a7abf55ad944e31d7388fcbf0cfa608b0fc03e4eabc0623d343f.jpeg"],
  ["Seiko","SNKK13K1","v1/7ccd52910dbb1c7bb54e0c397680109bb64b2b31c1563a4419db291c7473b7df.jpeg"],
  ["Raymond Weil","5132-STP-65181","v1/5a0f747157cb1698becaf9768b0d7eb1d8ed4b51325833fc5c0224014de2add5.jpeg"],
  ["Garmin","010-02648-31","v1/f4dc87a88c0563e6b2962cb44303afae726f7f8fb24078a2e6d19416923cbb57.jpeg"],
  ["Timex","TW2V83100","v1/eb2d8a9202800875ae52c57abe5f68dcac6072c25a01f2bcba3a736ab6c1c0cd.jpeg"],
];
const source = process.argv[2];
const approved = process.argv[3];
const sha = b=>createHash('sha256').update(b).digest('hex');
assert(source && /^[a-f0-9]{64}$/.test(approved), 'Expected a review directory and the SHA-256 of its approved index.json');
const path=resolve(source);
const outDir=join(project,'dist-enquiries');
assert(!path.startsWith(outDir),'Keep the source outside the output directory');
const profile=enquiryBuildFields(process.env,process.env.VERCEL_ENV==='production');

const content=await readFile(join(path,'index.json'));
assert.equal(sha(content),approved,'Collection changed, review it again');
const catalogue=JSON.parse(content.toString('utf8'));
const {examples,models}=catalogue;
const fields=(o,keys)=>assert.deepEqual(Object.keys(o).sort(),keys.split(' ').sort(),'Unexpected field in public collection');
fields(catalogue,'examples models');
assert(Array.isArray(examples) && examples.length && Array.isArray(models) && models.length);
const kept=new Map();
const identifiers=new Set();
let portraitBytes=0, encodedBytes=0;
async function image(url,portrait=false){
  const match=/^\/collection\/([a-f0-9]{64})\.(jpg|jpeg|png|webp)$/.exec(url);
  assert(match,'Expected a local photograph identified by its SHA-256');
  const name=url.slice('/collection/'.length);
  const bytes=await readFile(join(path,name));
  assert.equal(sha(bytes),match[1],'Photograph has changed');
  // Leave originals and reference photos byte-for-byte intact. Only use a
  // smaller portrait encoding when it reproduces every reviewed RGBA pixel.
  if(portrait && name.endsWith('.png')){
    portraitBytes+=bytes.length;
    const meta=await sharp(bytes).metadata();
    if(meta.format==='png' && meta.space==='srgb' && meta.depth==='uchar' &&
      !meta.hasProfile && !meta.orientation && !meta.pages){
      const packed=await sharp(bytes).webp({lossless:true,effort:3}).toBuffer();
      if(packed.length<bytes.length){
        const unpack=b=>sharp(b).ensureAlpha().raw().toBuffer({resolveWithObject:true});
        const [original,web]=await Promise.all([unpack(bytes),unpack(packed)]);
        if(original.info.width===web.info.width && original.info.height===web.info.height &&
          original.data.equals(web.data)){
          const webName=sha(packed)+'.webp';
          kept.set(webName,packed);
          encodedBytes+=packed.length;
          return '/collection/'+webName;
        }
      }
    }
    encodedBytes+=bytes.length;
  }
  kept.set(name,bytes);
  return url;
}
for(const item of examples){
  // A reviewed second view is an independent original, never a simulated studio cover.
  const studio=Object.hasOwn(item,'portrait');
  fields(item,'id titleBoutique description original '+(studio?'portrait':'alternate'));
  const other=studio?item.portrait:item.alternate;
  assert(/^[a-z0-9-]+$/.test(item.id) && !identifiers.has(item.id) && other!==item.original);
  identifiers.add(item.id);
  await image(item.original);
  if(studio) item.portrait=await image(item.portrait,true);
  else await image(item.alternate);
}
for(const item of models){
  fields(item,'brand model reference note stockImage');
  const key=JSON.stringify([item.brand,item.reference]);
  assert(!identifiers.has(key));
  identifiers.add(key);
  const allowed=releaseCovers.find(([brand,ref])=>brand===item.brand && ref===item.reference);
  assert(allowed && item.stockImage==='/collection/'+allowed[2].slice(3),'Photo does not match this reference');
  await image(item.stockImage);
}
for(const row of [...examples,...models]) for(const v of Object.values(row)){
  assert(typeof v==='string' && v.trim() && !/https?:|@|[<>£$]|supabase|token=|preview|sandbox|test checkout/i.test(v),'Private or unreviewed text');
}
const define=Object.fromEntries(Object.entries(profile).map(([key,value])=>['import.meta.env.'+key,JSON.stringify(value)]));
await build({root:project,mode:'enquiries',envFile:false,define,build:{outDir,emptyOutDir:true,sourcemap:false}});
const assets=await readdir(join(outDir,'assets'));
const editorial=new Map([
  ['800','2bf378b55fa145360c1c0f4e546504e1d4ef0f558dff7f78d667f1019e7ff90f'],
  ['1600','93de129a35d13556e88b06e58ebde6056f81968905bd814fcfff4e886a5fa04b'],
]);
for(const name of assets){
  if(/^index-[\w-]+\.(js|css)$/.test(name))continue;
  const size=/^gmt-pepsi-(800|1600)-[\w-]+\.jpg$/.exec(name)?.[1];
  assert(size && editorial.has(size), 'Unexpected asset in the customer bundle');
  assert.equal(sha(await readFile(join(outDir,'assets',name))),editorial.get(size),'Editorial photograph changed');
  editorial.delete(size);
}
assert.equal(editorial.size,0,'Missing editorial photograph');
await checkEnquiryAssets(outDir,profile,catalogue);
const fontRoot=join(outDir,'assets');
const fontRules=[];
for(const [pkg,family,faces] of [
  ['@fontsource-variable/inter','Inter',[['wght','normal']]],
  ['@fontsource/libre-baskerville','Libre Baskerville',[['400','normal'],['400','italic'],['700','normal']]],
]){
  const base=join(project,'node_modules',pkg);
  const slug=pkg.split('/').pop();
  await copyFile(join(base,'LICENSE'),join(fontRoot,slug+'-license.txt'));
  for(const [weight,style] of faces){
    const name=slug+'-latin-'+weight+'-'+style+'.woff2';
    const bytes=await readFile(join(base,'files',name));
    const file=sha(bytes)+'.woff2';
    await writeFile(join(fontRoot,file),bytes);
    fontRules.push("@font-face{font-family:'"+family+"';font-weight:"+(weight==='wght'?'100 900':weight)+";font-style:"+style+";font-display:swap;src:url('/assets/"+file+"') format('woff2')}");
  }
}
const fonts=fontRules.join('\n');
const fontSheet=sha(fonts)+'.css';
await writeFile(join(fontRoot,fontSheet),fonts);
const home=join(outDir,'index.html');
const page=await readFile(home,'utf8');
assert(!/https?:\/\//i.test(page),'Remote dependencies in index.html');
await writeFile(home,page.replace('</head>','    <link rel="stylesheet" href="/assets/'+fontSheet+'">\n</head>'));
await mkdir(join(outDir,'collection'));
await writeFile(join(outDir,'collection','index.json'),JSON.stringify(catalogue));
for(const [name,bytes] of kept)await writeFile(join(outDir,'collection',name),bytes);
const {headers}=JSON.parse(await readFile(join(project,'vercel.json'),'utf8'));
for(const header of headers[0].headers){
  if(header.key==='Content-Security-Policy')header.value=header.value
    .replace('img-src \'self\' https: data: blob:',"img-src 'self' data:")
    .replace(/ https:\/\/(?:fonts\.googleapis\.com|fonts\.gstatic\.com|cdnjs\.cloudflare\.com)/g,'');
}
if(!profile.VITE_MVW_SELLER_NAME)headers[0].headers.push({key:'X-Robots-Tag',value:'noindex, nofollow'});
// These files use content-derived names. Keep the HTML and catalogue fresh.
for(const source of ['/collection/:hash([a-f0-9]{64}).:ext(jpg|jpeg|png|webp)','/assets/:asset(.*).:ext(css|js|woff2|jpg)']){
  headers.push({source,headers:[{key:'Cache-Control',value:'private, max-age=31536000, immutable'}]});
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
console.log('Verified portraits: %d input bytes, %d delivered bytes',portraitBytes,encodedBytes);
