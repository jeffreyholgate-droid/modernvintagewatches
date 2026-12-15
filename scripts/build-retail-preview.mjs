// Stage the Supabase function in an isolated directory outside the checkout.
// Use the same compiler and SDK version as the store. Never bundle local env files.
import {createRequire} from 'node:module';
import {resolve,dirname} from 'node:path';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('vite'))('esbuild');
const root=resolve(process.cwd());
const output=resolve(process.argv[2]||'');
if(!process.argv[2]||output.toLowerCase().startsWith(root.toLowerCase()))throw Error('Specify a staging directory outside the checkout.');
const file=resolve(output,'supabase/functions/mvw-retail-scan/index.ts');
mkdirSync(dirname(file),{recursive:true});
const config=resolve(output,'supabase/config.toml');
if(!existsSync(config))writeFileSync(config,'project_id = "mvw-retail-preview"\n[functions.mvw-retail-scan]\nverify_jwt = true\n');
const sdk=JSON.parse(readFileSync('node_modules/@supabase/supabase-js/package.json','utf8')).version;
const result=await build({
  entryPoints:['scripts/retail-preview-edge.ts'],format:'esm',platform:'neutral',target:'es2022',bundle:true,write:false,
  external:['node:*','npm:*'],alias:{'@supabase/supabase-js':'npm:@supabase/supabase-js@'+sdk},
  define:{'process.env':'mvwRuntime'},minifySyntax:true,legalComments:'none',
  banner:{js:`const mvwRuntime={NODE_ENV:'production',VERCEL_ENV:'preview',MVW_CREAM_STOREFRONT:'1',
    SUPABASE_URL:Deno.env.get('SUPABASE_URL'),SUPABASE_SERVICE_ROLE_KEY:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')};`}
});
const source=result.outputFiles[0].text;
if(/pvgqqmzuwepgwqudbbki|sk_(?:live|test)_|Bearer eyJ|sb_secret_|^import .* from ["']https:/m.test(source))throw Error('Unexpected dependency or configuration');
writeFileSync(file,source);
console.log('Staged MVW preview scanner',source.length,'bytes. Supabase client',sdk);
