import React from 'react';
import {publicBusiness} from '../lib/public-business.js';
import {enquiryOnly} from '../lib/release-mode.js';

export function SellerDetails({seller}:{seller:typeof publicBusiness.seller}) {
  if(!seller) return null;
  const {name,address,company}=seller;
  return <>
    <p>Modern Vintage Watches is a trading name of <strong>{name}</strong>.</p>
    <p>Business address · {address}</p>
    {company && <>
      <p>Registered in {company.jurisdiction} · Company number {company.number}</p>
      <p>Registered office · {company.office}</p>
    </>}
  </>;
}

export default function SellerFooter({profile=publicBusiness}) {
  if(!profile.seller && !profile.support) return null;
  return <address className="max-w-[77rem] mx-auto mt-7 border-t border-stone-300 pt-5 text-sm leading-6 not-italic break-words">
    <SellerDetails seller={profile.seller}/>
    {enquiryOnly && profile.support && <p className="eyebrow">Watch enquiries</p>}
    {profile.support && <a className="underline underline-offset-4 break-all max-w-full" href={'mailto:'+profile.support}>{profile.support}</a>}
  </address>;
}
