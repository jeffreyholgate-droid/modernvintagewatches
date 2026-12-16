import React, {useState} from 'react';

// Webmail customers may have no email app registered for a mailto link.
// Let them copy the address and the same subject the email app would use.
export default function CopyEmail({address,subject}:{address:string;subject?:string}) {
  const [notice,setNotice]=useState<React.ReactNode>(null);
  async function copy(field:'address'|'subject') {
    const value=field==='subject'?subject:address;
    if(!value) return;
    setNotice(null);
    try {
      await navigator.clipboard.writeText(value);
      setNotice(field==='subject'?'Subject copied.':'Email address copied.');
    } catch {
      setNotice(field==='subject' ? <>Select the subject below and choose Copy.
        <span className="block break-words select-all">{value}</span>
      </> : 'Select the email address above and choose Copy.');
    }
  }
  return <div className="flex flex-wrap items-center gap-x-3 text-sm">
    <button type="button" onClick={()=>copy('address')} className="min-h-11 underline underline-offset-4">Copy email address</button>
    {subject && <button type="button" title={subject} onClick={()=>copy('subject')} className="min-h-11 underline underline-offset-4">Copy subject</button>}
    <span role="status" className="min-w-0 text-stone-700">{notice}</span>
  </div>;
}
