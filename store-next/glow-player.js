(function(root){
'use strict';
const A=root.GlowArt2026, skool='https://www.skool.com/glow-lab-inner-circle-2611';
const escape=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=(d,size=22)=>'<svg width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+d+'"/></svg>';
const iNext=icon('M5 12h14m-6-6 6 6-6 6'),iBack=icon('M19 12H5m6-6-6 6 6 6'),iPause=icon('M9 6v12m6-12v12'),iPlay=icon('M7 5v14l11-7z');
const closeIcon=icon('M6 6l12 12M6 18 18 6'),iChart=icon('M5 20v-8m7 8V4m7 16V9',18);
const css=`
:host{all:initial}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
dialog{z-index:2147483647;position:fixed;inset:0;margin:0;border:0;max-width:none;max-height:none;width:100%;height:100%;height:100dvh;overflow:hidden;background:#090908;color:#fff8e7;padding:0;font:500 16px/1.4 "Helvetica Neue",Arial,sans-serif;color-scheme:dark;letter-spacing:normal;text-align:center;overscroll-behavior:contain}
dialog[open]{display:flex;align-items:center;justify-content:center}
dialog::backdrop{background:#100e0c}
[hidden]{display:none!important}
.aura{position:absolute;inset:0;overflow:hidden;pointer-events:none;background:radial-gradient(ellipse at 50% 40%,var(--halo),transparent 71%);opacity:.64}
.aura:before,.aura:after{content:"";position:absolute;left:50%;top:48%;width:84vw;height:47vw;border-radius:50%;border:1px solid #ffedb017;transform:translate(-50%,-50%) rotate(-25deg)}
.aura:after{width:102vw;height:62vw;transform:translate(-50%,-50%) rotate(28deg)}
.frame{position:relative;display:flex;flex-direction:column;background:var(--bg);color:var(--ink);width:min(100%,530px,64dvh);height:100%;max-height:1040px;isolation:isolate;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom);transition:background .45s ease,color .45s ease;box-shadow:0 8px 90px #0005}
header,.nav,.row,.actions,.brand,.palette,.btn,button,a{display:flex;align-items:center;justify-content:center}
header{padding:7px 15px 4px 20px;gap:6px;justify-content:space-between;min-height:57px;flex:none}
.brand{font-weight:800;letter-spacing:2.8px;gap:10px;font-size:13px;white-space:nowrap}
.brand canvas{width:35px;height:28px}
.gap{flex:1}
button,a,select{font:inherit;cursor:pointer;color:inherit;background:none;text-decoration:none;border:0;min-height:44px;transition:opacity .16s,transform .16s;touch-action:manipulation}
button:focus-visible,a:focus-visible,select:focus-visible,input:focus-visible,.stage:focus-visible{outline:3px solid currentColor;outline-offset:-3px}
button:active,a:active{transform:scale(.97)}
button:hover,a:hover{opacity:.85}
button:disabled{opacity:.5}
.icon{width:44px;height:44px;padding:0;border-radius:50%;flex-shrink:0}
.ghost{border:1px solid color-mix(in srgb,currentColor 40%,transparent)}
.link{white-space:nowrap;font-size:14px;font-weight:600;gap:7px;border-radius:15px;padding:0 8px}
.row{gap:9px}
.btn{background:var(--ink);color:var(--bg);font-size:16px;font-weight:700;padding:13px 23px;min-height:50px;line-height:1.2;border-radius:100px;gap:10px}
.btn.pop{background:#ffd05a;color:#160f06}
.btn.out{color:var(--ink);background:transparent;border:1px solid #ffffff65}
.bar{display:flex;gap:4px;margin:10px 19px 0;flex:none}
.bar i{background:color-mix(in srgb,currentColor 19%,transparent);height:3px;flex:1;border-radius:4px;overflow:hidden}
.bar b{display:block;background:currentColor;width:100%;height:100%;transform-origin:left}
.stage{min-height:0;flex:1;position:relative;touch-action:pan-y pinch-zoom;user-select:none;cursor:pointer;overflow:hidden}
.stage canvas{display:block;object-fit:contain;width:100%;height:100%;-webkit-mask-image:linear-gradient(transparent,#000 4%,#000 96%,transparent);mask-image:linear-gradient(transparent,#000 4%,#000 96%,transparent)}
.pick{position:absolute;border:0;padding:0;min-height:0;background:transparent;border-radius:100px}
.pick:hover,.pick:focus-visible{outline:3px solid #ffd05a;outline-offset:-3px;background:#ffcd4b17}
dialog.checking .frame{visibility:hidden}
dialog.checking:after{content:"Checking your sign-in…";position:absolute;color:#fff8de}
.stage canvas.echo{position:absolute;inset:0;pointer-events:none;opacity:0;will-change:opacity,transform}
.nav>*{animation:soft .35s ease both}
@keyframes soft{from{opacity:0}to{opacity:1}}
.nav{padding:8px 24px 19px;gap:12px;flex:none;justify-content:space-between}
.nav .primary{flex:1}
.nav .center{font-size:14px;letter-spacing:2px;font-weight:700;font-variant-numeric:tabular-nums}
.view:focus,dialog:focus{outline:none}
.view{flex:1;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;min-height:0;padding:10px 23px 28px;text-align:left}
h1,h2,p,dl,dd{margin:0}h1{font:italic 43px/1.1 Georgia,serif;letter-spacing:-1.5px}
h2{font-size:20px;margin:26px 0 10px}
.kicker{font-size:12px;font-weight:800;letter-spacing:2.3px;text-transform:uppercase;color:#ffcf50;margin:10px 0}
p{line-height:1.45;font-size:15px;margin-top:10px;color:#e2dacb}
dl>div{display:flex;justify-content:space-between;align-items:center;gap:20px;padding:11px 0;border-bottom:1px solid #ffffff21}
dt{color:#e4ddcd;overflow-wrap:anywhere}dd{text-align:right;font-weight:700;flex-shrink:0}
.view .btn{margin-top:12px;width:100%}
.details{margin:23px 0;color:#cabfa8;font-size:14px}
.share{text-align:center}.share h1{font-size:36px}
#poster{width:min(100%,282px,33dvh);height:auto;margin:10px auto 0;display:block;border-radius:13px;border:1px solid #fff3}
.palette{gap:4px;margin:2px 0}
.swatch{width:45px;padding:0;min-height:44px}
.swatch:before{content:"";width:26px;height:26px;background:var(--swatch);border-radius:50%;border:3px solid #100e0c}
.swatch[aria-pressed=true]:before{outline:2px solid #fff7df}
.check{display:flex;align-items:center;justify-content:center;gap:7px;font-size:15px;min-height:40px;cursor:pointer}
input{width:19px;height:19px;accent-color:#ffd05a}
.note{font-size:14px;color:#ddd3c0;margin:3px 0 8px}.note strong{color:#ffda7b}
.actions{gap:10px}.actions button.btn{padding-inline:12px;font-size:15px;min-height:46px}
#caption{font-size:16px;border-left:2px solid #ffcf50;padding:3px 12px;text-align:left;margin:15px 0;color:#fff5dd;line-height:1.4;user-select:text}
.status{font-size:14px;margin:9px 0;color:#ffe29a}
.sr{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden;white-space:nowrap}
.demo{display:flex;gap:6px;align-items:center;justify-content:center;background:#211e1b;color:#fff8e8;font-size:13px;flex:none;border-bottom:1px solid #fff2}
.demo select{color:#ffda77;max-width:58%;font-weight:700;border-radius:0;padding:0 3px;min-height:36px}
.demo option{background:#18140e}
@media(min-width:700px) and (min-height:680px){.frame{height:calc(100% - 28px);border-radius:25px;overflow:hidden;outline:1px solid #ffffff20}.bar{margin-top:16px}}
@media(max-width:699px){.frame{width:100%;max-height:none}.aura{display:none}}
@media(max-height:580px){.nav{padding:3px 15px 6px}header{min-height:44px;padding:0 12px}.frame{width:100%}.brand{font-size:12px}.bar{margin-top:5px}.demo select{min-height:29px}.btn{min-height:42px;padding-block:8px}}
@media(max-width:379px){.brand{font-size:11px;letter-spacing:1.4px;gap:6px}.brand canvas{width:29px;height:23px}header{padding-inline:12px 8px;gap:2px}.link{font-size:13px;padding:0 4px;gap:5px}}
@media(max-width:355px){.brand{font-size:11px;gap:5px;letter-spacing:1.5px}.nav{padding-inline:12px}.nav .btn{font-size:14px}.link{font-size:13px;padding:0 4px}.view{padding-inline:15px}.view h1{font-size:33px}}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
`;
function facts(s){
  const d=A.date, m=A.money, n=A.num, f=a=>A.uniquePeak(a)?a.indexOf(Math.max(...a)):null;
  const topMonth=f(s.months),topDay=f(s.weekdays);
  const table=rows=>'<dl>'+rows.map(([key,val])=>'<div><dt>'+escape(key)+'</dt><dd>'+escape(val)+'</dd></div>').join('')+'</dl>';
  let out='<div class="kicker">Private • '+s.year+'</div><h1>Your year in numbers</h1><p>Paid Glow Lab orders linked to this account through '+d(s.asOf)+', '+s.year+' (Eastern time).</p>';
  const extras=()=>{let out='';
  if(s.vip)out+='<h2>VIP membership</h2><p>'+escape(A.vipLine(s.vip))+(s.vip.days!=null?' · '+n(s.vip.days)+' '+(s.vip.days===1?'day':'days')+' on record':'')+'</p>'+(s.vip.days!=null?'<p class="details">This is when Glow recorded your VIP status. Your Skool join date may be earlier.</p>':'');
  if(s.rewards){
    const r=s.rewards;
    out+='<h2>Glow Rewards today</h2>'+table([['Current level',r.tier],['Lifetime level points',n(r.lifetime)],
      ...(r.available!=null?[['Available Glow Points',n(r.available)]]:[]),
      ...(r.next?[['Points to '+r.next.name,n(r.next.needed)]]:[]),
      ...(r.topPercent>0&&r.topPercent<=50?[['By lifetime points','Top '+r.topPercent+'%']]:[]),
      ...(r.tierPercent>0&&r.tierPercent<100?[['Accounts at '+r.tier,r.tierPercent+'%']]:[])]);
    out+='<p class="details">Your current level uses lifetime qualifying points. Redeeming points won’t lower it. The points earned on this year’s orders appear separately.</p>';
    if(A.rankFact(r)||r.topPercent>0&&r.topPercent<=50)out+='<p class="details">Percentages compare verified Glow Rewards accounts. Everyone tied on points gets the same rank. Rankings round up to the next whole percent and may take 15 minutes to refresh.</p>';
  }
  if(s.pick)out+='<h2>You might like</h2><p><b>'+escape(s.pick.name)+'</b></p><p>'+escape(s.pick.why)+' '+escape(s.pick.note)+'</p>';
  if(!s.orders)return out+'<h2>No matching orders yet</h2><p>If you checked out as a guest, sign in with the same verified email you used for your order.</p>';
  out+='<h2>Your orders</h2>'+table([['Orders',n(s.orders)],['First order',d(s.first)],['Latest order',d(s.last)],['Items ordered',n(s.items)],['Different products',n(s.unique)],['Products ordered again',n(s.repeatProducts)],['Orders with a repeat pick',n(s.repeatOrders)],['Subscription orders',n(s.subscriptions)]]);
  return out};
  if(!s.orders)return out+'<h2>No matching orders yet</h2><p>If you ordered with a different email, sign in with that one. Orders from our earlier websites count too.</p>'+extras();
  out+='<h2>Your orders</h2>'+table([['Orders',n(s.orders)],['First order',d(s.first)],['Latest order',d(s.last)],['Items ordered',n(s.items)],['Different products',n(s.unique)],['Products ordered again',n(s.repeatProducts)],['Orders with a repeat pick',n(s.repeatOrders)],['Subscription orders',n(s.subscriptions)],...(s.earlier?[['From our earlier websites',n(s.earlier)]]:[])]);
  out+=extras();
  if(s.top.length)out+='<h2>Top picks</h2><p>By number of orders, then quantity.</p>'+table(s.top.map(p=>[p.name,p.orders+(p.orders===1?' order':' orders')+' · '+p.quantity+(p.quantity===1?' item':' items')]));
  if(s.duo)out+='<h2>Repeat pairing</h2><p>'+s.duo.names.map(escape).join(' + ')+' appeared together in '+s.duo.orders+' orders.</p>';
  out+='<h2>Your timing</h2>'+table([['Months with orders',s.activeMonths],['Longest monthly streak',s.streak],['Busiest month',topMonth===null?'Tie':A.month[topMonth]],['Busiest day',topDay===null?'Tie':A.day[topDay]],['Peak time (ET)',A.pattern(s).tied?'Tie':A.pattern(s).name]]);
  out+='<details><summary style="padding:14px 0;cursor:pointer">Orders by month</summary>'+table(s.months.map((v,i)=>[A.month[i],v]).slice(0,+s.asOf.slice(5,7)))+'</details>';
  out+='<h2>Spending & rewards</h2>'+table([['Total paid',m(s.paid)],['Average order',m(Math.round(s.paid/s.orders))],['Largest order',m(s.largest)],['Discounts',m(s.discounts)],['Shipping charges',m(s.shipping)],['Orders with free shipping',s.freeShipping],['Points earned on orders',n(s.pointsEarned)],['Points & credits used (points)',n(s.pointsUsed)],['Partial refunds',m(s.refunds)]]);
  out+='<p class="details">Totals reflect settled orders placed in '+s.year+'. Canceled, fully refunded, test and unsettled orders are excluded. Totals paid reflect partial refunds. Item counts and shipping reflect the original orders. Discounts exclude points and store credit. Orders from our earlier websites are included when they used this email; points earned on the first website aren’t shown.</p>';
  return out;
}
function describe(s,key){
  const p=s.top[0],date=A.date,n=(v,word)=>A.num(v)+' '+word+(v===1?'':'s');
  if(key==='vip')return 'VIP. '+A.vipLine(s.vip)+(s.vip.days!=null?' · '+s.vip.days+' days on record.':'');
  if(key==='rewards')return 'Glow Rewards today. '+s.rewards.tier+'. '+s.rewards.lifetime+' lifetime points. '+(s.rewards.available!=null?s.rewards.available+' points available. ':'')+A.nextLine(s.rewards)+'. Spending points won’t lower your level.';
  if(key==='rank'){const f=A.rankFact(s.rewards);return f.head+' '+f.detail+' among verified Glow Rewards accounts. '+f.extra}
  if(key==='pick')return 'You might like '+s.pick.name+'. '+s.pick.why+' '+s.pick.note;
  return ({cover:'Your Year in Glow, '+s.year,first:'Your first order was '+date(s.first)+'.'+(s.orders>1?' Your latest was '+date(s.last)+'.':''),
    count:n(s.orders,'order')+', '+n(s.items,'item')+' and '+n(s.unique,'different product')+'.',
    months:n(s.activeMonths,'active month')+'. Longest streak of '+n(s.streak,'month')+'. '+s.months.map((v,i)=>A.month[i]+', '+v).join('. '),
    guess:'Guess your top pick. Which product appeared in the most orders?',favorite:p&&p.name+' appeared in '+n(p.orders,'order')+'.',list:s.top.map(p=>p.name+', '+p.quantity+' total').join('. '),
    duo:s.duo&&s.duo.names.join(' and ')+' appeared together in '+s.duo.orders+' orders.',
    rhythm:A.pattern(s).line+' '+A.rhythmFact(s),perks:A.money(s.discounts)+' in discounts. '+n(s.pointsEarned,'point')+' earned. '+n(s.freeShipping,'order')+' with free shipping.',
    welcome:'No paid orders are linked to this account this year. Your community card is ready.',type:A.persona(s).slice(0,3).join(' ')})[key]||'';
}
function open(data,options={}){
  let s=data,slides=A.slides(s),index=0,playing=false,mode='story',elapsed=0,motion=0,clock=0,raf=0,last=0,frames=0,pace=16,start=.5,sharp=2,leaving=false,disposed=false;
  let theme=A.persona(s)[3],withCounts=false,back='story',hold=null,from=null;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const host=document.createElement('div'),shadow=host.attachShadow({mode:'open'});
  const $=selector=>shadow.querySelector(selector);
  const b=(action,html,cls='',label='')=>'<button type="button" class="'+cls+'" data-do="'+action+'"'+(label?' aria-label="'+label+'"':'')+'>'+html+'</button>';
  const demo=options.samples,oldFocus=document.activeElement;
  let guess=null,checked=0,locked=false;
  shadow.innerHTML='<style>'+css+'</style><dialog aria-label="Your Year in Glow"><div class="aura"></div><section class="frame">'+
    (demo?'<div class="demo"><label for="sample">Sample data</label><select id="sample" aria-label="Preview another customer"><option value="0">Maya · VIP · 12 orders</option><option value="1">Simone · 3 orders</option><option value="2">Jo · VIP · 1 order</option><option value="3">Alex · No orders</option></select></div>':'')+
    '<div class="bar" aria-hidden="true"></div><header><div class="brand"><canvas width="140" height="112" aria-hidden="true"></canvas>GLOW LAB</div><div class="gap"></div><div id="actions" class="row"></div>'+
    (demo?'':b('close',closeIcon,'icon','Close recap'))+'</header>'+
    '<div class="stage"><canvas width="720" height="1080" aria-hidden="true"></canvas><canvas class="echo" aria-hidden="true"></canvas><div id="picks"></div></div><div class="sr" role="status" aria-live="polite"></div><div class="nav"></div><section class="view" tabindex="-1" hidden></section></section></dialog>';
  document.body.append(host);
  const dialog=$('dialog'),stage=$('.stage'),ctx=$('.stage canvas').getContext('2d'),nav=$('.nav'),bar=$('.bar'),view=$('.view'),actions=$('#actions'),sr=$('.sr'),ghost=$('.echo');
  // Buttons are only rebuilt when they change, so they never blink between chapters.
  const fill=(el,html)=>{if(el.madeOf!==html){el.innerHTML=html;el.madeOf=html}};
  const glide=(el,from,to,ms)=>reduced||!el.animate?null:el.animate([from,to],{duration:ms,easing:'cubic-bezier(.22,.8,.3,1)',fill:'both'});
  const oldOverflow=document.documentElement.style.overflow;
  function colors(p){
    for(const [k,v] of Object.entries({ink:p.fg,bg:p.bg,halo:p.pop+'5c'}))dialog.style.setProperty('--'+k,v);
    const mark=$('.brand canvas').getContext('2d');mark.clearRect(0,0,140,112);A.bee(mark,70,56,134,p.pop);
  }
  function clearHold(){clearTimeout(hold);hold=null;from=null}
  function close(){
    if(disposed)return;disposed=true;clearHold();clearTimeout(ahead);cancelAnimationFrame(raf);
    document.removeEventListener('visibilitychange',visibility);
    window.removeEventListener('resize',placePicks);
    sizeObserver?.disconnect();
    window.removeEventListener('pagehide',close);document.documentElement.style.overflow=oldOverflow;
    dialog.close();host.remove();if(oldFocus?.isConnected)oldFocus.focus({preventScroll:true});options.onClose?.();
  }
  // Closing by choice fades out. Every other close (signed out, another account) is instant.
  function leave(){if(leaving||disposed)return;leaving=true;const fade=glide(dialog,{opacity:1},{opacity:0},200);if(fade)fade.onfinish=close;else close()}
  // Cover live data before backgrounding. Check that the same signed-in
  // customer is still here before any story or share controls are available.
  async function visibility(){
    if(disposed)return;
    if(options.validate){
      const turn=++checked;
      if(document.hidden){
        locked=true;dialog.classList.add('checking');
      }else if(locked){
        let valid=false;
        try{valid=await options.validate()}catch{}
        if(disposed||turn!==checked||document.hidden)return;
        if(!valid){close();options.onExpired?.();return}
        locked=false;dialog.classList.remove('checking');
      }
    }
    if(document.hidden){playing=false;clearHold();cancelAnimationFrame(raf);if(mode==='story'){elapsed=Math.max(800,elapsed);controls();draw()}}
    else if(mode==='story'&&!disposed)animate();
  }
  document.addEventListener('visibilitychange',visibility);
  window.addEventListener('pagehide',close);
  function placePicks(){
    if(disposed||mode!=='story'||slides[index]!=='guess')return;
    const w=stage.clientWidth,h=stage.clientHeight,k=Math.min(w/720,h/1080);
    const ox=(w-720*k)/2,oy=(h-1080*k)/2;
    $('#picks').innerHTML=A.choices(s).map((title,i)=>
      '<button type="button" class="pick" data-do="pick" value="'+i+'" aria-label="'+escape('ABC'[i]+'. '+title)+'" style="left:'+(ox+40*k)+'px;top:'+(oy+(492+148*i)*k)+'px;width:'+640*k+'px;height:'+118*k+'px"></button>').join('');
  }
  const sizeObserver=typeof ResizeObserver==='function'?new ResizeObserver(placePicks):null;
  sizeObserver?.observe(stage);window.addEventListener('resize',placePicks);
  function duration(){return slides[index]==='guess'?9500:slides[index]==='list'?8700:['vip','pick','rank','rewards','type'].includes(slides[index])?8000:6100}
  function controls(){
    const rel=shadow.activeElement?.dataset?.do;
    if(mode==='story'){
      const play=b('toggle',playing?iPause:iPlay,'icon ghost',playing?'Pause story':'Resume story');
      fill(actions,b('stats',iChart+' All stats','link')+(index===0?'':play));
      fill(nav,index===0?b('start',iPlay+(reduced?' Start my year':' Play my year'),'btn primary pop')+b('share','My card '+iNext,'link'):
        b('prev',iBack,'icon ghost','Previous chapter')+'<span class="center"></span>'+
        (index===slides.length-2?b('share','My card '+iNext,'btn'):b('next',iNext,'icon ghost','Next chapter')));
      if(index)$('.center').textContent=String(index).padStart(2,'0')+' / '+String(slides.length-2).padStart(2,'0');
    }else fill(actions,b('back',iBack+' Back','link'));
    if(rel)shadow.querySelector('[data-do="'+rel+'"]')?.focus({preventScroll:true});
  }
  function draw(){
    // The canvas takes the shape of the screen; the 720 × 1080 page sits in its middle.
    const sw=stage.clientWidth||720,sh=stage.clientHeight||1080,k=Math.min(sw/720,sh/1080),W=Math.round(sw/k),H=Math.round(sh/k),cv=ctx.canvas;
    // As sharp as the screen, up to twice the page. A slow phone drops to the plain size to stay smooth.
    const r=Math.max(1,Math.min(sharp,k*(window.devicePixelRatio||1))),w=Math.round(W*r),h=Math.round(H*r);
    if(cv.width!==w||cv.height!==h){cv.width=w;cv.height=h}
    ctx.setTransform(r,0,0,r,r*(W-720)/2,r*(H-1080)/2);
    // The bee's flight follows the time spent playing, so pausing never makes it jump.
    const flight=reduced?.5:Math.min(1,start+(1-start)*motion/duration());
    A.story(ctx,s,slides[index],motion/1000,reduced?Infinity:clock,false,guess,flight,W);
    const now=bar.children[index-1];if(now)now.firstChild.style.transform='scaleX('+Math.min(1,elapsed/duration())+')';
  }
  function tick(time){
    if(mode!=='story'||disposed||document.hidden||locked)return;
    const ms=last?Math.min(time-last,250):0;last=time;
    if(playing){elapsed+=ms;if(elapsed>=duration()){go(index+1,true);return}}
    if(!reduced&&(playing||!index))motion+=ms;
    clock+=ms;
    if(ms&&++frames>40){pace+=(ms-pace)*.06;if(pace>24)sharp=1}
    draw();
    if(moving())raf=requestAnimationFrame(tick);
  }
  // Text finishes arriving even while the story is paused.
  const moving=()=>playing||(!reduced&&(!index||clock<2400));
  // Paint the next landscape a layer at a time while this chapter plays, so the change is instant.
  let ahead=0;
  function getReady(){
    clearTimeout(ahead);const n=index+1;
    const work=()=>{if(disposed||mode!=='story'||n!==index+1||n>=slides.length-1)return;if(!A.prepare(ctx,slides[n]))ahead=setTimeout(work,180)};
    ahead=setTimeout(work,1300);
  }
  function animate(){cancelAnimationFrame(raf);last=0;draw();if(moving())raf=requestAnimationFrame(tick)}
  function go(i,play=false){
    clearHold();if(i>=slides.length-1){share();return}
    // The old chapter melts into the new one, drifting the way you are heading.
    const to=Math.max(0,i),way=to<index?1:-1,cv=ctx.canvas;
    if(mode==='story'&&!stage.hidden&&clock&&to!==index&&!reduced){
      ghost.width=cv.width;ghost.height=cv.height;ghost.getContext('2d').drawImage(cv,0,0);
      glide(ghost,{opacity:1,transform:'none'},{opacity:0,transform:'translateX('+way*18+'px)'},260);
    }
    if(to!==index||mode!=='story'){glide(cv,{opacity:0},{opacity:1},420);glide($('.brand canvas'),{opacity:.15},{opacity:1},450)}
    mode='story';index=to;motion=0;clock=0;playing=!!(index&&play);start=playing?0:.5;
    elapsed=playing&&!reduced?0:800;
    const key=slides[index];if(key==='guess'||!index)guess=null;
    $('#picks').replaceChildren();
    colors(A.visual(s,key));bar.hidden=!index;
    bar.innerHTML=slides.slice(1,-1).map((k,i)=>'<i><b style="transform:scaleX('+(i<index-1?1:0)+')"></b></i>').join('');
    stage.hidden=nav.hidden=false;view.hidden=true;view.replaceChildren();
    sr.textContent=(key==='favorite'&&guess!==null?(guess?'You called it! ':'Plot twist! '):'')+describe(s,key);
    controls();animate();placePicks();getReady();
  }
  function sheet(name){
    cancelAnimationFrame(raf);clearHold();playing=false;mode=name;colors(A.themes[0]);
    bar.hidden=stage.hidden=nav.hidden=true;view.hidden=false;view.className='view '+name;sr.textContent='';controls();
    glide(view,{opacity:0,transform:'translateY(16px)'},{opacity:1,transform:'none'},380);
  }
  function stats(){
    back=mode;sheet('stats');view.innerHTML=facts(s)+b('share','Preview my Skool card '+iNext,'btn pop')+b('back','Back','btn out');view.scrollTop=0;view.focus({preventScroll:true});
  }
  function updatePoster(){
    const v=A.publicCard(s,withCounts),canvas=document.createElement('canvas');canvas.width=1080;canvas.height=1350;const context=canvas.getContext('2d');
    context.setTransform(1.5,0,0,1.5,0,0);A.poster(context,v,theme);
    $('#poster').src=canvas.toDataURL('image/png');
    $('#poster').setAttribute('alt','My Year in Glow '+v.year+'. The '+v.type+(v.orders?'. '+v.orders+' orders, '+v.items+' items, '+v.activeMonths+' months.':'')+' '+A.hashtag);
    for(const el of view.querySelectorAll('.swatch'))el.setAttribute('aria-pressed',String(+el.value===theme));
    $('#caption').textContent=A.caption(v);
    $('.status').textContent='';
  }
  function share(){
    sheet('share');
    view.innerHTML='<h1>My Year in Glow</h1><p class="note">Only the card and caption below are for sharing.</p><img id="poster" width="1080" height="1350" alt="My Year in Glow card">'+
    '<div class="palette" role="group" aria-label="Card color">'+['Honey gold','Amethyst','Jade'].map((v,i)=>'<button type="button" value="'+i+'" class="swatch" style="--swatch:'+A.themes[i].pop+'" aria-label="'+v+'" data-do="color"></button>').join('')+'</div>'+
    (s.orders?'<label class="check"><input id="counts" type="checkbox" '+(withCounts?'checked':'')+'> Include order, item and month counts</label>':'')+
    '<p id="caption"></p><div class="actions">'+b('save','Save card','btn pop')+b('copy','Copy caption','btn out')+'</div>'+
    '<div role="status" class="status"></div><a class="btn pop" target="_blank" rel="noopener noreferrer" href="'+skool+'">Open Skool community '+icon('M6 18 18 6M6 6h12v12',18)+'</a>'+
    '<p class="note">In Glow Lab Inner Circle, start a post, attach the saved card and paste your caption. You choose when to post.</p>'+
    (navigator.share&&navigator.canShare&&typeof File==='function'?b('native','Share from this device','btn out'):'')+
    '<div class="row">'+b('replay','Replay story','link')+b('stats',iChart+' All stats','link')+'</div>';
    updatePoster();view.scrollTop=0;view.focus({preventScroll:true});
  }
  async function outgoing(action){
    const status=$('.status'),caption=$('#caption'),text=caption.textContent,canvas=$('#poster');
    if(action==='copy'){
      try{await navigator.clipboard.writeText(text);status.textContent='Caption copied. Paste it into your Skool post.'}
      catch{const range=document.createRange();range.selectNodeContents(caption);const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);status.textContent='Select and copy the caption above.'}return;
    }
    try{
      const filename='My-Year-in-Glow-'+s.year+'.png';
      if(action==='native'){
        const data=atob(canvas.src.split(',')[1]);
        const blob=new Blob([Uint8Array.from(data,ch=>ch.charCodeAt(0))],{type:'image/png'});
        if(!status.isConnected)return;
        const files=[new File([blob],filename,{type:'image/png'})];
        if(navigator.canShare({files})){await navigator.share({files,text});return}
        status.textContent='This device can’t share files here. Use Save card and Copy caption.';return;
      }
      const a=document.createElement('a');a.download=filename;a.href=canvas.src;view.append(a);a.click();a.remove();
      status.textContent='Check your downloads for the PNG. If it didn’t save, press and hold the card above.';
    }catch(e){if(e.name!=='AbortError')status.textContent='Couldn’t share directly. Save the card and copy the caption.'}
  }
  function toggle(){if(!index){go(1,!reduced);return}playing=!playing;if(!playing)elapsed=Math.max(800,elapsed);controls();animate()}
  function act(action,target){
    if(disposed||locked||leaving)return;
    switch(action){
      case 'pick':
        if(mode!=='story'||slides[index]!=='guess')return;
        guess=A.choices(s)[Number(target.value)]===s.top[0].name;go(index+1,playing);break;
      case 'close':leave();break;
      case 'start':go(1,!reduced);break;
      case 'next':go(index+1,playing||(!index&&!reduced));break;
      case 'prev':go(index-1,playing);break;
      case 'toggle':toggle();break;
      case 'replay':go(0);break;
      case 'share':share();break;
      case 'stats':stats();break;
      case 'back':if(mode==='stats'&&back==='share')share();else go(index);break;
      case 'color':theme=+target.value;updatePoster();glide($('#poster'),{opacity:.35},{opacity:1},320);break;
      case 'native':case 'copy':case 'save':outgoing(action);break;
    }
  }
  shadow.addEventListener('click',e=>{const b=e.target.closest('[data-do]');if(b)act(b.dataset.do,b)});
  shadow.addEventListener('change',e=>{
    if(e.target.id==='counts'){withCounts=e.target.checked;updatePoster()}
    if(e.target.id==='sample'){s=demo[Number(e.target.value)];slides=A.slides(s);theme=A.persona(s)[3];withCounts=false;go(0)}
  });
  dialog.addEventListener('cancel',e=>{e.preventDefault();if(mode!=='story')act('back');else if(demo)go(0);else leave()});
  dialog.addEventListener('keydown',e=>{
    if(locked||e.target.matches('select,input')||mode!=='story'||e.altKey||e.metaKey||e.ctrlKey)return;
    let action=e.key==='ArrowRight'?'next':e.key==='ArrowLeft'?'prev':e.key===' '&&!e.target.closest('button,a')?'toggle':null;
    if(action){e.preventDefault();act(action)}
  });
  stage.addEventListener('pointerdown',e=>{
    if(locked||e.target.closest('button')||!e.isPrimary||e.button!==0)return;
    stage.setPointerCapture(e.pointerId);from={x:e.clientX,y:e.clientY,was:playing};
    hold=setTimeout(()=>{if(from){from.held=true;if(playing){playing=false;elapsed=Math.max(800,elapsed);controls();animate()}}},240);
  });
  function release(e){
    if(!from)return;
    const start=from,dx=e.clientX-start.x,dy=e.clientY-start.y;clearHold();
    if(start.held&&start.was){playing=true;controls();animate()}
    if(e.type==='pointercancel'||Math.abs(dy)>Math.max(35,Math.abs(dx)))return;
    if(Math.abs(dx)>36)act(dx>0?'prev':'next');
    else if(!start.held){const r=stage.getBoundingClientRect();act(index&&(e.clientX-r.left)<r.width*.33?'prev':'next')}
  }
  stage.addEventListener('pointerup',release);stage.addEventListener('pointercancel',release);
  try{dialog.tabIndex=-1;dialog.showModal();dialog.focus({preventScroll:true});document.documentElement.style.overflow='hidden';glide(dialog,{opacity:0},{opacity:1},350);go(0);if(options.start==='share')share();else if(options.start==='stats')stats();if(document.hidden)visibility()}catch(error){close();throw error}
  return close;
}
root.GlowPlayer2026={open};
})(window);
