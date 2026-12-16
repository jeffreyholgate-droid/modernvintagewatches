// Public build inputs only. Never source contact details from auth, customer
// or account records. Structural checks cannot verify identity or delivery.
export function supportEmail(value:unknown):string | null {
  if (typeof value !== 'string') return null;
  const address = value.trim();
  if (address.length > 254 || !/^[a-z0-9_+-]+(?:\.[a-z0-9_+-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/i.test(address)) return null;
  const [user,domain] = address.split('@');
  if(user.length > 64 || domain.split('.').some(part=>part.length>63) ||
    /(?:^|\.)(?:example\.(?:com|net|org)|invalid|example|test|localhost)$/i.test(domain)) return null;
  return address;
}

function publicText(value:unknown,limit:number) {
  if(typeof value!=='string' || /[<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value)) return null;
  const text=value.trim().replace(/ +/g,' ');
  if(text.length<2 || text.length>limit || !/\p{L}/u.test(text) ||
    /\b(?:tbd|tbc|todo|placeholder|example|dummy|unknown|changeme|your (?:name|address|company))\b|https?:|@/i.test(text)) return null;
  return text;
}

function ukAddress(value:unknown) {
  const text=publicText(value,250);
  // Require a delivery line and a UK postcode. Actual serviceability needs a human check.
  return text && /\p{L}.{3,}[ ,](?:GIR\s?0AA|[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2})\b/iu.test(text) ? text : null;
}

// Publish names only. A custom email domain does not identify its forwarder
// or mailbox host. Never build provider links from these public inputs.
function providerNames(value:unknown) {
  const input=publicText(value,240);
  if(!input) return null;
  const names=input.split(',').map(name=>name.trim());
  if(names.length>6 || names.some(name=>!publicText(name,80) ||
    !/^[\p{L}\p{N}][\p{L}\p{M}\p{N}&'’. -]*$/u.test(name) || /\.\S/u.test(name))) return null;
  return names;
}

export function checkBusinessProfile(env:Record<string,unknown>, purpose:'trading'|'enquiries'='trading') {
  const issues:string[]=[];
  function required<T>(field:string,value:T|null) {
    if(value===null) issues.push(field);
    return value;
  }
  const support=required('VITE_MVW_SUPPORT_EMAIL',supportEmail(env.VITE_MVW_SUPPORT_EMAIL));
  const privacy=env.VITE_MVW_PRIVACY_EMAIL
    ? required('VITE_MVW_PRIVACY_EMAIL',supportEmail(env.VITE_MVW_PRIVACY_EMAIL)) : support;
  function salesContact(key:string) {
    if(purpose==='enquiries') return null;
    return env[key] ? required(key,supportEmail(env[key])) : support;
  }
  const ordersEmail=salesContact('VITE_MVW_ORDERS_EMAIL');
  const returnsEmail=salesContact('VITE_MVW_RETURNS_EMAIL');
  const emailProviders=env.VITE_MVW_EMAIL_PROVIDERS
    ? required('VITE_MVW_EMAIL_PROVIDERS',providerNames(env.VITE_MVW_EMAIL_PROVIDERS)) : [];
  const kind=env.VITE_MVW_SELLER_TYPE;
  if(kind!=='sole-trader' && kind!=='limited-company') issues.push('VITE_MVW_SELLER_TYPE');
  const name=required('VITE_MVW_SELLER_NAME',publicText(env.VITE_MVW_SELLER_NAME,150));
  const address=required('VITE_MVW_BUSINESS_ADDRESS',ukAddress(env.VITE_MVW_BUSINESS_ADDRESS));
  const returns=purpose==='enquiries' ? null : required('VITE_MVW_RETURNS_ADDRESS',ukAddress(env.VITE_MVW_RETURNS_ADDRESS));
  let company:{number:string,jurisdiction:string,office:string} | null=null;
  if(kind==='limited-company') {
    const number=env.VITE_MVW_COMPANY_NUMBER;
    const jurisdiction=env.VITE_MVW_REGISTERED_IN;
    const office=required('VITE_MVW_REGISTERED_OFFICE',ukAddress(env.VITE_MVW_REGISTERED_OFFICE));
    const validNumber=typeof number==='string' && /^(?![A-Z]*0+$)(?:\d{8}|[A-Z]{2}\d{6})$/.test(number);
    const validPlace=typeof jurisdiction==='string' && ['England and Wales','Wales','Scotland','Northern Ireland'].includes(jurisdiction);
    if(!validNumber) issues.push('VITE_MVW_COMPANY_NUMBER');
    if(!validPlace) issues.push('VITE_MVW_REGISTERED_IN');
    if(validNumber && validPlace && office) company={number,jurisdiction,office};
  }
  // Keep the existing preview contact usable even if the rest is incomplete.
  // Never show a partial legal identity or a guessed return address.
  return {support,privacy,ordersEmail,returnsEmail,emailProviders,issues,
    seller:issues.length ? null : {name,address,returns,company}};
}

export type BusinessProfile=ReturnType<typeof checkBusinessProfile>;

// Only approved public fields reach the static site. A private review may omit
// the seller identity altogether. Never silently accept a partial identity.
export function enquiryBuildFields(env:Record<string,string|undefined>,requireSeller=false) {
  const type=env.VITE_MVW_SELLER_TYPE;
  const profile=checkBusinessProfile(env,'enquiries');
  const identity=env.VITE_MVW_SELLER_NAME || env.VITE_MVW_BUSINESS_ADDRESS || type==='limited-company';
  if (!profile.support || !profile.privacy || !profile.emailProviders || (type && !['sole-trader','limited-company'].includes(type)) ||
      ((requireSeller || identity) && !profile.seller)) {
    throw new Error('Invalid or incomplete public contact information. Check '+profile.issues.join(', '));
  }
  const {support,privacy,seller}=profile;
  return {
    VITE_MVW_SUPPORT_EMAIL:support,
    VITE_MVW_PRIVACY_EMAIL:privacy,
    VITE_MVW_EMAIL_PROVIDERS:profile.emailProviders.join(','),
    VITE_MVW_SELLER_TYPE:type ?? '',
    VITE_MVW_SELLER_NAME:seller?.name ?? '',
    VITE_MVW_BUSINESS_ADDRESS:seller?.address ?? '',
    VITE_MVW_COMPANY_NUMBER:seller?.company?.number ?? '',
    VITE_MVW_REGISTERED_IN:seller?.company?.jurisdiction ?? '',
    VITE_MVW_REGISTERED_OFFICE:seller?.company?.office ?? '',
  };
}
