import React, {useEffect, useRef} from 'react';
import {Link, useSearchParams} from 'react-router-dom';
import {useNewCollection} from '../lib/new-collection.js';
import {publicBusiness} from '../lib/public-business.js';
import type {BusinessProfile} from '../lib/business-profile.js';
import {enquiryOnly} from '../lib/release-mode.js';
import {SellerDetails} from './SellerFooter.js';
import CancellationCopy from './CancellationCopy.js';
import CopyEmail from './CopyEmail.js';
export {supportEmail} from '../lib/business-profile.js';

const previewPages = [
  {key:'ordering', label:'How ordering works', to:'/ordering'},
  {key:'returns', label:'Returns and refunds', to:'/ordering?topic=returns'},
  {key:'privacy', label:'Privacy and storage', to:'/ordering?topic=privacy'},
  {key:'help', label:'Help and contact', to:'/ordering?topic=help'},
] as const;

const enquiryPages = [
  {key:'ordering', label:'Watch sourcing', to:'/ordering'},
  {key:'help', label:'Contact us', to:'/ordering?topic=help'},
  {key:'privacy', label:'Privacy', to:'/ordering?topic=privacy'},
] as const;

const link = 'underline underline-offset-4 decoration-stone-400 hover:decoration-black';
const body = 'text-[.95rem] text-stone-700 leading-7';
const heading = 'font-serif text-xl tracking-tight';

function Mailbox({email}:{email:string}) {
  return <a className={link+' break-all'} href={'mailto:'+email}>{email}</a>;
}

function EmailProviders({profile}:{profile:BusinessProfile}) {
  const names=profile.emailProviders;
  if(!names?.length) return null;
  // Describe the MVW route only when the configured providers match it.
  // Never derive a destination or a URL from the mailbox address.
  const providers=new Set(names.map(name=>name.toLowerCase()));
  const sendsViaMailjet=providers.has('mailjet');
  if(providers.has('forward email') && providers.has('google') &&
    providers.size===(sendsViaMailjet?3:2)) {
    return <p className={body+' break-words'}>
      <a className={link} href="https://forwardemail.net/en/privacy">Forward Email</a> routes your message to our business mailbox, hosted by Google.
      {sendsViaMailjet && <> We may use <a className={link} href="https://www.mailjet.com/legal/privacy-policy/">Mailjet</a> to send individual replies.</>}
    </p>;
  }
  return <p className={body+' break-words'}>We use {new Intl.ListFormat('en-GB').format(names)} to handle email.</p>;
}

type GuideContent = {topic:string; profile:BusinessProfile; available:boolean};

