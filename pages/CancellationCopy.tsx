import React, {useState} from 'react';
import type {BusinessProfile} from '../lib/business-profile.js';

// Watch purchases only. Based on the Consumer Contracts Regulations 2013,
// Schedule 3, Part B. The notice goes to the trader, not the parcel depot.
const line='_'.repeat(60);
const fields=[
  'I / We cancel the contract to buy the following goods.',
  'Watch description(s)',
  line,line,'',
  'Date ordered or date received',
  line,'',
  'Full name(s) of the buyer(s)',
  line,'',
  'Postal address of the buyer(s)',
  line,line,line,'',
  'Buyer signature(s) for paper copies only',
  line,'',
  'Date of this notice',
  line,'',
  'Cross out any alternatives that do not apply.',
].join('\r\n');

// The only inputs are approved public settings. No checkout or customer data.
export function cancellationNotice({seller,returnsEmail,issues}:BusinessProfile) {
  if(issues.length || !seller || !returnsEmail) return null;
  return [
    'Modern Vintage Watches | Cancellation form','',
    'To '+seller.name+' trading as Modern Vintage Watches',
    seller.address,returnsEmail,'',fields,
  ].join('\r\n');
}

export function cancellationPreview(profile:BusinessProfile) {
  const notice=cancellationNotice(profile);
  return [
    'PRIVATE PREVIEW | FOR TESTING ONLY',
    'Use fictional details. Do not send this copy or post a watch.','',
    notice ?? ['Modern Vintage Watches | Sample cancellation form','',
      'Seller contact details are unavailable in this preview.','',fields].join('\r\n'),
  ].join('\r\n');
}

// Print only the copy when requested. Ordinary browser printing keeps the
// rest of the guide. The sheet contains plain text and never accepts input.
export function printCancellationCopy(profile:BusinessProfile,browser:Window=window) {
  const {document}=browser;
  const sheet=document.createElement('pre');
  sheet.id='mvw-cancellation-sheet';
  sheet.className='hidden';
  sheet.textContent=cancellationPreview(profile);
  const cleanup=()=>{
    document.body.classList.remove('printing-mvw-cancellation');
    sheet.remove();
    browser.removeEventListener('afterprint',cleanup);
    browser.removeEventListener('pointerdown',cleanup);
    browser.removeEventListener('keydown',cleanup);
  };
  document.body.append(sheet);
  document.body.classList.add('printing-mvw-cancellation');
  browser.addEventListener('afterprint',cleanup);
  // Some embedded browsers silently ignore print() without firing afterprint.
  browser.addEventListener('pointerdown',cleanup);
  browser.addEventListener('keydown',cleanup);
  try {browser.print();return true} catch {cleanup();return false}
}

export default function CancellationCopy({profile}:{profile:BusinessProfile}) {
  const text=cancellationPreview(profile);
  const [failed,setFailed]=useState(false);
  return <section className="border border-line p-5 space-y-3" aria-labelledby="cancellation-heading">
    <h2 id="cancellation-heading" className="font-serif text-xl tracking-tight">Cancellation form</h2>
    <p className="text-[.95rem] leading-7 text-stone-700">The form is optional. You can also tell MVW in your own words that you wish to cancel. Keep a copy of your notice.</p>
    <p className="text-sm leading-6 text-stone-700"><strong>For testing only.</strong> Use fictional details and do not send the sample. Saving or printing a copy sends nothing.</p>
    <div className="flex flex-wrap gap-x-6 text-sm">
      <a className="inline-flex items-center min-h-11 underline underline-offset-4" download="MVW-sample-cancellation-form.txt"
        href={'data:text/plain;charset=utf-8,'+encodeURIComponent(text)}>Download sample (.txt)</a>
      <button className="min-h-11 underline underline-offset-4" type="button"
        onClick={()=>setFailed(!printCancellationCopy(profile))}>Print sample</button>
    </div>
    {failed && <p role="status" className="text-sm">Printing is unavailable. Download the sample and print it from your device.</p>}
  </section>;
}
