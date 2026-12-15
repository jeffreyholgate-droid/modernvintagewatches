import React, {useState} from 'react';

// Webmail customers may have no email app registered for a mailto link.
// Copy only the displayed public address, and only on an explicit click.
export default function CopyEmail({address}:{address:string}) {
  const [notice,setNotice]=useState('');
  async function copy() {
    setNotice('');
    try {
      await navigator.clipboard.writeText(address);
      setNotice('Email address copied.');
    } catch {
      setNotice('Select the email address above and choose Copy.');
    }
  }
  return <div className="flex flex-wrap items-center gap-x-3 text-sm">
    <button type="button" onClick={copy} className="min-h-11 underline underline-offset-4">Copy email address</button>
    <span role="status" className="text-stone-700">{notice}</span>
  </div>;
}
