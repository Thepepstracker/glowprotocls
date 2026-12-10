/* Omnisend website tracking for the Glow Lab storefront (Heather, 9 Dec 2026).
   Loads Omnisend's standard snippet so its signup forms and visitor tracking work on glowglps.com.
   Never loads on Management or other staff screens, on Zader Health, on preview or local addresses,
   or for a visitor whose browser sends the Global Privacy Control signal. */
'use strict';
(()=>{try{
 const host=location.hostname.toLowerCase();
 if(host!=='glowglps.com'&&host!=='www.glowglps.com')return;
 if(/^\/store-next\/(?:admin|packing|receiving|supply|supply-admin|partners|serumsbuild)(?:[./]|$)/.test(location.pathname))return;
 if(navigator.globalPrivacyControl===true)return;
 window.omnisend=window.omnisend||[];
 window.omnisend.push(['brandID','6ab1c4b49b0f973742e4007d']);
 window.omnisend.push(['track','$pageViewed']);
 const e=document.createElement('script');e.type='text/javascript';e.async=true;e.src='https://omnisnippet1.com/inshop/launcher-v2.js';
 const t=document.getElementsByTagName('script')[0];t.parentNode.insertBefore(e,t);
}catch{/* Tracking must never break the store. */}})();
