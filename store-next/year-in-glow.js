// Your Year in Glow: its own place in the account, the storefront invitation, and the page the email opens.
// Jonah, 23 Dec 2026: customers without the app get an email. It walks them through adding the app, and the first time they
// open the app it signs them in by itself (?hi=, see app-link.cjs on the server). The story plays only in the app ("i only want
// people to see it in the app"): everywhere else its buttons lead to the steps for adding it.
// Only this file loads up front. No order details, names or emails ever go into a URL.
(function(){
  'use strict';
  const appRoot=document.getElementById('app');
  if(!appRoot || typeof state==='undefined' || typeof BR!=='function' ||
    /(?:^|\.)(?:zaderhealth|peppuppy)\.com$/.test(location.hostname) ||
    /^\/store-next\/(?:admin|packing|live)(?:[/.]|$)/.test(location.pathname))return;
  const accountLink='/store-next/account?year=2026',SEEN='glow_year_2026',GO='glow_year_go';
  const inApp=()=>typeof STORE_APP!=='undefined'&&STORE_APP===true;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const note=(key,value)=>{try{if(value===undefined)return localStorage.getItem(key)||'';localStorage.setItem(key,value)}catch{}return ''};
  const once=(key,value)=>{try{if(value===undefined)return sessionStorage.getItem(key)||'';if(value===null)sessionStorage.removeItem(key);else sessionStorage.setItem(key,value)}catch{}return ''};
  const HI=(new URLSearchParams(location.search).get('hi')||'').match(/^[A-Za-z0-9_-]{43}$/)?.[0]||'',KEPT='glow_hi',DONE='glow_hi_done';
  // It closed at midnight Eastern going into 2027 (Jonah). No card, no invitation and no story after that. The personal link in
  // the email still signs its owner in to the app, without a word about the story.
  if(Date.now()>=Date.parse('2027-01-01T00:00:00-05:00')){
    const url=new URL(location.href),had=['hi','year'].filter(k=>url.searchParams.has(k));
    if(had.length){had.forEach(k=>url.searchParams.delete(k));history.replaceState(history.state,'',url)}
    once(GO,null);
    if(HI&&inApp()&&note(DONE)!==HI.slice(0,12))api('/api/account/app-link',{token:HI,where:'app'})
      .then(out=>{note(DONE,HI.slice(0,12));if(!out?.kept)location.reload()}).catch(e=>{if(/used or has expired/.test(e.message))note(DONE,HI.slice(0,12))});
    return;
  }
  let launch=new URLSearchParams(location.search).get('year')==='2026';
  if(launch){
    const url=new URL(location.href);url.searchParams.delete('year');history.replaceState(history.state,'',url);
    // Signing in with Google can reload the page. The wish to play survives that.
    if(inApp())once(GO,'1');
  }else if(inApp()&&once(GO)&&/\/store-next\/account\/?$/.test(location.pathname))launch=true;
  let closePlayer=null,loading=null,owner=null,closeDoor=null;
  const id=()=>state.customer?.customer?.verified && state.customer.customer.id;
  const name=()=>String(state.customer?.customer?.name||'').trim().split(/\s+/)[0].slice(0,22);
  const waiting=new Map();
  const script=(path,check)=>{
    if(check())return Promise.resolve();
    if(!waiting.has(path))waiting.set(path,new Promise((ok,fail)=>{
      const tag=document.createElement('script');tag.src='/store-next/'+path;
      tag.onload=()=>check()?ok():fail(new Error('Recap unavailable'));
      tag.onerror=()=>{tag.remove();waiting.delete(path);fail(new Error('Recap unavailable'))};
      document.head.append(tag);
    }));
    return waiting.get(path);
  };
  const art=()=>script('glow-art.js',()=>window.GlowArt2026);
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
  async function start(button,status,first){
    if(!inApp()){toApp(button);return}
    if(loading||closePlayer||!id()||BR().id!=='glow')return;
    owner=id();
    const token=loading=new AbortController();
    const timer=setTimeout(()=>token.abort(),20000);
    button.disabled=true;status.textContent='Putting your year together…';
    try{
      const [response]=await Promise.all([
        request(owner,token.signal),
        art().then(()=>script('glow-player.js',()=>window.GlowPlayer2026))
      ]);
      if(!response.ok)throw Object.assign(new Error('Account unavailable'),{status:response.status});
      const data=await response.json();
      if(token.signal.aborted||loading!==token||!id()||owner!==id()||BR().id!=='glow')return;
      if(data?.year!==2026||!Array.isArray(data.top)||!Number.isSafeInteger(data.orders))throw new Error('Invalid recap');
      const expected=owner;
      once(GO,null);
      closePlayer=window.GlowPlayer2026.open({...data,firstName:name()},{
        start:first,
        validate:()=>validate(expected),
        onExpired:()=>{location.reload()},
        onClose:()=>{closePlayer=null;owner=null;note(SEEN,'seen');words()}
      });
      status.textContent='';
    }catch(e){
      status.textContent=[401,403,409].includes(e.status)?'Refresh your account and sign in again.':'Your year couldn’t load. Check your connection and try again.';
    }finally{
      clearTimeout(timer);button.disabled=false;if(loading===token)loading=null;
    }
  }

  // ---- the living landscape ----
  // The bee hovers while the scenery changes every few seconds. It rests when it is off screen, behind the story or
  // when the phone asks for less motion.
  const tour=['dawn','sakura','island','balloons','lavender','orchard','garden','aurora'];
  function landscape(canvas,ghost,spot){
    const c=canvas.getContext('2d');let at=0,since=0,last=0,time=0,next=0,visible=true,raf=0;
    const watch=typeof IntersectionObserver==='function'?new IntersectionObserver(list=>{visible=list.at(-1).isIntersecting;if(visible)wake()},{rootMargin:'60px'}):null;
    watch?.observe(canvas);
    const quiet=()=>document.hidden||!visible||closePlayer||(closeDoor&&!canvas.dataset.door);
    function paint(){
      const W=canvas.clientWidth,H=canvas.clientHeight;if(!W||!H)return;
      const d=Math.min(2,window.devicePixelRatio||1),w=Math.round(W*d),h=Math.round(H*d);
      if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
      const s=spot(W,H),k=w/s.w;
      c.setTransform(k,0,0,k,0,0);window.GlowArt2026.vista(c,tour[at],s.w,h/k,time,s.bee,reduced);
    }
    function step(now){
      raf=0;
      if(!canvas.isConnected){watch?.disconnect();return}
      if(quiet())return;
      if(now-last>=30){
        const ms=last?Math.min(now-last,100):0;last=now;time+=ms/1000;since+=ms;
        // Paint the coming landscape one layer at a time, then melt into it.
        if(since>5000&&next<3&&since>5000+next*260)next=window.GlowArt2026.ready(c,tour[(at+1)%tour.length],next+1);
        if(since>9500&&next>=3){
          ghost.width=canvas.width;ghost.height=canvas.height;ghost.getContext('2d').drawImage(canvas,0,0);
          at=(at+1)%tour.length;since=0;next=0;
          ghost.animate?.([{opacity:1},{opacity:0}],{duration:1600,easing:'ease-in-out',fill:'both'});
        }
        paint();
      }
      raf=requestAnimationFrame(step);
    }
    function wake(){if(reduced){paint();return}if(!raf){last=0;raf=requestAnimationFrame(step)}}
    document.addEventListener('visibilitychange',()=>{if(!document.hidden&&canvas.isConnected)wake()});
    if(typeof ResizeObserver==='function')new ResizeObserver(()=>{if(canvas.isConnected)paint()}).observe(canvas);
    canvas.wake=wake;wake();
  }
  const FONT='"Helvetica Neue",Arial,sans-serif',SERIF='Georgia,"Times New Roman",serif';
  const base=`*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}[hidden]{display:none!important}
button,a{font:inherit;color:inherit;cursor:pointer;text-decoration:none;border:0;background:none;margin:0;touch-action:manipulation}
button:focus-visible,a:focus-visible{outline:3px solid #ffd269;outline-offset:3px}
canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
.ghost{opacity:0;pointer-events:none}
.gold{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:54px;padding:14px 30px;border-radius:99px;background:linear-gradient(180deg,#ffe08a,#ffc93f);color:#1b1206;font-size:17px;font-weight:800;letter-spacing:-.1px;box-shadow:0 10px 30px #0006,inset 0 1px 0 #fff8;transition:transform .16s,filter .16s}
.gold:hover{filter:brightness(1.05)}.gold:active{transform:scale(.97)}.gold:disabled{opacity:.7}
h2{margin:0;font-weight:900;letter-spacing:-.035em;line-height:.93;color:#fffaf0}
em{display:block;font:italic 400 1.06em/1 ${SERIF};letter-spacing:-.03em;color:#ffd269}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}`;
  const play='<svg width="15" height="16" viewBox="0 0 15 16" fill="currentColor" aria-hidden="true"><path d="M1.5 1.3v13.4c0 .6.7 1 1.2.7l11-6.7c.5-.3.5-1 0-1.4l-11-6.7c-.5-.3-1.2.1-1.2.7z"/></svg>';

  // ---- its own place in the account ----
  const homeCss=base+`
:host{display:block;margin:6px 0 24px;font:500 16px/1.4 ${FONT};color:#fff6dd}
.home{position:relative;isolation:isolate;overflow:hidden;border-radius:28px;background:#180f20;height:min(500px,120vw);min-height:410px;box-shadow:0 1px 0 #fff3 inset,0 22px 54px -20px #2b153099}
.home:after{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;box-shadow:inset 0 0 0 1px #ffe2a02e}
.shade{position:absolute;inset:0;background:linear-gradient(180deg,#150c1cd9,#150c1c8c 27%,#150c1c00 47%,#150c1c00 57%,#150c1cc9 80%,#150c1cf2)}
.in{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;text-align:center;padding:22px 20px 18px}
.tag{font-size:11px;font-weight:800;letter-spacing:2.6px;text-transform:uppercase;color:#ffdc88;margin:0 0 13px}
h2{font-size:clamp(43px,13.2vw,58px)}
.space{flex:1}
.line{margin:0 0 15px;font-size:15.5px;line-height:1.42;color:#fff3dc;max-width:21em;text-shadow:0 1px 12px #0009}
.acts{width:100%;display:grid;justify-items:center}.gold{width:100%;max-width:360px}
.more{display:flex;gap:10px;width:100%;max-width:360px;margin-top:10px}
.more button{flex:1;white-space:nowrap;min-height:46px;border-radius:99px;font-size:14.5px;font-weight:700;background:#ffffff1f;border:1px solid #ffffff3d;backdrop-filter:blur(9px);-webkit-backdrop-filter:blur(9px)}
.status{margin:9px 0 0;font-size:14px;color:#ffe29a}.status:empty{display:none}
@media(min-width:760px){.home{height:400px;min-height:0}.shade{background:linear-gradient(90deg,#150c1cf0,#150c1cc4 34%,#150c1c1f 62%,#150c1c00)}
.in{align-items:flex-start;text-align:left;padding:38px 42px 34px}h2{font-size:66px}.line{font-size:16.5px;margin-bottom:18px}.gold,.more{width:auto;max-width:none}.more button{padding:0 22px}.acts{width:auto;display:flex;align-items:center;gap:12px}.more{margin:0}}`;
  function words(){
    for(const host of document.querySelectorAll('[data-year-glow]')){
      const label=host.shadowRoot?.querySelector('[data-label]');if(label&&inApp()&&note(SEEN)==='seen')label.textContent='Play it again';
    }
  }
  function home(anchor){
    const host=document.createElement('section');host.dataset.yearGlow='2026';host.setAttribute('aria-label','Your Year in Glow');
    const box=host.attachShadow({mode:'open'}),app=inApp();
    box.innerHTML='<style>'+homeCss+'</style><div class="home"><canvas aria-hidden="true"></canvas><canvas class="ghost" aria-hidden="true"></canvas><div class="shade"></div><div class="in">'+
      '<p class="tag">✦ &nbsp;'+(app?'Your 2026 premiere':'Only in the Glow Lab app')+'</p><h2>Your Year <em>in Glow</em></h2><div class="space"></div>'+
      '<p class="line">Your orders, your favorites and your Glow personality'+(app?'. Follow the bee.':' are waiting for you in the app.')+'</p>'+
      '<div class="acts"><button type="button" class="gold">'+(app?play:'')+'<span data-label>'+(app?'Play my year':'Watch it in the app')+'</span></button>'+(app?'<div class="more"><button type="button" value="share">My card</button><button type="button" value="stats">My stats</button></div>':'')+'</div>'+
      '<p class="status" role="status"></p></div></div>';
    // Until they have watched it, it is the first thing on the page. After that it lives just under their name.
    (note(SEEN)==='seen'||!app?anchor:appRoot.querySelector('.acct-head')||anchor).before(host);
    const main=box.querySelector('.gold'),status=box.querySelector('.status');
    main.addEventListener('click',()=>start(main,status));
    box.querySelector('.more')?.addEventListener('click',e=>{const b=e.target.closest('button');if(b)start(b,status,b.value)});
    words();
    art().then(()=>{if(host.isConnected)landscape(box.querySelector('canvas'),box.querySelector('.ghost'),(W,H)=>W>=700?
      {w:720*W/H*.78,bee:{x:720*W/H*.78*.72,y:300,size:1.25}}:{w:720,bee:{x:372,y:720*H/W*.525,size:1.18}})}).catch(()=>{});
    if(launch){launch=false;if(app){once('glow_opener','1');start(main,status)}else toApp(main)}
  }

  // ---- the invitation on the storefront ----
  function invite(anchor){
    const host=document.createElement('div');host.dataset.yearGlow='2026';
    const box=host.attachShadow({mode:'open'}),app=inApp();
    box.innerHTML='<style>'+base+`:host{display:block;grid-column:1/-1;margin:16px auto 20px;width:calc(100% - 32px);max-width:1180px;font:500 16px/1.3 ${FONT}}
.card{position:relative;overflow:hidden;width:100%;display:flex;align-items:center;flex-wrap:wrap;gap:12px 18px;color:#fff6dd;text-align:left;border-radius:22px;padding:22px 24px;border:1px solid #6d4a2d;background:linear-gradient(90deg,#1a1022 4%,#1a1022b3 38%,#1a102200 66%),url(/img/year-in-glow/banner.jpg) 100% 50%/cover #1a1022}
span.t{flex:1 1 200px}small{display:block;color:#ffdc88;font-weight:800;letter-spacing:2px;font-size:11px;text-transform:uppercase;margin-bottom:7px}h2{font-size:clamp(27px,6vw,40px);line-height:1}em{display:inline;margin-left:.08em}.gold{min-height:46px;padding:11px 21px;font-size:15px}
@media(max-width:699px){.card{padding:20px 22px;background:linear-gradient(90deg,#1a1022 12%,#1a1022cc 44%,#1a102200 74%),url(/img/year-in-glow/banner.jpg) 100% 40%/cover #1a1022}h2{font-size:34px;line-height:.95}em{display:block;margin:0}span.t{flex-basis:100%}}
@media(min-width:700px){span.t{flex:0 1 auto;margin-right:22px}.card{min-height:158px;padding:26px 34px;background:linear-gradient(90deg,#1a1022 36%,#1a102200 64%),url(/img/year-in-glow/banner.jpg) 100% 36%/auto 215% no-repeat #1a1022}}</style>`+
      '<button type="button" class="card"><span class="t"><small>✦ &nbsp;'+(app?'2026 premiere':'Only in the Glow Lab app')+'</small><h2>Your Year <em>in Glow</em></h2></span><span class="gold">'+(app?play+'<span data-label>Play my year</span>':'See how')+'</span></button>';
    anchor.before(host);
    box.querySelector('.card').addEventListener('click',()=>{if(app)location.href=accountLink;else toApp()});
    words();
  }

  // ---- the door: "It's here" in the app, and the page the email opens in a browser ----
  const doorCss=base+`
:host{all:initial}
dialog{position:fixed;inset:0;width:100%;height:100%;height:100dvh;max-width:none;max-height:none;margin:0;border:0;padding:0;background:#150c1c;color:#fff6dd;font:500 16px/1.42 ${FONT};overflow:auto;overscroll-behavior:contain;color-scheme:dark}
dialog:focus{outline:none}dialog::backdrop{background:#150c1c}
.pic{position:relative;height:clamp(300px,47dvh,470px);overflow:hidden}
.pic:after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,#150c1cb8,#150c1c00 32%,#150c1c00 62%,#150c1c)}
.x{position:fixed;z-index:3;top:calc(10px + env(safe-area-inset-top));right:12px;width:46px;height:46px;border-radius:50%;background:#150c1c99;border:1px solid #ffffff42;display:grid;place-items:center;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}
.txt{position:relative;z-index:1;max-width:470px;margin:-54px auto 0;padding:0 24px calc(30px + env(safe-area-inset-bottom));text-align:center}
.tag{font-size:11.5px;font-weight:800;letter-spacing:2.6px;text-transform:uppercase;color:#ffdc88;margin:0 0 12px}
h2{font-size:clamp(47px,14vw,68px)}
.lead{font-size:17px;margin:16px auto 20px;color:#f3e6d2;max-width:23em}
ol{list-style:none;margin:0 0 20px;padding:0;text-align:left;display:grid;gap:9px}
li{display:flex;gap:14px;align-items:center;background:#ffffff12;border:1px solid #ffffff1f;border-radius:18px;padding:13px 15px;font-size:16px;line-height:1.38}
li b{color:#fff}li i{flex:none;width:34px;height:34px;border-radius:50%;display:grid;place-items:center;background:#ffd269;color:#1b1206;font:800 16px/1 ${FONT}}
li small{display:block;color:#d9c9b4;font-size:14px;margin-top:2px}
.ic{display:inline-grid;place-items:center;width:25px;height:25px;border-radius:7px;background:#ffffff24;vertical-align:-7px;margin:0 1px}
.gold{width:100%;max-width:380px}
.fine{font-size:14.5px;color:#cfbfab;margin:15px auto 0;max-width:26em}
.quiet{min-height:46px;margin-top:8px;padding:0 20px;font-weight:600;color:#efe0ca;text-decoration:underline;text-underline-offset:4px;text-decoration-color:#ffffff59}
.qr{width:196px;margin:0 auto 18px;padding:14px;border-radius:22px;background:#fff}.qr svg{display:block;width:100%;height:auto}
@media(min-width:820px){dialog[open]{display:grid;grid-template-columns:1.15fr 1fr;align-items:center}.pic{height:100%}.pic:after{background:linear-gradient(90deg,#150c1c00 80%,#150c1c)}.txt{margin:0 auto;padding:30px 44px}h2{font-size:clamp(44px,5vw,60px)}.lead{margin:12px auto 16px;font-size:16px}.qr{width:158px;padding:12px;margin-bottom:14px}li{padding:10px 14px;font-size:15px}ol{margin-bottom:16px}.fine{margin-top:12px}}`;
  const share='<span class="ic" aria-hidden="true"><svg width="15" height="17" viewBox="0 0 15 17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 10.5V1.5M4.6 4.2l2.9-2.8 2.9 2.8M4.3 7H1.8v8.5h11.4V7h-2.5"/></svg></span>';
  const plus='<span class="ic" aria-hidden="true"><svg width="15" height="15" viewBox="0 0 15 15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><rect x="1" y="1" width="13" height="13" rx="3.4"/><path d="M7.5 4.6v5.8M4.6 7.5h5.8"/></svg></span>';
  // What this phone or computer needs to do, in the fewest steps. The checks are the store's own (app.js).
  let personal=!!HI;
  function steps(){
    const ios=typeof saIOS!=='undefined'&&saIOS,android=typeof saAndroid!=='undefined'&&saAndroid,inside=typeof saInApp!=='undefined'&&saInApp,other=typeof saOtherIOS!=='undefined'&&saOtherIOS;
    const open='<b>Open Glow Lab</b> from your home screen<small>'+(personal?'You’ll be signed in, and your year opens by itself.':'Sign in there with the email you order with, and your year opens.')+'</small>';
    if(typeof saPrompt!=='undefined'&&saPrompt)return {kind:'install',list:['Tap <b>Get the app</b> below<small>It’s free and takes a few seconds.</small>',open]};
    if(ios&&inside)return {kind:'copy',list:['This page is open inside another app.<small>Tap <b>•••</b>, then <b>Open in Safari</b>. Or copy the link and paste it in Safari.</small>','Then tap <b>Get the app</b> there.']};
    if(ios)return {kind:'ios',list:['Tap the <b>Share</b> button '+share+'<small>'+(other?'It’s in the address bar at the top.':'It’s at the bottom of the screen. If you see <b>•••</b>, tap that first.')+'</small>','Scroll down and tap <b>Add to Home Screen</b> '+plus+'<small>Then tap <b>Add</b>.</small>',open]};
    if(android)return {kind:'android',list:['Tap the <b>⋮</b> menu at the top right','Tap <b>Install app</b> or <b>Add to Home screen</b>',open]};
    return {kind:'qr',list:['<b>Point your phone’s camera</b> at the code<small>Tap the link that appears.</small>','Tap <b>Get the app</b> and follow the steps',open]};
  }
  const link=()=>location.origin+(personal?'/store-next/?hi='+HI:accountLink);
  // From the website. Someone signed in gets a personal link first, so the app they add knows who they are.
  async function toApp(button){
    if(closeDoor)return;
    if(!HI&&id()){
      if(button)button.disabled=true;
      try{const r=await api('/api/account/app-link/new',{});if(/^\/store-next\/\?hi=[A-Za-z0-9_-]{43}$/.test(r.path)){location.assign(r.path);return}}catch{}
      if(button)button.disabled=false;
    }
    opened();
  }
  const signIn=where=>api('/api/account/app-link',{token:HI||note(KEPT),where});
  // email: opened from the email, in a browser. Otherwise this is the one-time "It's here" inside the app.
  function door(email){
    if(closeDoor||closePlayer)return;
    const host=document.createElement('div'),box=host.attachShadow({mode:'open'}),how=email?steps():null,before=document.activeElement;
    host.dataset.yearDoor='1';
    const list=()=>'<ol>'+how.list.map((step,i)=>'<li><i aria-hidden="true">'+(i+1)+'</i><span>'+step+'</span></li>').join('')+'</ol>';
    box.innerHTML='<style>'+doorCss+'</style><dialog aria-label="Your Year in Glow"><button type="button" class="x" data-x aria-label="Close"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M5 19 19 5"/></svg></button>'+
      '<div class="pic"><canvas data-door="1" aria-hidden="true"></canvas><canvas class="ghost" aria-hidden="true"></canvas></div><div class="txt"><p class="tag">✦ &nbsp;'+(email?personal?'Made for you':'Only in the Glow Lab app':'It’s here')+'</p><h2>Your Year <em>in Glow</em></h2>'+
      (!email?'<p class="lead">Your orders, your favorites and your Glow personality, flown to you by one very golden bee.</p><button type="button" class="gold" data-go>'+play+'Play my year</button><button type="button" class="quiet" data-x>Not now</button><p class="fine">You’ll find it in your account any time.</p>':
        '<p class="lead" role="status">'+(personal?'Get the free Glow Lab app and it signs you in and opens your year by itself.':'Your personal 2026 story plays in our free app.')+'</p>'+
        (how.kind==='qr'?'<div class="qr" role="img" aria-label="Code that opens this page on your phone"></div>'+list():how.kind==='copy'?list()+'<button type="button" class="gold" data-copy>Copy the link</button>':'<button type="button" class="gold" data-get>Get the app</button>'))+'</div></dialog>';
    document.body.append(host);
    const dialog=box.querySelector('dialog'),old=document.documentElement.style.overflow,lead=box.querySelector('.lead');
    closeDoor=()=>{closeDoor=null;document.documentElement.style.overflow=old;dialog.close();host.remove();if(before?.isConnected)before.focus?.({preventScroll:true});
      for(const el of document.querySelectorAll('[data-year-glow]'))el.shadowRoot?.querySelector('canvas')?.wake?.()};
    dialog.addEventListener('cancel',e=>{e.preventDefault();closeDoor?.()});
    async function get(b){
      b.disabled=true;
      // Chrome's own install box has to open straight from the tap. Signing in runs beside it.
      const prompt=typeof saPrompt!=='undefined'&&saPrompt;let asked=null;if(prompt){saPrompt=null;asked=prompt.prompt()}
      // A used or old link still leads to the app. They just sign in there with their email.
      let used=false;if(personal)try{await signIn('web')}catch(e){if(/used or has expired/.test(e.message)){used=true;personal=false;how.list=steps().list}}
      if(!host.isConnected)return;
      let ok=false;if(prompt){try{await asked;ok=(await prompt.userChoice).outcome==='accepted'}catch{}}
      if(ok)lead.innerHTML='Great! Glow Lab is going onto your home screen. <b>Open it there</b>'+(personal?' and your year opens by itself.':', sign in with the email you order with, and your year opens.');
      else{lead.textContent=used?'This link was already used or has expired, but you can still watch in the app.':'Three quick taps. No app store needed.';lead.insertAdjacentHTML('afterend',(prompt?(how.list=['Tap the <b>⋮</b> menu at the top right','Tap <b>Install app</b> or <b>Add to Home screen</b>',how.list.at(-1)]):0,list()))}
      b.remove();
      if(!reduced)lead.parentNode.animate?.([{opacity:.2,transform:'translateY(14px)'},{opacity:1,transform:'none'}],{duration:420,easing:'cubic-bezier(.22,.8,.3,1)'});
      lead.scrollIntoView({block:'start',behavior:reduced?'auto':'smooth'});
    }
    box.addEventListener('click',async e=>{
      const b=e.target.closest('button');if(!b)return;
      if(b.matches('[data-x]'))closeDoor?.();
      else if(b.matches('[data-go]')){closeDoor?.();location.href=accountLink}
      else if(b.matches('[data-get]'))get(b);
      else if(b.matches('[data-copy]')){try{await navigator.clipboard.writeText(link());b.textContent='Copied. Now paste it in Safari'}catch{b.textContent='Copy the address at the top of the page'}}
    });
    dialog.tabIndex=-1;dialog.showModal();document.documentElement.style.overflow='hidden';dialog.focus({preventScroll:true});
    if(!reduced)dialog.animate?.([{opacity:0},{opacity:1}],{duration:420,easing:'ease-out'});
    art().then(()=>{if(host.isConnected)landscape(box.querySelector('canvas'),box.querySelector('.ghost'),(W,H)=>({w:Math.max(720,720*W/H*.8),bee:{x:Math.max(720,720*W/H*.8)*.5,y:Math.max(720,720*W/H*.8)*H/W*.47,size:1.28}}))}).catch(()=>{});
    if(how?.kind==='qr')script('vendor/qrcode-generator.js',()=>typeof window.qrcode==='function').then(()=>{
      const q=window.qrcode(0,'M');q.addData(link());q.make();const el=box.querySelector('.qr');if(el)el.innerHTML=q.createSvgTag({cellSize:4,margin:0,scalable:true})}).catch(()=>box.querySelector('.qr')?.remove());
  }
  // The first time the app opens after the email: sign in, then straight to their year. The icon keeps this address, so a
  // link that has been tried is remembered and every later launch just opens the shop.
  async function arrive(){
    const key=HI||note(KEPT);
    if(HI){const url=new URL(location.href);url.searchParams.delete('hi');history.replaceState(history.state,'',url)}
    if(!key||note(DONE)===key.slice(0,12))return;
    once('glow_opener','1');
    const host=document.createElement('div'),box=host.attachShadow({mode:'open'});host.dataset.yearHello='1';
    box.innerHTML='<style>'+base+`:host{all:initial}div{position:fixed;inset:0;z-index:2147483000;display:grid;place-content:end center;justify-items:center;gap:18px;text-align:center;padding:30px 30px 17vh;color:#fff6dd;font:500 17px/1.45 ${FONT};background:linear-gradient(180deg,#150c1c66,#150c1c00 14%,#150c1c00 34%,#150c1c 56%),url(/img/year-in-glow/sunrise.jpg) 50% 0/auto 58% no-repeat #150c1c}h2{font-size:clamp(46px,14vw,64px)}p{margin:0;max-width:19em}i{width:120px;height:4px;border-radius:9px;background:#ffffff2e;overflow:hidden}i:after{content:"";display:block;height:100%;width:45%;border-radius:9px;background:#ffd269;animation:go 1.1s ease-in-out infinite alternate}@keyframes go{from{transform:translateX(-20%)}to{transform:translateX(145%)}}</style><div role="status"><h2>Your Year <em>in Glow</em></h2><p>Signing you in…</p><i aria-hidden="true"></i><a class="gold" href="${accountLink}" hidden>Sign in</a></div>`;
    document.body.append(host);
    const done=()=>{note(DONE,key.slice(0,12));try{localStorage.removeItem(KEPT)}catch{}};
    try{
      const [out]=await Promise.all([signIn('app'),new Promise(ok=>setTimeout(ok,reduced?0:900))]);
      done();if(out?.kept&&note(SEEN)==='seen'){host.remove();return}
      location.replace(accountLink);
    }catch(e){
      if(/used or has expired/.test(e.message)){done();box.querySelector('p').textContent='This link was already used or has expired. Sign in with the email you order with and your year is waiting.'}
      else{box.querySelector('p').dataset.why='No signal';box.querySelector('p').textContent='We couldn’t reach Glow Lab. Check your connection, then close the app and open it again.'}
      box.querySelector('i').remove();box.querySelector('a').hidden=/No signal/.test(box.querySelector('p').dataset.why||'');
    }
  }
  // The app says hello by name first (the opener in app.js). The one-time "It's here" waits for that to finish.
  function premiere(){
    if(note(SEEN)||closeDoor||!appRoot.querySelector('.storefront-content')||state.shoppingView==='bag')return;
    if(document.hidden||document.querySelector('.op,.lvx,dialog[open],[data-year-hello]')){setTimeout(premiere,500);return}
    note(SEEN,'invited');once('glow_opener','1');door(false);
  }
  // The page the email opens. The language picker goes first on a first visit.
  function opened(){if(document.querySelector('.glow-language-dialog[open]')){setTimeout(opened,300);return}document.querySelector('.sa-get')?.remove();door(true)}
  // Signed out on the way to the story: say which email to use.
  function ask(anchor){
    const host=document.createElement('div');host.dataset.yearGlow='2026';const box=host.attachShadow({mode:'open'});
    box.innerHTML='<style>'+base+`:host{display:block;margin:4px 0 18px;font:500 16px/1.4 ${FONT}}div{color:#fff6dd;border-radius:22px;padding:22px 22px 20px;background:linear-gradient(180deg,#1a1022a6,#1a1022d9),url(/img/year-in-glow/banner.jpg) 12% 50%/cover #1a1022}h2{font-size:31px;line-height:1}em{display:inline}p{margin:9px 0 0;font-size:15.5px;color:#fbecd4}b{color:#ffd98a}</style><div><h2>Your year <em>is ready.</em></h2><p>Sign in with <b>the email you order with</b> and it starts by itself.</p><p>First time here? Tap <b>Create account</b> and use that same email. Your orders come with you.</p></div>`;
    anchor.before(host);
  }
  function refresh(){
    const glow=BR().id==='glow',account=glow&&appRoot.querySelector('#glow-card')&&id();
    if((loading||closePlayer)&&(!account||owner!==id())){
      loading?.abort();loading=null;closePlayer?.();owner=null;
    }
    if(!glow||appRoot.querySelector('[data-year-glow]'))return;
    if(account)return home(appRoot.querySelector('#glow-card'));
    const store=appRoot.querySelector('.storefront-content');
    if(store){
      // On the website its spot belongs to Heather's guide and the menu has the link; the app still shows it here.
      if(inApp())invite(store);
      // First time in the app since the premiere: open the door once.
      if(inApp()&&!note(SEEN)&&!/^#(?:bag|order=)/.test(location.hash)&&!state.order)setTimeout(premiere,2300)
      return;
    }
    if(launch&&/\/store-next\/account\/?$/.test(location.pathname)&&appRoot.querySelector('form')){
      if(inApp())ask(appRoot.firstElementChild);else{launch=false;opened()}
    }
  }
  new MutationObserver(refresh).observe(appRoot,{childList:true});
  window.addEventListener('pagehide',()=>{loading?.abort();closePlayer?.()});
  refresh();
  if(inApp())arrive();
  else if(HI){note(KEPT,HI);setTimeout(opened,350)}
})();
