// Node 24. Offline preflight for the exact unpacked directory to be deployed.
// Never execute code from the candidate or use any of its build settings.
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {copyFile,lstat,mkdir,mkdtemp,readFile,readdir,realpath,rm,symlink,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {enquiryBuildFields} from '../lib/business-profile.ts';

const project=fileURLToPath(new URL('..',import.meta.url));
const sha=data=>createHash('sha256').update(data).digest('hex');
const digest=/^[a-f0-9]{64}$/;
const allowed={
  '':['package.json','site','vercel.json'],
  site:['assets','collection','index.html'],
  'site/assets':/^(?:index-[\w-]+\.(?:js|css)|gmt-pepsi-(?:800|1600)-[\w-]+\.jpg|[a-f0-9]{64}\.(?:woff2|css)|(?:libre-baskerville|inter)-license\.txt)$/,
  'site/collection':/^(?:index\.json|[a-f0-9]{64}\.(?:png|webp|jpeg|jpg))$/,
};
class Hold extends Error {}
function requireCheck(ok,message) { if(!ok) throw new Hold(message); }

export async function packageDigest(root){
  const entries=[];
  async function scan(dir){
    const at=join(root,dir);
    const stat=await lstat(at);
    requireCheck(stat.isDirectory() && !stat.isSymbolicLink(),'Supply the unpacked release directory. Linked directories and archive files are rejected.');
    const names=(await readdir(at)).sort();
    const rule=allowed[dir];
    requireCheck(names.length>0 && (Array.isArray(rule)
      ? JSON.stringify(names)===JSON.stringify(rule)
      : names.every(name=>rule.test(name))), 'Missing or unexpected customer package files.');
    for(const name of names){
      const file=dir?dir+'/'+name:name;
      if(Object.hasOwn(allowed,file)){await scan(file);continue;}
      const path=join(root,file);
      const info=await lstat(path);
      requireCheck(info.isFile() && info.nlink===1 && info.size>0,'Linked or empty file in customer package.');
      const bytes=await readFile(path);
      if(file==='vercel.json' || file==='site/index.html'){
        requireCheck(!/noindex|nofollow|x-robots-tag/i.test(bytes.toString('utf8')),'Protected preview detected. Rebuild with the approved seller identity.');
      }
      entries.push([file,sha(bytes)]);
    }
  }
  await scan('');
  return sha(JSON.stringify(entries));
}

// Copy only trusted build sources. Keep the original dist-enquiries, .env files,
// Git checkout, services and all deployment credentials outside the build.
async function copyCode(from,to){
  await mkdir(to,{recursive:true});
  for(const item of await readdir(from,{withFileTypes:true})){
    const src=join(from,item.name),dst=join(to,item.name);
    if(item.isDirectory())await copyCode(src,dst);
    else if(item.isFile() && /\.(?:tsx?|css|cjs)$/.test(item.name))await copyFile(src,dst);
  }
}

export async function withCleanBuild(source,reviewedIndex,input,inspect){
  let fields;
  try {fields=enquiryBuildFields(input,true);}
  catch {throw new Hold('The complete public business profile is required.');}
  const folder=resolve(source);
  requireCheck(digest.test(reviewedIndex) && sha(await readFile(join(folder,'index.json')))===reviewedIndex,
    'Reviewed collection digest missing or changed.');
  const parent=await realpath(tmpdir());
  const stage=await mkdtemp(join(parent,'mvw-enquiry-check-'));
  const modules=join(stage,'node_modules');
  let linked=false;
  try {
    for(const name of ['api','lib','pages','server'])await copyCode(join(project,name),join(stage,name));
    await mkdir(join(stage,'scripts'));
    for(const name of ['App.tsx','index.tsx','index.html','styles.css','types.ts','vite.config.ts',
      'package.json','tsconfig.json','postcss.config.cjs','tailwind.config.cjs','vercel.json','scripts/build-enquiries.mjs',
      'scripts/check-enquiry-assets.mjs',
      'pages/editorial/gmt-pepsi-800.jpg','pages/editorial/gmt-pepsi-1600.jpg']){
      await copyFile(join(project,name),join(stage,name));
    }
    await symlink(join(project,'node_modules'),modules,'junction');
    linked=true;
    const env={...fields,VERCEL_ENV:'production'};
    for(const key of ['PATH','SystemRoot','TEMP','TMP','TMPDIR'])if(process.env[key])env[key]=process.env[key];
    const child=spawnSync(process.execPath,['scripts/build-enquiries.mjs',folder,reviewedIndex],{
      cwd:stage,env,windowsHide:true,stdio:'ignore',timeout:180_000,
    });
    requireCheck(child.status===0,'Isolated production build failed. Check the reviewed inputs and locked dependencies.');
    return await inspect(join(stage,'dist-enquiries'));
  } finally {
    // Remove the dependency link separately before cleanup. Never recurse through it.
    requireCheck(dirname(stage)===parent && /^mvw-enquiry-check-[\w-]+$/.test(basename(stage)) &&
      (await realpath(stage))===stage,'Temporary build directory changed.');
    if(linked)await unlink(modules);
    await rm(stage,{recursive:true,force:true});
  }
}

export async function preflight(args,input){
  requireCheck(args.length===3 || args.length===4,
    'Use node scripts/check-enquiry-release.mjs <unpacked-release> <review-folder> <reviewed-index-sha256> [approved-package-sha256]');
  const [candidate,source,indexHash,approved]=args;
  const actual=await packageDigest(resolve(candidate));
  if(approved!==undefined)requireCheck(digest.test(approved) && approved===actual,
    'The package differs from the approved package digest.');
  const expected=await withCleanBuild(source,indexHash,input,packageDigest);
  requireCheck(actual===expected,'Candidate differs from the clean production build. Verify the contact profile, source, photographs and package files.');
  requireCheck(actual===await packageDigest(resolve(candidate)),'The package changed during verification.');
  return {digest:actual,pinned:approved!==undefined};
}

if(import.meta.main ?? (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url))){
  try{
    const result=await preflight(process.argv.slice(2),process.env);
    console.log('Package SHA-256 '+result.digest);
    if(!result.pinned){
      console.log('Review only. Record this digest with the reviewed candidate. A matching approval digest is required to pass.');
      process.exitCode=2;
    }else console.log('The package matches the clean build and supplied digest. This check does not publish anything.');
  }catch(error){
    console.error('Hold release. '+(error instanceof Hold?error.message:'Could not verify the local release. Check the unpacked files, inputs and build environment.'));
    process.exitCode=1;
  }
}
