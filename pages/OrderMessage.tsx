import React from 'react';
import { sandboxMessage } from '../lib/sandbox-message.js';

export default function OrderMessage({order}:{order:Parameters<typeof sandboxMessage>[0]}) {
  const draft=sandboxMessage(order);
  return (
    <details key={order.status+'-'+(order.operation?.revision ?? 0)} className="mt-5 border-t border-line text-sm">
      <summary className="cursor-pointer py-4 font-medium">Customer update · Sandbox draft</summary>
      {!draft ? (
        <p className="text-amber-900" role="status">A draft needs a linked test checkout with matching amounts and a recognised stage. Refresh orders and review this payment.</p>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
          <pre className="whitespace-pre-wrap break-words bg-stone-50 p-4 font-sans text-sm leading-6">{draft.message}</pre>
          <div className="space-y-3 text-sm leading-6">
            <p className="font-medium">Operator check</p>
            <p>{draft.operator}</p>
            <p className="text-muted">Refresh orders before using the draft. It reflects the saved status only. Downloading saves a local text file without sending a message or updating the order.</p>
            <a className="inline-block py-2 underline underline-offset-4"
              href={'data:text/plain;charset=utf-8,'+encodeURIComponent(draft.message)}
              download={draft.fileName}>Download sandbox draft (.txt)</a>
          </div>
        </div>
      )}
    </details>
  );
}