function EnquiryInformation({topic,profile,available}:GuideContent) {
  const {support,seller}=profile;
  const privacy=profile.privacy ?? support;
  const gmailFallback=!profile.emailProviders?.length && support?.toLowerCase().endsWith('@gmail.com');
  const usesGoogle=gmailFallback || profile.emailProviders?.some(name=>/^(google( workspace)?|gmail)$/i.test(name));
  if(topic==='privacy') return <>
    <section className="space-y-3">
      <h2 className={heading}>Your email enquiry</h2>
      {seller && <address className={body+' not-italic break-words'}><SellerDetails seller={seller}/></address>}
      <p className={body}>An enquiry link opens a draft in your email app. The subject identifies the watch and, where we have a single model reference, includes that reference. You can edit the draft before sending it.</p>
      <p className={body}>Modern Vintage Watches uses your email address, any name you provide and the contents of your message to answer your enquiry.{gmailFallback && <> Our mailbox is hosted by <a className={link} href="https://policies.google.com/privacy">Google</a>.</>} Please leave out payment details, identity documents and your home address.</p>
      <EmailProviders profile={profile}/>
    </section>
    <section className="space-y-3">
      <h2 className={heading}>Why we use your details</h2>
      <p className={body}>If you ask for a quote, we use your details to take the steps you request before a possible purchase. For general questions, we rely on our legitimate interest in answering messages. We check availability with suppliers using the watch details alone.</p>
      <p className={body}>You can browse without contacting us. We need a reply address to answer you. We keep correspondence while we work on your request and any agreed follow-up. Once that ends, we delete it unless we need a record to resolve a dispute or meet a legal obligation.</p>
    </section>
    <section className="space-y-3">
      <h2 className={heading}>When you browse</h2>
      <p className={body}>Vercel hosts our pages, watch photographs and fonts. Your browser sends your IP address and browser details to Vercel when it requests these files. We don’t use advertising or analytics cookies on this site.</p>
    </section>
    <section className="space-y-3">
      <h2 className={heading}>Where your information goes</h2>
      <p className={body}>We rely on our legitimate interest in keeping the site secure and available. Our providers may process information outside the UK. Read about the safeguards used by <a className={link} href="https://vercel.com/legal/privacy-notice">Vercel</a>{usesGoogle && <> and <a className={link} href="https://policies.google.com/privacy/frameworks?hl=en-GB">Google</a></>} or contact us for details.</p>
    </section>
    <section className="space-y-3">
      <h2 className={heading}>Your choices and rights</h2>
      {privacy && <p className={body}>Email <Mailbox email={privacy}/> to ask for a copy, correction or deletion of your information. You can also ask us to restrict its use, object to processing based on legitimate interests or request a portable copy where that right applies.</p>}
      <p className={body}>You can also <a className={link} href="https://ico.org.uk/make-a-complaint/">raise a concern with the Information Commissioner’s Office</a>.</p>
    </section>
  </>;

  if(topic==='help') return <>
    <section className="space-y-3">
      <h2 className={heading}>Tell us what you’re looking for</h2>
      {support ? <p className={body}>Email <Mailbox email={support}/> with the model or a link to the watch. If you have a reference number, include it so we can distinguish between similar versions.</p>
        : <p className={body}>Email enquiries are currently unavailable.</p>}
      {support && <CopyEmail address={support}/>}
      <p className={body}>If you haven’t settled on a model, tell us which details matter to you. Case size, dial colour and a preference for a bracelet or strap are useful starting points.</p>
      {seller && <address className={body+' not-italic break-words'}><SellerDetails seller={seller}/></address>}
    </section>
    <section className="space-y-3">
      <h2 className={heading}>Before sending</h2>
      <p className={body}>We only take enquiries. Please keep payment details and personal documents out of your message. Read <Link className={link} to="/ordering?topic=privacy">how we use your information</Link>.</p>
    </section>
  </>;

  return <>
    <section className="space-y-3">
      <h2 className={heading}>Finding a particular watch</h2>
      <p className={body}>We look for watches offered by UK jewellers and sellers on eBay. If a particular model catches your eye, tell us which reference or features you’d like us to look for.</p>
      <p className={body}>The watches shown are examples and availability can change. An enquiry doesn’t reserve a watch. We don’t accept orders or payments on this site.</p>
    </section>
    <section className="space-y-3">
      <h2 className={heading}>Reading the photographs</h2>
      <p className={body}>For pre-owned watches, look closely at the seller’s original photographs. Where we show a studio portrait, compare it with the original for signs of wear on the bezel, lugs and bracelet.</p>
      {available && <p className={body}>Stock photographs in the new collection illustrate the model. They don’t identify an individual watch or confirm availability.</p>}
    </section>
    <section className="space-y-3">
      <h2 className={heading}>Make an enquiry</h2>
      {support ? <p className={body}>Use the enquiry link on a watch page or email <Mailbox email={support}/>. Include the reference if you know it and any questions about the watch.</p>
        : <p className={body}>Email enquiries are currently unavailable.</p>}
    </section>
  </>;
}

function Support({profile}:{profile:BusinessProfile}) {
  const {support,privacy,seller,ordersEmail,returnsEmail}=profile;
  return <>
    <h2 className={heading}>Contact Modern Vintage Watches</h2>
    <p className={body}>{support
      ? <>For enquiries{privacy===support?', privacy requests':''} or complaints, email <Mailbox email={support}/>.</>
      : 'For help with this private preview, contact the person who shared the preview link with you.'}
      {' '}For watch enquiries, include the model and reference if you know them. Keep card details, addresses and payment links private.</p>
    {support && ordersEmail && ordersEmail!==support && <p className={body}>For order questions, email <Mailbox email={ordersEmail}/>.</p>}
    {seller && returnsEmail && returnsEmail!==support && <p className={body}>For returns and cancellations, email <Mailbox email={returnsEmail}/>.</p>}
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
      <h2 className={heading}>Availability and sourcing</h2>
      <p className={body}>When orders open, we’ll source your pre-owned watch after you order. We’ll check availability before checkout and again before buying it from the seller. Adding a watch to your bag won’t reserve it with the seller.</p>
      <p className={body}>If the watch sells elsewhere, we’ll let you know and refund any payment for it in full. We won’t substitute another watch without your agreement. A test checkout never buys a watch.</p>
    </section>
    <section className="space-y-3">
      <h2 className={heading}>Personal inspection</h2>
      <p className={body}>MVW’s owner will personally inspect each watch before dispatch, checking its reference, condition and included accessories against the listing.</p>
    </section>
    <section className="space-y-3">
      <h2 className={heading}>UK delivery</h2>
      <p className={body}>Prices are in pounds sterling and include UK delivery. We estimate <strong>7–10 calendar days from order to delivery</strong>, including sourcing and inspection. We can’t guarantee a specific arrival date.</p>
      <p className={body}>For eligible watches and destinations, we plan to use Royal Mail Special Delivery. Its next working day service applies only to the final journey from MVW to you, subject to posting times and postcode restrictions.</p>
      <p className={body}>Read about <Link className={link} to="/ordering?topic=returns">tracked returns and refunds</Link>.</p>
    </section>
    <p className={body}>Using the test checkout? Read the <Link className={link} to="/ordering?topic=help">payment and checkout guide</Link>.</p>
  </>;
}

