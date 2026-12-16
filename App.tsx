import Home from './pages/Home';
import { enquiryOnly } from './lib/release-mode';

import React, { useSyncExternalStore } from 'react';
import { Routes, Route, Link, useLocation, Navigate } from 'react-router-dom';
const AdminDashboard = /* @__PURE__ */ React.lazy(()=>import('./pages/AdminDashboard'));
const AdminInventory = /* @__PURE__ */ React.lazy(()=>import('./pages/AdminInventory'));
const RetailOffers = /* @__PURE__ */ React.lazy(()=>import('./pages/RetailOffers'));
const VirtualStudio = /* @__PURE__ */ React.lazy(()=>import('./pages/VirtualStudio'));
const MattePortraits = /* @__PURE__ */ React.lazy(()=>import('./pages/MattePortraits'));
const CoverProofs = /* @__PURE__ */ React.lazy(()=>import('./pages/CoverProofs'));
const AdminOrders = /* @__PURE__ */ React.lazy(()=>import('./pages/AdminOrders'));
import PublicStore from './pages/PublicStore';
import NewWatches from './pages/NewWatches';
import './pages/collections.css';
import PublicItem from './pages/PublicItem';
const SettingsPage = /* @__PURE__ */ React.lazy(()=>import('./pages/Settings'));
const SyncStatus = /* @__PURE__ */ React.lazy(()=>import('./pages/SyncStatus'));
import AdminLogin from './pages/AdminLogin';
import Bag from './pages/Bag';
import Ordering from './pages/Ordering';
import SellerFooter from './pages/SellerFooter';
import Reviews from './pages/Reviews';
import CheckoutSuccess from './pages/CheckoutSuccess';
import CheckoutCancel from './pages/CheckoutCancel';
import { clearToken, fetchNewWatches, hasToken, subscribeAdminAuth } from './lib/api';
import { NewCollectionProvider, useNewCollection } from './lib/new-collection';
import { CartProvider, useCart } from './lib/cart';

const RequireAdmin: React.FC<{ children: React.ReactElement }> = ({ children }) => {
  const signedIn = useSyncExternalStore(subscribeAdminAuth, hasToken);
  if (!signedIn) {
    return <AdminLogin />;
  }
  return children;
};

const Navigation = () => {
  const location = useLocation();
  const signedIn = useSyncExternalStore(subscribeAdminAuth, hasToken);
  const isAdmin = location.pathname.startsWith('/admin');

  const [toolsOpen,setToolsOpen]=React.useState(false);
  React.useEffect(()=>setToolsOpen(false),[location,signedIn]);

  if (isAdmin) {
    return (
      <nav aria-label="Administration" className="admin-nav bg-stone-950 text-white border-b border-stone-800 sticky top-0 z-50"
        onKeyDown={e=>{if(e.key==='Escape'&&toolsOpen){setToolsOpen(false);document.getElementById('operator-button')?.focus()}}}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="operator-compact">
            <Link to="/admin" className="font-semibold">MVW · Dashboard</Link>
            <button id="operator-button" aria-expanded={toolsOpen} aria-controls="operator-tools" onClick={()=>setToolsOpen(value=>!value)}>{toolsOpen?'Close':'Menu'}</button>
          </div>
          <div id="operator-tools" data-open={toolsOpen} className="flex min-h-16 flex-wrap items-center justify-between gap-x-4 gap-y-3 py-3">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <Link to="/admin" className="flex items-center space-x-2">
                <span className="text-xl font-bold bg-amber-600 px-2 py-1 rounded tracking-tighter text-white">MVW</span>
                <span className="font-semibold hidden sm:inline text-stone-300 uppercase text-[10px] tracking-widest ml-2">Control Panel</span>
              </Link>
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-3">
                <Link to="/admin" className={`text-[10px] font-bold uppercase tracking-widest hover:text-amber-400 ${location.pathname === '/admin' ? 'text-amber-500' : 'text-stone-400'}`}>Dashboard</Link>
                <Link to="/admin/inventory" className={`text-[10px] font-bold uppercase tracking-widest hover:text-amber-400 ${location.pathname === '/admin/inventory' ? 'text-amber-500' : 'text-stone-400'}`}>Inventory</Link>
                <Link to="/admin/orders" className={`text-[10px] font-bold uppercase tracking-widest hover:text-amber-400 ${location.pathname === '/admin/orders' ? 'text-amber-500' : 'text-stone-400'}`}>Orders</Link>
                <Link to="/admin/sync" className={`text-[10px] font-bold uppercase tracking-widest hover:text-amber-400 ${location.pathname === '/admin/sync' ? 'text-amber-500' : 'text-stone-400'}`}>Audit Logs</Link>
                <Link to="/admin/settings" className={`text-[10px] font-bold uppercase tracking-widest hover:text-amber-400 ${location.pathname === '/admin/settings' ? 'text-amber-500' : 'text-stone-400'}`}>Settings</Link>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3"><Link to="/admin/retail" className="text-xs text-amber-400">Retail sourcing</Link>
              <Link to="/admin/studio" className="text-xs text-amber-400">Photo studio</Link>
              <Link to="/admin/proofs" aria-current={location.pathname === '/admin/proofs' ? 'page' : undefined}
                className="text-xs text-amber-400 aria-[current=page]:underline underline-offset-4">Cover proofs</Link>
              <Link to="/admin/portraits" className="text-xs text-amber-400">Portraits</Link>
              {signedIn && <button type="button" onClick={clearToken} className="text-xs text-stone-400 hover:text-white">Sign out</button>}
              <Link to="/" className="flex items-center text-[9px] text-stone-400 hover:text-white border border-stone-800 px-4 py-1 rounded-full uppercase tracking-widest transition-colors">
              <i className="fa-solid fa-eye mr-2"></i> View Boutique
              </Link>
            </div>
          </div>
        </div>
      </nav>
    );
  }

  return <PublicNavigation />;
};

