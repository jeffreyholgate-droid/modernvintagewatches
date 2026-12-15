import React, {useEffect, useRef} from 'react';
import {Link, useSearchParams} from 'react-router-dom';
import {useNewCollection} from '../lib/new-collection.js';
import {publicBusiness} from '../lib/public-business.js';
import type {BusinessProfile} from '../lib/business-profile.js';
import {SellerDetails} from './SellerFooter.js';
import CancellationCopy from './CancellationCopy.js';
export {supportEmail} from '../lib/business-profile.js';

const pages = [
  {key:'ordering', label:'How ordering works', to:'/ordering'},
  {key:'returns', label:'Returns and refunds', to:'/ordering?topic=returns'},
  {key:'privacy', label:'Privacy and storage', to:'/ordering?topic=privacy'},
  {key:'help', label:'Help and contact', to:'/ordering?topic=help'},
] as const;

const link = 'underline underline-offset-4 decoration-stone-400 hover:decoration-black';
const body = 'text-[.95rem] text-stone-700 leading-7';
const heading = 'font-serif text-xl tracking-tight';

function Mailbox({email}:{email:string}) {
  return <a className={link+' break-all'} href={'mailto:'+email}>{email}</a>;
}

function Support({profile}:{profile:BusinessProfile}) {
  const {support,privacy,seller}=profile;
  return <>
    <h2 className={heading}>Contact Modern Vintage Watches</h2>
    <p className={body}>{support
      ? <>For enquiries{privacy===support?', privacy requests':''} or complaints, email <Mailbox email={support}/>.</>
      : 'For help with this private preview, contact the person who shared the preview link with you.'}
      {' '}Include the model and reference if you know them. Keep card details, addresses and payment links private.</p>
    {privacy && privacy!==support && <p className={body}>For privacy requests, email <Mailbox email={privacy}/>.</p>}
    {seller && <address className={body+' not-italic break-words'}><SellerDetails seller={seller}/></address>}
  </>;
}

function OrderingGuide({available}:{available:boolean}) {
  return <>
    <section className="space-y-3">
      <h2 className={heading}>Choosing a watch</h2>
      <p className={body}>We select individual <Link className={link} to="/pre-owned">pre-owned watches</Link> from sellers on eBay. The original listing photographs show the particular watch. Where we use a studio cover, open the original to compare the dial, case, bracelet and visible wear.</p>
      {available && <p className={body}>Our <Link className={link} to="/new">new collection</Link> uses stock photographs for the model shown. Prices are estimates. These watches are available to view only.</p>}
    </section>
    <section className="space-y-3">
      <h2 className={heading}>When we source a watch</h2>
      <p className={body}>The seller keeps the watch until we buy it. Our proposed order process checks the offer before checkout and again after payment. Adding a watch to your bag won’t reserve it with the seller.</p>
      <p className={body}>If the watch sells elsewhere, we would stop the order and arrange a full refund. We would never substitute another watch without your agreement.</p>
    </section>
    <section className="space-y-3">
      <h2 className={heading}>Inspection and UK delivery</h2>
      <p className={body}>Before dispatch, we plan to check the watch in person against the reference, condition and accessories described. A payment receipt alone cannot confirm that a watch has passed inspection.</p>
      <p className={body}>Prices are in pounds sterling and include UK delivery. The preview shows no delivery dates because no watches are being dispatched.</p>
    </section>
    <p className={body}>Using the test checkout? Read the <Link className={link} to="/ordering?topic=help">payment and checkout guide</Link>.</p>
  </>;
}