function ReturnsGuide({profile}:{profile:BusinessProfile}) {
  return <>
    <section className="space-y-3">
      <h2 className={heading}>Changing your mind</h2>
      <p className={body}>For an online watch order, you can generally cancel before delivery or within <strong>14 days</strong> starting the day after you receive the watch. If one order arrives in separate deliveries, count from the day after the last item arrives. You don’t need to give a reason.</p>
      <p className={body}>Tell MVW clearly that you want to cancel and keep a copy of your message. You then have another 14 days to send the watch back. Send it promptly and keep proof of postage.</p>
      <p className={body}>You can inspect the watch as you would in a shop. If further handling, such as wearing it out or altering the bracelet, reduces its value, your refund may reflect that loss.</p>
    </section>
    <section className="space-y-3">
      <h2 className={heading}>Tracked returns at our expense</h2>
      <p className={body}>When orders open, MVW will pay for tracked return postage, including when you change your mind. Contact us for the return instructions and the correct address before posting.</p>
      <p className={body}>For questions about this policy, {profile.seller && profile.returnsEmail
        ? <>email <Mailbox email={profile.returnsEmail}/></>
        : <Link className={link} to="/ordering?topic=help">contact MVW</Link>}. Please do not send a watch during the preview.</p>
      {profile.seller && <address className={body+' not-italic break-words'}>Returns address · {profile.seller.returns}</address>}
    </section>
    <CancellationCopy profile={profile}/>
    <section className="space-y-3">
      <h2 className={heading}>Refunds after cancellation</h2>
      <p className={body}>If you cancel the whole order, the refund includes standard delivery. We’ll use your original payment method unless you agree otherwise. There’s no refund fee.</p>
      <p className={body}>We’ll refund you promptly and within 14 days of receiving the watch back or receiving proof you sent it, whichever comes first. If we haven’t sent it yet or we offer to collect it, the 14 days run from the day after you tell us you’re cancelling.</p>
    </section>
    <section className="space-y-3">
      <h2 className={heading}>A fault or a difference from the description</h2>
      <p className={body}>Contact MVW if a watch arrives faulty or differs from its description. Your statutory rights apply to pre-owned watches too. Age, price and disclosed wear matter when assessing condition.</p>
      <p className={body}>You generally have <strong>30 days</strong> after delivery to reject a faulty or misdescribed watch for a refund. After that, you can usually ask for a repair or replacement at our expense. If neither is possible, an attempt fails or the remedy takes too long or causes significant inconvenience, you may be entitled to a price reduction or a final right to reject the watch.</p>
      <p className={body}>For a valid rejection, we’ll refund you promptly and within 14 days starting on the day we agree you’re entitled to a refund.</p>
      <p className={body}>MVW offers no additional warranty. Your statutory rights are unaffected, whether or not a manufacturer’s warranty applies.</p>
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
      <EmailProviders profile={profile}/>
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
  ['Does a watch include a warranty, box or papers?', 'MVW offers no additional warranty. Your statutory rights are unaffected. Check the listing for the box, papers and any confirmed manufacturer’s warranty.'],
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

function PreviewInformation({topic,profile,available}:GuideContent) {
  return <>
    <p className="bg-[#f6f3ed] px-5 py-4 text-sm leading-6 text-stone-800">
      {topic==='returns'
        ? 'Private preview. This guide covers general UK consumer rights and MVW’s planned returns service. We take no real orders or payments. Please do not post anything.'
        : 'Private preview. Orders are closed. If you try the Stripe test checkout, use test details only.'}
    </p>
    {topic==='returns'?<ReturnsGuide profile={profile}/>:topic==='privacy'?<PrivacyGuide profile={profile}/>:topic==='help'?<HelpGuide profile={profile}/>:<OrderingGuide available={available}/>}
  </>;
}

export function EnquiryGuide({profile=publicBusiness}:{profile?:BusinessProfile}={}) {
  return <GuideLayout profile={profile} pages={enquiryPages} Content={EnquiryInformation}/>;
}

export default function Ordering({profile=publicBusiness}:{profile?:BusinessProfile}={}) {
  if(enquiryOnly) return <EnquiryGuide profile={profile}/>;
  return <GuideLayout profile={profile} pages={previewPages} Content={PreviewInformation}/>;
}

function GuideLayout({profile,pages,Content}:{
  profile:BusinessProfile; pages:typeof enquiryPages | typeof previewPages; Content:React.ComponentType<GuideContent>;
}) {
  const {showNewLink}=useNewCollection();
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
        <Content topic={page.key} profile={profile} available={showNewLink}/>
        <div className="border-t border-line pt-6 flex flex-wrap gap-5 text-sm">
          <Link to="/pre-owned" className={link}>Browse pre-owned watches</Link>
          {showNewLink && <Link to="/new" className={link}>Browse new watches</Link>}
        </div>
      </article>
    </div>
  </div>;
}
