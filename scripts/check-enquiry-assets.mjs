import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';

// These checks catch accidental imports or copied staff content. Never print
// bundle text, contact details or the matching value in a release log.
const privateMarker=/sk_(?:test|live)_|sk-proj-|whsec_|SUPABASE_SERVICE_ROLE_KEY|STRIPE_SECRET_KEY|STRIPE_WEBHOOK_SECRET|OPENAI_API_KEY|VERCEL_OIDC_TOKEN|x-vercel-protection-bypass|\/storage\/v1\/object\/sign\/|\/(?:admin|api)\/|chronos_admin_token|mvw-admin-auth-change|stripeSessionId|stripePaymentIntentId|test checkout/i;
const mailbox=/[a-z0-9_+.\-]{1,64}@[a-z0-9.\-]+\.[a-z]{2,}/gi;

// Inspect Vite's output before adding the local font sheet and packaging it.
export async function checkEnquiryAssets(root,profile,catalogue) {
  const assets=join(root,'assets');
  const names=await readdir(assets);
  const scripts=names.filter(name=>name.endsWith('.js'));
  const styles=names.filter(name=>name.endsWith('.css'));
  assert(scripts.length===1 && styles.length===1,'Expected one enquiry script and one application stylesheet');
  const javascript=await readFile(join(assets,scripts[0]),'utf8');
  const css=await readFile(join(assets,styles[0]),'utf8');
  const html=await readFile(join(root,'index.html'),'utf8');
  const expected=new Set([profile.VITE_MVW_SUPPORT_EMAIL,profile.VITE_MVW_PRIVACY_EMAIL]);
  for(const text of [javascript,css,html,JSON.stringify(catalogue)]) {
    assert(!privateMarker.test(text),'Unexpected private dependency or staff content');
    for(const address of text.match(mailbox)??[]) {
      assert(expected.has(address),'Unexpected mailbox in the enquiry release');
    }
  }
  const found=new Set(javascript.match(mailbox)??[]);
  assert([...expected].every(address=>found.has(address)) && javascript.includes('/collection/index.json'),
    'Missing enquiry config');
}