function ReturnsGuide({profile}:{profile:BusinessProfile}) {
  return <>
    {profile.seller && profile.support && <section className="space-y-3">
      <h2 className={heading}>Returns enquiries</h2>
      <p className={body}>Email <Mailbox email={profile.support}/> with any questions. Please do not send a watch during the preview.</p>
      <address className={body+' not-italic break-words'}>Returns address · {profile.seller.returns}</address>
    </section>}
    <section className="space-y-3">
      <h2 className={heading}>Changing your mind</h2>
      <p className={body}>For an ordinary online watch purchase from a UK business, you can generally cancel before delivery or within 14 days starting the day after you receive the watch. You don’t need to give a reason.</p>
      <p className={body}>Tell the seller clearly that you want to cancel. Keep a copy of your message. You then have another 14 days to send the watch back. Keep proof of postage and make sure the carrier covers watches for their full value.</p>
      <p className={body}>You can inspect a watch as you would in a shop. Wearing it beyond that or altering the bracelet could reduce its value and affect your refund.</p>
    </section>
    <CancellationCopy profile={profile}/>
    <section className="space-y-3">
      <h2 className={heading}>When to expect a refund</h2>
      <p className={body}>If you cancel the whole order, the refund includes the cost of standard delivery. When you send the watch back, the seller must normally refund you within 14 days of receiving it or receiving proof you sent it, whichever comes first.</p>
      <p className={body}>For a change of mind, you can be responsible for return postage if the seller told you this before you bought the watch.</p>
    </section>
    <section className="space-y-3">
      <h2 className={heading}>A fault or a difference from the description</h2>
      <p className={body}>These rights are separate from a change of mind and apply to pre-owned watches too. Age, price and disclosed wear matter when assessing condition. If goods are faulty or misdescribed, you generally have 30 days after delivery to reject them for a refund. Rights to a repair, replacement or other remedy can continue after that.</p>
      <p className={body}>Contact the business that sold you the watch. It is responsible for reasonable return costs for faulty goods. Your statutory rights apply independently of any manufacturer’s warranty.</p>
    </section>
    <p className={body}>Read the <a className={link} href="https://www.gov.uk/accepting-returns-and-giving-refunds">UK government guidance on returns</a> or get <a className={link} href="https://www.gov.uk/consumer-protection-rights">consumer advice</a>.</p>
  </>;
}

function PrivacyGuide({profile}:{profile:BusinessProfile}) {
  return <>
    <section className="space-y-3">
      <h2 className={heading}>Your bag and checkout</h2>
      <p className={body}>Your browser saves watch names and identifiers on this device so your bag can be restored. Opening your bag refreshes prices and photographs. Remove a watch to take it out of the saved bag.</p>
      <p className={body}>Your browser also keeps a checkout reference in session storage to reopen the same attempt. Clearing site data can remove the saved bag and prevent you from resuming that checkout. It won’t cancel a payment or clear a server record.</p>
    </section>
    <section className="space-y-3">
      <h2 className={heading}>What happens in a test payment</h2>
      <p className={body}>Stripe hosts the card and delivery form. Use test details only. MVW records the selected watches, amounts, checkout identifiers and payment status in Supabase to check the order against Stripe. The card form runs on Stripe’s site.</p>
      <p className={body}>See <a className={link} href="https://stripe.com/gb/privacy">Stripe’s privacy policy</a> for information on how it handles data.</p>
    </section>
    <section className="space-y-3">
      <h2 className={heading}>Browsing the preview</h2>
      <p className={body}>Vercel hosts the website. Loading photographs and page resources can also connect your browser to services such as Supabase and eBay. These requests can share your IP address and browser details with the provider.</p>
      <p className={body}>For help accessing, correcting or removing information, {profile.privacy
        ? <>email <Mailbox email={profile.privacy}/></>
        : <Link to="/ordering?topic=help" className={link}>contact us</Link>}. You can also <a className={link} href="https://ico.org.uk/make-a-complaint/">raise a concern with the Information Commissioner’s Office</a>.</p>
    </section>
  </>;
}

