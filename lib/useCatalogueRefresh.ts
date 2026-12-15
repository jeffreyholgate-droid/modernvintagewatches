import {useEffect, useState} from 'react';

// Recheck a long-lived storefront before its signed photo links expire.
// Hidden tabs do no polling. Restoring a cached page also checks its age.
export function useCatalogueRefresh() {
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    const maxAge = 15 * 60_000;
    let lastCheck = Date.now();
    function check() {
      if (document.hidden || Date.now() - lastCheck < maxAge) return;
      lastCheck = Date.now();
      setGeneration(value => value + 1);
    }
    const timer = window.setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pageshow', check);
    window.addEventListener('focus', check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pageshow', check);
      window.removeEventListener('focus', check);
    };
  }, []);
  return generation;
}
