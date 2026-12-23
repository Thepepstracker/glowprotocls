// Glow's existing storefront and account both re-render in place. Only the
// small entry banner loads up front. Personal data never goes into a URL.
(function(){
  'use strict';
  const appRoot=document.getElementById('app');
  if(!appRoot || typeof state==='undefined' || typeof BR!=='function' ||
    /(?:^|\.)(?:zaderhealth|peppuppy)\.com$/.test(location.hostname) ||
    /^\/store-next\/(?:admin|packing|live)(?:[/.]|$)/.test(location.pathname))return;
  const accountLink='/store-next/account?year=2026';
  let launch=new URLSearchParams(location.search).get('year')==='2026';
  let closePlayer=null,loading=null,owner=null;
  const id=()=>state.customer?.customer?.verified && state.customer.customer.id;
  const name=()=>String(state.customer?.customer?.name||'').trim().split(/\s+/)[0].slice(0,22);
  const script=(path,check)=>new Promise((ok,fail)=>{
    if(check())return ok();
    const tag=document.createElement('script');tag.src='/store-next/'+path;
    tag.onload=()=>check()?ok():fail(new Error('Recap unavailable'));
    tag.onerror=()=>{tag.remove();fail(new Error('Recap unavailable'))};
    document.head.append(tag);
  });
  const request=(expected,signal)=>fetch('/api/account/year-in-glow',{
    method:'GET',credentials:'same-origin',cache:'no-store',signal,
    headers:{'X-Store-Request':'1','X-Glow-Account':expected}
  });
  async function validate(expected){
    if(!expected||expected!==id()||BR().id!=='glow')return false;
    const token=new AbortController(),timer=setTimeout(()=>token.abort(),12000);
    try{
      const response=await request(expected,token.signal);
      if(!response.ok)return false;
      const fresh=await response.json();
      return fresh?.year===2026&&Array.isArray(fresh.top)&&id()===expected&&owner===expected;
    }finally{clearTimeout(timer)}
  }
  async function start(button,status){
    if(loading||closePlayer||!id()||BR().id!=='glow')return;
    owner=id();
    const token=loading=new AbortController();
    const timer=setTimeout(()=>token.abort(),20000);
    button.disabled=true;status.textContent='Putting your year together…';
    try{
      const [response]=await Promise.all([
        request(owner,token.signal),
        script('glow-art.js',()=>window.GlowArt2026).then(()=>script('glow-player.js',()=>window.GlowPlayer2026))
      ]);
      if(!response.ok)throw Object.assign(new Error('Account unavailable'),{status:response.status});
      const data=await response.json();
      if(token.signal.aborted||loading!==token||!id()||owner!==id()||BR().id!=='glow')return;
      if(data?.year!==2026||!Array.isArray(data.top)||!Number.isSafeInteger(data.orders))throw new Error('Invalid recap');
      const expected=owner;
      closePlayer=window.GlowPlayer2026.open({...data,firstName:name()},{
        validate:()=>validate(expected),
        onExpired:()=>{location.reload()},
        onClose:()=>{closePlayer=null;owner=null}
      });
      status.textContent='';
    }catch(e){
      status.textContent=[401,403,409].includes(e.status)?'Refresh your account and sign in again.':'Your recap couldn’t load. Check your connection and try again.';
    }finally{
      clearTimeout(timer);button.disabled=false;if(loading===token)loading=null;
    }
  }
  function refresh(){
    const glow=BR().id==='glow',account=glow&&appRoot.querySelector('#glow-card')&&id();
    if((loading||closePlayer)&&(!account||owner!==id())){
      loading?.abort();loading=null;closePlayer?.();owner=null;
    }
    const store=glow&&appRoot.querySelector('.storefront-content');
    const anchor=account?appRoot.querySelector('#glow-card'):store;
    if(!anchor||appRoot.querySelector('[data-year-glow]'))return;
    const host=document.createElement('div');host.dataset.yearGlow='2026';
    const box=host.attachShadow({mode:'open'});
    const label=account?'Play my year':'See my year';
    box.innerHTML='<style>:host{display:block;grid-column:1/-1;margin:'+(account?'14px 0 20px':'16px auto 20px;width:calc(100% - 32px);max-width:1180px')+';font:500 16px/1.3 "Helvetica Neue",Arial,sans-serif}a,button{width:100%;display:flex;align-items:center;flex-wrap:wrap;gap:12px 18px;box-sizing:border-box;color:#fff6dd;background:radial-gradient(ellipse at 10% 120%,#604619,transparent 55%),#110e0c;cursor:pointer;font:inherit;text-decoration:none;border-radius:20px;border:1px solid #553d18;padding:19px 22px;text-align:left}a:focus-visible,button:focus-visible{outline:3px solid #bf8200;outline-offset:3px}span{flex:1 1 185px}small{display:block;color:#ffce61;font-weight:700;letter-spacing:2px;font-size:11px;text-transform:uppercase;margin-bottom:4px}b{font-size:clamp(23px,5vw,35px);line-height:1.1;letter-spacing:-1px}em{font-family:Georgia,serif;font-weight:400;color:#ffd269}strong{font-size:15px;border-radius:40px;background:#ffd269;padding:11px 17px;color:#171109}button:hover strong,a:hover strong{background:#ffdf8a}p{margin:4px 0;color:inherit}p:empty{display:none}</style>'+
      (account?'<button type="button">':'<a href="'+accountLink+'">')+
      '<span><small>✦   2026  /  Glow Lab</small><b>Your Year <em>in Glow</em></b></span><strong>'+label+'  →</strong>'+
      (account?'</button>':'</a>')+'<p role="status"></p>';
    anchor.before(host);
    if(account){
      const button=box.querySelector('button'),status=box.querySelector('p');
      button.addEventListener('click',()=>start(button,status));
      if(launch){
        launch=false;const url=new URL(location.href);url.searchParams.delete('year');history.replaceState(history.state,'',url);
        start(button,status);
      }
    }
  }
  new MutationObserver(refresh).observe(appRoot,{childList:true});
  window.addEventListener('pagehide',()=>{loading?.abort();closePlayer?.()});
  refresh();
})();
