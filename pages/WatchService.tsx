import React from 'react';
import { Link } from 'react-router-dom';
import { publicBusiness } from '../lib/public-business.js';
import { supportEmail } from '../lib/business-profile.js';

export function enquiryHref(address: unknown, model: string, reference?: string) {
  const recipient = supportEmail(address);
  if (!recipient) return null;
  // Supplier titles can be arbitrary text. Keep it on one line in a single encoded field.
  const clean = (value: string) => Array.from(value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, 155).join('');
  const name = clean(model);
  const ref = reference ? clean(reference) : '';
  if (!name) return null;
  const subject = 'MVW enquiry — ' + name + (ref && !name.includes(ref) ? ' · Ref. ' + ref : '');
  return 'mailto:' + recipient + '?subject=' + encodeURIComponent(subject);
}

export default function WatchService({ model, reference }: {model: string; reference?: string}) {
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
