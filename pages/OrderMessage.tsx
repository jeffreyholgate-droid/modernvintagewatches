import React from 'react';
import { sandboxMessage } from '../lib/sandbox-message.js';

function Handover({checks}:{checks:string[]}){
  const [done,setDone]=React.useState<boolean[]>([]);
  const count=done.filter(Boolean).length;
  return <fieldset className="min-w-0 space-y-3">
    <legend className="font-medium">Operator handover <span className="text-muted" aria-live="polite">· {count} of {checks.length} reviewed</span></legend>
    <p className="text-xs leading-5 text-muted">Sandbox rehearsal only. Don’t buy, dispatch or contact anyone. Ticks stay on this screen and reset on refresh or a stage change.</p>
    {checks.map((text,i)=><label key={text} className="flex items-start gap-3 cursor-pointer">
      <input className="mt-1 h-4 w-4 shrink-0 scroll-mt-24 accent-stone-800" type="checkbox" checked={!!done[i]}
        onChange={()=>setDone(current=>checks.map((_,j)=>i===j?!current[j]:!!current[j]))}/>
      <span>{text}</span>
    </label>)}
    {count>0&&<button type="button" className="scroll-mt-24 underline underline-offset-4" onClick={()=>setDone([])}>Clear ticks</button>}
  </fieldset>;
}

export default function OrderMessage({order}:{order:Parameters<typeof sandboxMessage>[0]}) {
  const draft=sandboxMessage(order);
  return (
    <details key={[order.id,order.status,order.operation?.revision,order.operation?.state].join('/')} className="mt-5 scroll-mt-24 border-t border-line text-sm">
      <summary className="cursor-pointer scroll-mt-24 py-4 font-medium">Customer update · Sandbox draft and handover</summary>
      {!draft ? (
        <p className="text-amber-900" role="status">A draft needs a linked test checkout with matching amounts and a recognised stage. Refresh orders and review this payment.</p>
      ) : (
        <div className="grid gap-6 leading-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-3">
            <pre className="whitespace-pre-wrap break-words bg-stone-50 p-4 font-sans text-sm leading-6">{draft.message}</pre>
            <p className="text-muted">This draft reflects the saved status only. Downloading saves a local text file without sending it or changing the order.</p>
            <a className="inline-block scroll-mt-24 py-2 underline underline-offset-4"
              href={'data:text/plain;charset=utf-8,'+encodeURIComponent(draft.message)}
              download={draft.fileName}>Download sandbox draft (.txt)</a>
          </div>
          <Handover checks={draft.checks}/>
        </div>
      )}
    </details>
  );
}