function CustomerMenu(){
  const [open,setOpen]=React.useState(false);
  const button=React.useRef<HTMLButtonElement>(null);
  const wrap=React.useRef<HTMLDivElement>(null);
  const location=useLocation();
  React.useEffect(()=>{setOpen(false)},[location]);
  React.useEffect(()=>{
    if(!open)return;
    function closeOutside(event:Event){
      if(!wrap.current?.contains(event.target as Node))setOpen(false);
    }
    function escape(event:KeyboardEvent){
      if(event.key==='Escape'){setOpen(false);button.current?.focus()}
    }
    document.addEventListener('pointerdown',closeOutside);
    document.addEventListener('focusin',closeOutside);
    document.addEventListener('keydown',escape);
    return ()=>{
      document.removeEventListener('pointerdown',closeOutside);
      document.removeEventListener('focusin',closeOutside);
      document.removeEventListener('keydown',escape);
    };
  },[open]);
  return <div className="customer-menu" ref={wrap}>
    <button ref={button} type="button" aria-label="Customer information" aria-expanded={open}
      aria-controls="customer-links" onClick={()=>setOpen(value=>!value)}>
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.4">
        <path d={open?'M3 3l14 14M3 17L17 3':'M1 5h18M1 10h18M1 15h18'} />
      </svg>
    </button>
    <div id="customer-links" hidden={!open} onClick={()=>setOpen(false)}>
      <Link to="/ordering">{enquiryOnly?'Watch sourcing':'How ordering works'}</Link>
      <Link to="/reviews">Customer reviews</Link>
      {!enquiryOnly && <Link to="/ordering?topic=returns">Returns and refunds</Link>}
      <Link to="/ordering?topic=help">{enquiryOnly?'Contact us':'Help and contact'}</Link>
      <Link to="/ordering?topic=privacy">{enquiryOnly?'Privacy':'Privacy and storage'}</Link>
    </div>
  </div>;
}

const PublicNavigation: React.FC = () => {
  const cart = useCart();
  const {showNewLink}=useNewCollection();
  const {pathname,search} = useLocation();
  const topic=pathname==='/ordering'?new URLSearchParams(search).get('topic'):null;
  const preOwned=pathname==='/pre-owned'||pathname.startsWith('/item/');
  const newWatches=pathname==='/new'||pathname.startsWith('/new/');
  const pageKey=pathname+'?'+(topic ?? '');
  const previousPage=React.useRef(pageKey);
  React.useEffect(()=>{
    const title=pathname==='/ordering'? (topic==='privacy'?'Privacy':topic==='help'?'Contact us':enquiryOnly?'Watch sourcing':topic==='returns'?'Returns':'How ordering works'):
      pathname==='/reviews'?'Customer reviews':pathname==='/bag'?'Your bag':pathname.startsWith('/checkout')?'Checkout':
      newWatches?'New watches':preOwned?'Pre-owned watches':'Watch collection';
    document.title=title+' | Modern Vintage Watches';
    window.scrollTo(0,0);
    if(previousPage.current!==pageKey){
      previousPage.current=pageKey;
      document.getElementById('main-content')?.focus({preventScroll:true});
    }
  },[pathname,preOwned,newWatches,topic,pageKey]);

  return (
    <nav className="bg-page border-b border-line fixed w-full top-0 z-50 shop-navigation" aria-label="Boutique">
      <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
        <div className="shop-links">
          <Link to="/" className="text-sm font-semibold tracking-tight" aria-label="Modern Vintage Watches home">
            <span className="shop-name">Modern Vintage Watches</span><span className="shop-initials">MVW</span>
          </Link>
          <Link to="/pre-owned" className="shop-section" aria-current={preOwned?'page':undefined}>Pre-owned</Link>
          {showNewLink&&<Link to="/new" className="shop-section" aria-current={newWatches?'page':undefined}>New</Link>}
          <Link to="/ordering" className="shop-section shop-extra">{enquiryOnly?'Watch sourcing':'How ordering works'}</Link>
          <Link to="/reviews" className="shop-section shop-extra">Reviews</Link>
        </div>

        <div className="shop-tools flex items-center gap-5">
          {enquiryOnly ? <Link to="/ordering?topic=help" className="shop-section shop-enquire">Enquire</Link> :
          <Link to="/bag" className="shop-bag relative text-xs uppercase tracking-[0.25em] hover:text-black">
            Bag
            <span className="ml-2 inline-flex items-center justify-center text-[10px] border border-line px-2 py-0.5 rounded-full text-muted">
              {cart.count}
            </span>
          </Link>}
          <CustomerMenu/>
        </div>
      </div>
    </nav>
  );
};

