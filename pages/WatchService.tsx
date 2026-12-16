import React from 'react';
import { Link } from 'react-router-dom';
import { publicBusiness } from '../lib/public-business.js';
import { supportEmail } from '../lib/business-profile.js';
import { enquiryOnly } from '../lib/release-mode.js';
import CopyEmail from './CopyEmail.js';

function watchMessage(recipient: string | null, model: string, reference?: string) {
  if (!recipient) return null;
  // Supplier titles can be arbitrary text. Keep it on one line in a single encoded field.
  const clean = (value: string) => Array.from(value.replace(/[\u0000-\u001f\u007f\ud800-\udfff]+/gu, ' ').replace(/\s+/g, ' ').trim()).slice(0, 155).join('');
  const name = clean(model);
  const ref = reference ? clean(reference) : '';
  if (!name) return null;
  const subject = 'MVW enquiry — ' + name + (ref && !name.includes(ref) ? ' · Ref. ' + ref : '');
  return {subject, href: 'mailto:' + recipient + '?subject=' + encodeURIComponent(subject)};
}

export function enquiryHref(address: unknown, model: string, reference?: string) {
  return watchMessage(supportEmail(address), model, reference)?.href ?? null;
}

type Watch = {model: string; reference?: string};

export function WatchEnquiry({model, reference, address}: Watch & {address: string | null}) {
  const recipient = supportEmail(address);
  const message = watchMessage(recipient, model, reference);
  return <section key={message?.href ?? recipient} className="mt-6 border-t border-line pt-5 text-sm leading-relaxed" aria-label="Watch enquiry">
    {recipient ? <>
      <a className="inline-flex w-full items-center justify-center px-5 py-3.5 bg-[#172d29] hover:bg-[#284640] text-white font-medium transition-colors"
        href={message?.href ?? 'mailto:'+recipient}>Enquire about this watch</a>
      <p className="mt-3 text-stone-700">Opens your email app. You can also write to <span className="inline-block max-w-full break-all select-all">{recipient}</span>.</p>
      <CopyEmail address={recipient} subject={message?.subject}/>
      <p className="mt-2 text-stone-700">An enquiry doesn’t reserve a watch or commit you to a purchase.</p>
    </> : <p className="text-stone-700">Email enquiries are currently unavailable.</p>}
    <Link to="/ordering?topic=privacy" className="inline-flex items-center min-h-11 underline underline-offset-4">How we use your information</Link>
  </section>;
}

export default function WatchService({ model, reference }: Watch) {
  if (enquiryOnly) return <WatchEnquiry model={model} reference={reference} address={publicBusiness.support}/>;
  const href = enquiryHref(publicBusiness.support, model, reference);
  return <section className="mt-6 border-t border-line pt-5 text-sm leading-relaxed" aria-label="Delivery and returns">
    <p className="text-ink">UK delivery in an estimated 7–10 calendar days</p>
    <p className="text-muted mt-1">Our estimate includes sourcing and personal inspection. MVW covers tracked return postage.</p>
    <div className="flex flex-wrap gap-x-6 gap-y-2 mt-3">
      {href && <a href={href} className="underline underline-offset-4 py-2">Enquire about this watch</a>}
      <Link to="/ordering?topic=returns" className="underline underline-offset-4 py-2">Returns and refunds</Link>
    </div>
  </section>;
}
