import React, {useState} from 'react';
import {formatPence} from '../lib/cart-pricing.js';
import {fundingGap,sourcingFunds,type FundingOrder} from '../lib/sourcing-funds.js';

function amount(known:number,incomplete:boolean){
  return incomplete?(known?'At least '+formatPence(known):'Unknown'):formatPence(known);
}

export default function SourcingFunds({orders}:{orders:readonly FundingOrder[]}){
  const [budget,setBudget]=useState('');
  const funds=sourcingFunds(orders);
  const {invalid,shortfallPence}=fundingGap(funds,budget);
  const rows=[['Awaiting sourcing',funds.awaiting],['Sourcing in progress',funds.started]] as const;
  return <section aria-labelledby="funding-title" className="mt-6 border border-line bg-stone-50 p-4 sm:p-6 text-sm leading-6">
    <h2 id="funding-title" className="font-medium text-base">Sourcing cash · Sandbox history</h2>
    <p className="text-muted">Saved watch prices plus inbound postage. Recheck seller prices. Onward delivery and fees are excluded.</p>
    {funds.limited&&<p className="mt-2 text-amber-900">Only the latest 50 orders are shown. Check older commitments separately.</p>}
    {!funds.awaiting.orders&&!funds.started.orders&&!funds.review?
      <p className="mt-3">No outstanding sourcing in these records.</p>:
      <>
        <dl className="my-4 grid gap-3 sm:grid-cols-3">
          {rows.map(([label,group])=><div className="flex flex-wrap justify-between gap-x-2 sm:block" key={label}>
            <dt>{label}</dt>
            <dd className="text-lg font-medium tabular-nums">{amount(group.knownPence,!!group.missing)}</dd>
            <dd className="w-full text-xs text-muted">{group.orders} {group.orders===1?'order':'orders'} · {group.watches} {group.watches===1?'watch':'watches'}</dd>
            {group.missing>0&&<dd className="text-amber-900">{group.missing} {group.missing===1?'watch needs':'watches need'} a cost check</dd>}
          </div>)}
          <div className="flex flex-wrap justify-between gap-x-2 sm:block"><dt>Total to cover</dt>
            <dd className="text-lg font-medium tabular-nums">{amount(funds.knownPence,funds.incomplete)}</dd>
            <dd className="w-full text-xs text-muted">Includes both groups</dd>
          </div>
        </dl>
        {funds.review>0&&<p className="text-amber-900">{funds.review} paid {funds.review===1?'record needs':'records need'} review before inclusion.</p>}
        {funds.incomplete&&<p className="mb-3 text-amber-900">Full cost unknown. Resolve incomplete records before relying on the total.</p>}
        <div className="border-t border-line pt-4 flex flex-wrap items-end gap-x-6 gap-y-2">
          <label className="w-full sm:w-64">Cash set aside for both groups (£)
            <input className="mt-1 block w-full border border-line bg-white px-3 py-2 text-base" inputMode="decimal"
              autoComplete="off" value={budget} onChange={e=>setBudget(e.target.value)} aria-invalid={invalid}
              aria-describedby="funding-note funding-gap"/>
          </label>
          <p id="funding-gap" role="status" className="py-2 font-medium">
            {invalid?'Enter a positive amount or zero with up to two decimal places.':
              shortfallPence===null?'Shortfall unknown':
              'Shortfall at saved prices · '+amount(shortfallPence,funds.incomplete)}
          </p>
        </div>
        <p id="funding-note" className="mt-2 text-xs leading-5 text-muted">Temporary calculation only. Exclude pending payments and check any purchases already made. This page cannot verify available funds or authorise a purchase.</p>
      </>}
  </section>;
}