function AdminLoginRoute() {
  const signedIn = useSyncExternalStore(subscribeAdminAuth, hasToken);
  return signedIn ? <Navigate to="/admin" replace /> : <AdminLogin />;
}

const App: React.FC = () => {
  const {pathname}=useLocation();
  const isAdmin=!enquiryOnly && pathname.startsWith('/admin');
  return (
    <CartProvider>
      <NewCollectionProvider load={isAdmin?undefined:fetchNewWatches}>
      <div className="min-h-screen flex flex-col font-sans bg-page text-black">
        <a className="skip-main" href="#main-content" onClick={event=>{event.preventDefault();document.getElementById('main-content')?.focus()}}>Skip to content</a>
        {enquiryOnly ? <PublicNavigation/> : <Navigation />}
        <main id="main-content" tabIndex={-1} className="flex-grow outline-none">
          <React.Suspense fallback={<p className="pt-28 px-6" role="status">Loading…</p>}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/pre-owned" element={<PublicStore />} />
            <Route path="/used" element={<Navigate to="/pre-owned" replace />} />
            <Route path="/new" element={<NewWatches />} />
            <Route path="/new/:brand/:code" element={<NewWatches />} />
            <Route path="/item/:id" element={<PublicItem />} />
            <Route path="/ordering" element={<Ordering />} />
            <Route path="/reviews" element={<Reviews />} />
            {enquiryOnly ? <>
              <Route path="/bag" element={<Navigate to="/ordering?topic=help" replace />} />
              <Route path="/checkout/*" element={<Navigate to="/ordering?topic=help" replace />} />
            </> : <>
            <Route path="/bag" element={<Bag />} />
            <Route path="/checkout/success" element={<CheckoutSuccess />} />
            <Route path="/checkout/cancel" element={<CheckoutCancel />} />
            <Route path="/admin/login" element={<AdminLoginRoute />} />
            <Route path="/admin" element={<RequireAdmin><AdminDashboard /></RequireAdmin>} />
            <Route path="/admin/inventory" element={<RequireAdmin><AdminInventory /></RequireAdmin>} />
            <Route path="/admin/retail" element={<RequireAdmin><RetailOffers /></RequireAdmin>} />
            <Route path="/admin/orders" element={<RequireAdmin><AdminOrders /></RequireAdmin>} />
            <Route path="/admin/studio" element={<RequireAdmin><VirtualStudio /></RequireAdmin>} />
            <Route path="/admin/proofs" element={<RequireAdmin><CoverProofs /></RequireAdmin>} />
            <Route path="/admin/portraits" element={<RequireAdmin><MattePortraits /></RequireAdmin>} />
            <Route path="/admin/sync" element={<RequireAdmin><SyncStatus /></RequireAdmin>} />
            <Route path="/admin/settings" element={<RequireAdmin><SettingsPage /></RequireAdmin>} />
            </>}
            <Route path="*" element={
              <section className="mx-auto max-w-3xl px-6 pb-24 pt-32">
                <h1 className="text-2xl">Page unavailable</h1>
                <Link to="/" className="mt-5 inline-block text-sm underline">Return to watches</Link>
              </section>
            } />
          </Routes>
          </React.Suspense>
        </main>
        <ShopFooter />
      </div>
      </NewCollectionProvider>
    </CartProvider>
  );
};

function ShopFooter(){
  const {showNewLink}=useNewCollection();
  return <footer className="shop-footer">
          <div>
            <div><Link to="/" className="boutique-name">Modern Vintage Watches</Link>
              <small>© {new Date().getFullYear()} Modern Vintage Watches</small>
              {!enquiryOnly && <Link to="/admin" className="text-muted">Admin sign in</Link>}
            </div>
            <div><p className="eyebrow">Collections</p>
              <Link to="/pre-owned">Pre-owned watches</Link>
              {showNewLink&&<Link to="/new">New watches</Link>}
              <Link to="/reviews">Customer reviews</Link>
            </div>
            <div><p className="eyebrow">Client care</p>
              <Link to="/ordering">{enquiryOnly?'Watch sourcing':'How ordering works'}</Link>
              {!enquiryOnly && <Link to="/ordering?topic=returns">Returns and refunds</Link>}
              <Link to="/ordering?topic=help">{enquiryOnly?'Contact us':'Help and contact'}</Link>
              <Link to="/ordering?topic=privacy">Privacy</Link>
            </div>
          </div>
          <SellerFooter/>
        </footer>;
}

export default App;