const questions = [
  ['Can I buy a watch today?', 'The collection is open for browsing. Some pre-owned watches have a test checkout so you can try the process. No money changes hands and no watch will be sent.'],
  ['What details should I use at checkout?', 'Use a Stripe test card and fictional contact and UK address details. Never enter a real card or personal address.'],
  ['What if I leave checkout?', 'In the same browser tab, choose “Resume last checkout” on the return page if it’s available. A watch may remain reserved in the preview while a test session is open.'],
  ['What if the payment status is unclear?', 'Use “Check payment again” on the confirmation page. If the result is still unclear, stop and ask for help before making another attempt.'],
  ['Does a watch include a warranty, box or papers?', 'Check the individual description for included accessories. A stock photograph or original packaging alone cannot establish whether a warranty is valid or transferable.'],
] as const;

function HelpGuide({profile}:{profile:BusinessProfile}) {
  return <>
    <section className="space-y-3"><Support profile={profile}/></section>
    <section>
      <h2 className={heading}>Common questions</h2>
      <div className="mt-4 divide-y divide-stone-200 border-y border-line">
        {questions.map(([question,answer])=><details key={question}>
          <summary className="py-5 cursor-pointer text-[.95rem] font-medium">{question}</summary>
          <p className={body+' pb-5'}>{answer}</p>
        </details>)}
      </div>
    </section>
    <p className={body}>For checkout testing, use <a href="https://docs.stripe.com/testing" className={link}>Stripe’s test payment guide</a>.</p>
  </>;
}

export default function Ordering({profile=publicBusiness}:{profile?:BusinessProfile}={}) {
  const {available}=useNewCollection();
  const [search] = useSearchParams();
  const page = pages.find(entry=>entry.key===search.get('topic')) ?? pages[0];
  const headingRef = useRef<HTMLHeadingElement>(null);
  const lastPage = useRef(page.key);
  useEffect(()=>{
    if(lastPage.current!==page.key) {
      headingRef.current?.focus({preventScroll:true});
      window.scrollTo(0,0);
      lastPage.current=page.key;
    }
  },[page.key]);
  return <div className="mx-auto max-w-6xl px-6 pt-28 sm:pt-32 pb-20">
    <header className="border-b border-line pb-7">
      <p className="text-xs uppercase tracking-[.19em] text-stone-600">Modern Vintage Watches</p>
      <h1 ref={headingRef} tabIndex={-1} className="font-serif mt-4 text-3xl md:text-4xl tracking-tight focus:outline-none">{page.label}</h1>
    </header>
    <div className="grid md:grid-cols-[14rem_minmax(0,1fr)] gap-7 md:gap-14 pt-5 md:pt-10">
      <nav aria-label="Customer information" className="flex flex-wrap gap-x-5 md:block md:sticky md:top-24 self-start">
        {pages.map(({key,label,to})=><Link key={key} to={to} aria-current={key===page.key?'page':undefined}
          className="flex items-center min-h-11 text-sm text-stone-600 hover:text-black aria-[current=page]:font-semibold aria-[current=page]:text-black aria-[current=page]:underline underline-offset-4">{label}</Link>)}
      </nav>
      <article className="max-w-2xl space-y-9">
        <p className="bg-[#f6f3ed] px-5 py-4 text-sm leading-6 text-stone-800">
          {page.key==='returns'
            ? 'This guide covers general UK consumer rights. The private preview takes no real orders or payments, so there is nothing to return.'
            : 'Private preview. Orders are closed. If you try the Stripe test checkout, use test details only.'}
        </p>
        {page.key==='returns'?<ReturnsGuide profile={profile}/>:page.key==='privacy'?<PrivacyGuide profile={profile}/>:page.key==='help'?<HelpGuide profile={profile}/>:<OrderingGuide available={available}/>}
        <div className="border-t border-line pt-6 flex flex-wrap gap-5 text-sm">
          <Link to="/pre-owned" className={link}>Browse pre-owned watches</Link>
          {available && <Link to="/new" className={link}>Browse new watches</Link>}
        </div>
      </article>
    </div>
  </div>;
}
