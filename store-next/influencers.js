'use strict';
// Glow Influencers (Jonah, 6 Dec 2026): the artwork and the program inside the influencer app (partners.html).
// "they have to understand our values and our reasoning behind why and what we do … 5 random
// pieces of advice … layered … levels … each order they get they receive influencer points … this needs to be a beautiful
// art work". Loaded on glowglps.com only; on zaderhealth.com the same page stays Zader Partners and this file does nothing.
// Talks to /api/partner/inf (see netlify/functions/lib/influencers.cjs).
(function(){
if(/zader/.test(location.hostname))return;
const INF=window.INF={on:true,d:null,err:'',at:0,step:0,deck:0};
const h=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const $$=s=>document.querySelector(s);
const usd=c=>'$'+Math.round((c||0)/100).toLocaleString('en-US');
const n=x=>Number(x||0).toLocaleString('en-US');
const api=(p,b)=>window.call(p,b);

// ---------- the artwork ----------
const css=`
.inf-auth{min-height:100vh;min-height:100dvh;position:relative;overflow:hidden;margin-bottom:calc(-84px - var(--safe-b));padding-bottom:calc(84px + var(--safe-b));background:radial-gradient(120% 70% at 50% 0%,#3a2c18 0%,#17120d 55%,#0f0c09 100%);color:#f6ecd8}
.inf-auth .art{position:absolute;left:50%;top:-140px;width:760px;height:760px;transform:translateX(-50%);opacity:.55;pointer-events:none}
.inf-auth .art .spin{transform-origin:380px 380px;animation:infspin 120s linear infinite}
@keyframes infspin{to{transform:rotate(360deg)}}
.inf-auth .auth{position:relative;z-index:1;padding-top:calc(150px + env(safe-area-inset-top,0px))}
.inf-auth .logo{color:#f6ecd8;text-align:center;font-size:30px}.inf-auth .logo b{color:#e2c178}
.inf-auth .motto{text-align:center;font-family:Georgia,serif;font-style:italic;color:#d9c49a;font-size:16px;margin:6px 0 26px;letter-spacing:.04em}
.inf-auth .hello{color:#fff}.inf-auth .muted,.inf-auth .center.muted{color:#c9bba0}.inf-auth label{color:#efe3c9}
.inf-auth .sheet{background:rgba(255,250,240,.07);border:1px solid rgba(226,193,120,.28);border-radius:24px;padding:18px;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}
.inf-auth input{background:rgba(255,255,255,.94);border-color:transparent}
.inf-auth button:not(.link):not(.face){background:linear-gradient(135deg,#e7c97f,#b8913f);color:#1a140c;border:0}
.inf-auth .face{background:transparent;color:#f6ecd8;border-color:#e2c178}.inf-auth .link{color:#e2c178}.inf-auth .or{color:#c9bba0}.inf-auth .or:before,.inf-auth .or:after{background:rgba(226,193,120,.3)}
.inf-auth .err{color:#ffb4a2}
.inf-hero{position:relative;overflow:hidden;border-radius:26px;padding:20px 18px 18px;margin:0 0 14px;color:#f6ecd8;background:radial-gradient(140% 90% at 100% 0%,#4a371c 0%,#1d1610 55%,#141009 100%);box-shadow:0 12px 30px rgba(35,25,10,.18)}
.inf-hero .art{position:absolute;right:-150px;top:-150px;width:300px;height:300px;opacity:.32;pointer-events:none}
.inf-hero p,.inf-hero .t,.inf-hero .k{text-shadow:0 1px 8px rgba(15,12,9,.7)}
.inf-hero>*{position:relative}
.inf-hero .k{font-size:13px;letter-spacing:.14em;text-transform:uppercase;color:#d9bf7d;font-weight:700}
.inf-hero .t{font-family:Georgia,serif;font-size:30px;line-height:1.15;margin:6px 0 6px;color:#fff}
.inf-hero p{margin:0 0 10px;color:#e6dac2;font-size:16px}
.inf-hero .row{display:flex;align-items:center;gap:14px}
.inf-hero .gem{width:64px;height:64px;flex:none;filter:drop-shadow(0 4px 14px rgba(226,193,120,.35))}
.inf-hero .bar{background:rgba(255,255,255,.12)}.inf-hero .bar i{background:linear-gradient(90deg,#b8913f,#f1d894)}
.inf-hero .pts{display:flex;justify-content:space-between;align-items:baseline;border-top:1px solid rgba(226,193,120,.25);margin-top:12px;padding-top:10px}
.inf-hero .pts b{font-size:24px;color:#f1d894;font-variant-numeric:tabular-nums}.inf-hero .pts span{color:#d9c49a;font-size:14px}
.inf-hero button{background:linear-gradient(135deg,#e7c97f,#b8913f);color:#1a140c;border:0;min-height:44px;padding:10px 16px}
.inf-deck{position:relative;height:250px;margin:4px 0 44px}
.inf-card{position:absolute;inset:0;border-radius:22px;padding:18px 18px 16px;background:#fff;border:1px solid var(--line);box-shadow:0 10px 24px rgba(40,30,10,.10);transition:transform .45s cubic-bezier(.2,.8,.2,1),opacity .45s;display:flex;flex-direction:column;cursor:pointer;-webkit-tap-highlight-color:transparent;overflow:hidden}
.inf-card .lay{font-size:12px;letter-spacing:.14em;text-transform:uppercase;font-weight:800}
.inf-card q,.inf-card .tx{font-family:Georgia,serif;font-size:22px;line-height:1.35;margin:12px 0 auto;color:var(--ink);quotes:"“" "”"}
.inf-card .by{color:var(--muted);font-size:14px;margin-top:10px}
.inf-card .ft{display:flex;justify-content:space-between;align-items:center;color:var(--muted);font-size:13px;margin-top:10px}
.inf-card .big{position:absolute;right:14px;bottom:-18px;font:400 150px/1 Georgia,serif;opacity:.09;pointer-events:none}
.inf-card.k-growth{background:linear-gradient(160deg,#fff,#fbf3df)}.inf-card.k-growth .lay,.inf-card.k-growth .big{color:#8a6a22}
.inf-card.k-leadership{background:linear-gradient(160deg,#fff,#f3eefb)}.inf-card.k-leadership .lay,.inf-card.k-leadership .big{color:#5b3fa6}
.inf-card.k-opportunity{background:linear-gradient(160deg,#fff,#fbeee8)}.inf-card.k-opportunity .lay,.inf-card.k-opportunity .big{color:#93321f}
.inf-card.k-wellness{background:linear-gradient(160deg,#fff,#eaf4ee)}.inf-card.k-wellness .lay,.inf-card.k-wellness .big{color:#22663a}
.inf-card.k-glow{background:radial-gradient(120% 90% at 0% 0%,#3a2c18,#17120d);border-color:#3a2c18}.inf-card.k-glow .lay,.inf-card.k-glow .big{color:#e2c178}.inf-card.k-glow .big{opacity:.18}.inf-card.k-glow q,.inf-card.k-glow .tx{color:#fff}.inf-card.k-glow .by,.inf-card.k-glow .ft{color:#d9c49a}
.inf-glow{display:flex;gap:6px;align-items:baseline;margin:6px 0 10px}.inf-glow b{font:400 26px/1 Georgia,serif;letter-spacing:.18em;color:var(--ink)}.inf-glow b i{font-style:normal;color:var(--gold)}.inf-glow span{color:var(--muted);font-size:14px}
.inf-dots{display:flex;gap:6px;justify-content:center;margin:2px 0 14px}.inf-dots i{width:8px;height:8px;border-radius:50%;background:var(--line)}.inf-dots i.on{background:var(--gold);width:22px;border-radius:6px}
.inf-ladder{position:relative;margin:6px 0 0;padding-left:0}
.inf-ladder:before{content:"";position:absolute;left:31px;top:30px;bottom:30px;width:2px;background:linear-gradient(#6b3fd6,#7fb2d9,#d4a017,#e0a96d,#c9a24b);opacity:.45}
.inf-lv{position:relative;display:flex;gap:14px;align-items:flex-start;padding:10px 0}
.inf-lv .gem{width:64px;height:64px;flex:none}
.inf-lv .nm{font-family:Georgia,serif;font-size:22px;line-height:1.2}.inf-lv .nm small{font-family:inherit;font-size:14px;color:var(--muted);margin-left:6px}
.inf-lv ul{margin:4px 0 0;padding-left:18px;color:var(--muted);font-size:15px}.inf-lv li{margin:2px 0}
.inf-lv.me{background:linear-gradient(90deg,#fbf3df,rgba(251,243,223,0));border-radius:18px;margin:0 -10px;padding:10px}
.inf-lv.me .nm:before{content:"You are here";display:table;font:800 11px/1 -apple-system,system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;background:var(--ink);color:#fff;border-radius:20px;padding:5px 8px;margin:0 0 6px}
.inf-lv.lock{opacity:.6}
.inf-rw{display:flex;gap:12px;align-items:center;border:1px solid var(--line);border-radius:18px;padding:14px;margin:0 0 10px;background:linear-gradient(135deg,#fff,#fffaf0)}
.inf-rw .ic{font-size:30px;width:48px;height:48px;display:grid;place-items:center;border-radius:14px;background:#fbf0d6;flex:none}
.inf-rw b{display:block}.inf-rw span{display:block;color:var(--muted);font-size:14px}
.inf-rw button{min-height:44px;padding:8px 14px;white-space:nowrap;flex:none}
.inf-rw .free{display:inline-block;background:var(--okbg);color:var(--ok);font-size:12px;font-weight:800;border-radius:20px;padding:2px 8px;margin-left:6px}
.inf-task{display:flex;gap:12px;align-items:center;width:100%;text-align:left;background:#fff;color:var(--ink);border:1px solid var(--line);border-radius:16px;padding:12px 14px;margin:0 0 8px;font-weight:600;min-height:52px}
.inf-task i{width:26px;height:26px;border-radius:50%;border:2px solid var(--line);flex:none;display:grid;place-items:center;font-style:normal;color:#fff;font-size:15px}
.inf-task.on{background:#fbf6e8;border-color:#ecd9a8}.inf-task.on i{background:var(--gold);border-color:var(--gold)}
.inf-tech{border-radius:18px;padding:14px;background:#1f1b16;color:#f6efe2;margin:12px 0 0}.inf-tech small{display:block;color:#d9bf7d;font-weight:800;letter-spacing:.1em;text-transform:uppercase;font-size:12px}.inf-tech p{margin:4px 0 0;font-family:Georgia,serif;font-size:19px}
.inf-led{display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-top:1px solid var(--line);font-size:15px}.inf-led:first-child{border-top:0}.inf-led b{white-space:nowrap}.inf-led b.neg{color:var(--red)}
.inf-val{padding:12px 0;border-top:1px solid var(--line)}.inf-val:first-of-type{border-top:0}.inf-val b{display:block;font-family:Georgia,serif;font-size:20px;font-weight:600}.inf-val span{color:var(--muted);font-size:15px}
.inf-on{position:fixed;inset:0;z-index:60;background:radial-gradient(120% 70% at 50% 0%,#3a2c18 0%,#17120d 55%,#0f0c09 100%);color:#f6ecd8;display:flex;flex-direction:column;overflow:hidden}
.inf-on .art{position:absolute;left:50%;top:-260px;width:720px;height:720px;transform:translateX(-50%);opacity:.38;pointer-events:none}
.inf-on h1,.inf-on p{text-shadow:0 1px 10px rgba(15,12,9,.8)}
.inf-on .art .spin{transform-origin:360px 360px;animation:infspin 140s linear infinite}
.inf-on .body{position:relative;flex:1;display:flex;flex-direction:column;justify-content:center;max-width:520px;margin:0 auto;padding:calc(30px + env(safe-area-inset-top,0px)) 26px 10px;width:100%}
.inf-on .num{font-family:Georgia,serif;color:#e2c178;font-size:18px;letter-spacing:.2em}
.inf-on h1{font-family:Georgia,serif;font-weight:400;font-size:38px;line-height:1.1;margin:10px 0 14px;color:#fff}
.inf-on p{font-size:19px;line-height:1.5;color:#e6dac2;margin:0 0 12px}
.inf-on .foot{position:relative;max-width:520px;margin:0 auto;width:100%;padding:12px 26px calc(22px + env(safe-area-inset-bottom,0px));display:flex;gap:10px;align-items:center}
.inf-on .foot button{flex:1;background:linear-gradient(135deg,#e7c97f,#b8913f);color:#1a140c;border:0;min-height:54px;font-size:17px}
.inf-on .foot .back{flex:0 0 auto;background:transparent;color:#e2c178;border:1px solid rgba(226,193,120,.4)}
.inf-on .dots{display:flex;gap:6px;margin:18px 0 0}.inf-on .dots i{width:7px;height:7px;border-radius:50%;background:rgba(226,193,120,.3)}.inf-on .dots i.on{background:#e2c178;width:20px;border-radius:5px}
.inf-on .fade{animation:inffade .5s ease both}@keyframes inffade{from{opacity:0;transform:translateY(10px)}}
.inf-code{background:#1f1b16;color:#f1d894;font:800 26px/1.2 ui-monospace,Menlo,monospace;letter-spacing:.06em;text-align:center;border-radius:16px;padding:14px;margin:8px 0}
.inf-sheet{position:fixed;inset:0;z-index:55;background:rgba(15,12,9,.55);display:flex;align-items:flex-end;justify-content:center}
.inf-sheet>div{background:var(--bg);border-radius:24px 24px 0 0;padding:20px 18px calc(20px + env(safe-area-inset-bottom,0px));width:100%;max-width:560px;max-height:90vh;overflow:auto}
.inf-sheet h3{font-family:Georgia,serif;font-size:26px;font-weight:400;margin:0 0 6px}
.inf-sheet textarea{width:100%;min-height:90px;padding:12px;border:1px solid var(--line);border-radius:12px;font-size:17px}
@media (prefers-reduced-motion:reduce){.inf-auth .art .spin,.inf-on .art .spin{animation:none}.inf-card{transition:none}.inf-on .fade{animation:none}}
`;
const st=document.createElement('style');st.textContent=css;document.head.appendChild(st);

// Gold line art: a slow sunburst of fine rays inside rings, with a few "stars".
function sun(size=760){const c=size/2,rays=[];for(let i=0;i<72;i++){const a=i*Math.PI*2/72,r1=c*.30,r2=c*(i%2?.86:.98);rays.push(`<line x1="${(c+Math.cos(a)*r1).toFixed(1)}" y1="${(c+Math.sin(a)*r1).toFixed(1)}" x2="${(c+Math.cos(a)*r2).toFixed(1)}" y2="${(c+Math.sin(a)*r2).toFixed(1)}"/>`)}
 const stars=[[.18,.62],[.82,.58],[.70,.84],[.30,.86],[.55,.70]].map(([x,y])=>`<path d="M${x*size} ${y*size-7}l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#e2c178" stroke="none"/>`).join('');
 return `<svg class="art" viewBox="0 0 ${size} ${size}" aria-hidden="true"><defs><radialGradient id="infg" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#f1d894" stop-opacity=".55"/><stop offset=".45" stop-color="#e2c178" stop-opacity=".12"/><stop offset="1" stop-color="#e2c178" stop-opacity="0"/></radialGradient></defs>
 <circle cx="${c}" cy="${c}" r="${c*.6}" fill="url(#infg)"/><g fill="none" stroke="#e2c178" stroke-width=".7" class="spin">${rays.join('')}</g>
 <g fill="none" stroke="#e2c178" stroke-width=".8"><circle cx="${c}" cy="${c}" r="${c*.28}"/><circle cx="${c}" cy="${c}" r="${c*.22}" stroke-dasharray="2 5"/><circle cx="${c}" cy="${c}" r="${c*.99}" stroke-opacity=".5"/></g>${stars}</svg>`}
// A faceted gem in the level's colors.
function gem(color,lit=true,id){const g='gm'+(id||color.replace('#',''));return `<svg class="gem" viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="${g}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".45" stop-color="${color}"/><stop offset="1" stop-color="${shade(color,-.45)}"/></linearGradient></defs>
 <circle cx="32" cy="32" r="30" fill="${lit?'#1d1610':'#efe7d8'}" stroke="${color}" stroke-opacity=".6"/>
 <g opacity="${lit?1:.55}"><path d="M20 24l6-8h12l6 8-12 26z" fill="url(#${g})"/><path d="M20 24h24M26 16l-2 8 8 26 8-26-2-8M24 24l8 26" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width=".9"/></g></svg>`}
function shade(hex,p){const x=parseInt(hex.slice(1),16),f=v=>Math.max(0,Math.min(255,Math.round(v+(p<0?v*p:(255-v)*p))));return '#'+[(x>>16)&255,(x>>8)&255,x&255].map(f).map(v=>v.toString(16).padStart(2,'0')).join('')}

// ---------- sign-in screen ----------
INF.authShell=inner=>`<div class="inf-auth">${sun()}<div class="auth"><div class="logo">GLOW <b>INFLUENCERS</b></div><p class="motto">Growth · Leadership · Opportunity · Wellness</p><div class="sheet">${inner}</div></div></div>`;

// ---------- data ----------
INF.load=async(force)=>{if(INF.loading)return INF.loading;if(INF.d&&!force&&Date.now()-INF.at<300000)return INF.d;
 INF.loading=(async()=>{try{INF.d=await api('/partner/inf',{});INF.err='';INF.at=Date.now()}catch(x){INF.err=x.message||'Could not load.'}finally{INF.loading=null}INF.paint();return INF.d})();return INF.loading};

// ---------- Home: the hero and today's five ----------
function hero(){const d=INF.d;if(!d)return `<div class="inf-hero">${sun(300)}<div class="k">Glow Influencers</div><div class="t">Loading your day…</div></div>`;
 if(d.preview)return `<div class="inf-hero">${sun(300)}<div class="k">Your preview month</div><div class="t">${d.preview.days_left} day${d.preview.days_left===1?'':'s'} to go</div>
  <p>This first month is about learning who we are and building your habits. What you earn now comes as Glow Points (store credit, 25% extra). After your preview month you choose cash or credit, and your levels open.</p>
  <div class="pts"><span>Influencer points</span><b>${n(d.points.balance)}</b></div></div>`;
 const L=d.levels,lv=L.list.find(x=>x.id===L.current)||L.list[0],nx=L.next,need=nx?nx.need_cents:0,nxl=nx&&L.list.find(x=>x.id===nx.id),pct=nxl?Math.min(100,Math.round(L.this_month_cents/nxl.min_cents*100)):100;
 return `<div class="inf-hero">${sun(300)}<div class="row">${gem(lv.color,true,'h')}<div><div class="k">Your level</div><div class="t" style="margin:2px 0 0">${h(lv.name)} · ${lv.pct}%</div></div></div>
  <div class="bar" style="margin-top:14px"><i style="width:${Math.max(3,pct)}%"></i></div>
  <p style="margin:0">${nx?(need?`<b>${usd(need)}</b> more this month to reach ${h(nx.name)} next month.`:`You’ve reached ${h(nx.name)} this month. It starts on the 1st.`):'You’re at the top. Icon.'} ${usd(L.this_month_cents)} sold so far.</p>
  <div class="pts"><span>Influencer points · ${lv.mult}× per $1</span><b>${n(d.points.balance)}</b></div><button data-go="rise" style="margin-top:10px;width:100%">See your levels and rewards</button></div>`}
function deck(){const d=INF.d;if(!d||!d.advice)return '';const a=d.advice,k=INF.deck%a.length;
 const cards=a.map((x,i)=>{const pos=(i-k+a.length)%a.length;const tf=`translateY(${pos*9}px) scale(${1-pos*.04})`;return `<div class="inf-card k-${h(x.key||'growth')}" data-deck style="transform:${tf};z-index:${10-pos};opacity:${pos>3?0:1}" ${pos?'aria-hidden="true"':''} role="button" tabindex="${pos?-1:0}" aria-label="Next piece of advice">
  <span class="big" aria-hidden="true">${h(x.letter||'')}</span><span class="lay">${x.letter&&x.letter!=='✦'?h(x.letter)+' · ':''}${h(x.layer)}</span>${x.by?`<q>${h(x.text)}</q><span class="by">${h(x.by)}</span>`:`<span class="tx">${h(x.text)}</span>`}<span class="ft"><span>Tap for the next one</span><span>${i+1}/5</span></span></div>`}).join('');
 return `<div class="card" style="background:transparent;border:0;padding:0;box-shadow:none"><div class="inf-glow"><b>${a.map((x,j)=>j===k?`<i>${h(x.letter||'')}</i>`:h(x.letter||'')).join('')}</b><span>Today’s five. Tap a card for the next letter.</span></div><div class="inf-deck">${cards}</div><div class="inf-dots">${a.map((_,i)=>`<i class="${i===k?'on':''}"></i>`).join('')}</div></div>`}

// ---------- Rise tab ----------
INF.tab=()=>`<p class="hello">Rise</p><p class="sub">Your level, your influencer points, your plan.</p><div id="inf-rise">${rise()}</div>`;
function rise(){const d=INF.d;if(!d)return INF.err?`<div class="card"><p>${h(INF.err)}</p><button id="infRetry">Try again</button></div>`:'<div class="card"><p class="muted">Loading…</p></div>';
 return (d.preview?previewRise(d):ladder(d)+plan(d))+points(d)}
function previewRise(d){const open=new Date(d.preview.until*1000).toLocaleDateString('en-US',{month:'long',day:'numeric',timeZone:'America/New_York'});
 return `<div class="inf-hero">${sun(300)}<div class="k">Preview month</div><div class="t">Your first 30 days</div><p>For your first 30 days, focus on showing up: post, share, reply. Your earnings come as Glow Points with 25% extra. On ${h(open)} your levels open, your plan is made for you from how this month went, and you choose cash or credit.</p></div>
 <div class="card"><h2>This month’s habits</h2>${['Post 3 times a week','Your link in your bio','Reply to every comment','Share one of Heather’s lives','Learn one product well'].map(t=>`<div class="inf-led"><span>${h(t)}</span><b>◇</b></div>`).join('')}</div>
 <div class="card"><h2>Coming on ${h(open)}</h2><div class="inf-ladder">${['#c9a24b','#e0a96d','#d4a017','#7fb2d9','#6b3fd6'].map((c,i)=>`<div class="inf-lv lock">${gem(c,false,'p'+i)}<div><div class="nm">${['Rising','Glow','Gold','Diamond','Icon'][i]}</div><ul><li>Opens after your preview month</li></ul></div></div>`).join('')}</div></div>`}
function ladder(d){const L=d.levels,ci=L.list.findIndex(x=>x.id===L.current);
 return `<div class="card"><h2>The levels</h2><p class="muted" style="margin:0 0 6px;font-size:15px">Your level each month comes from what you sold the month before.</p><div class="inf-ladder">${L.list.slice().reverse().map((l,ri)=>{const i=L.list.length-1-ri;return `<div class="inf-lv${i===ci?' me':''}">${gem(l.color,i<=ci,'l'+l.id)}<div><div class="nm">${h(l.name)}<small>${l.min_cents?usd(l.min_cents)+'+ a month':'Where everyone starts'} · ${l.pct}%</small></div><ul>${l.perks.map(p=>`<li>${h(p)}</li>`).join('')}</ul></div></div>`}).join('')}</div></div>`}
function plan(d){const p=d.plan;if(!p)return '';const done=Object.keys(p.done||{}).length;
 return `<div class="card"><h2>Your plan · ${h(p.name)}</h2><p style="margin:0 0 4px">${h(p.why)}</p><p class="muted" style="margin:0 0 12px;font-size:15px">Goal this month: <b>${h(p.target)}</b></p>
  <p style="font-weight:700;margin:0 0 8px">This week’s disciplines <span class="muted" style="font-weight:500">· ${done}/${p.tasks.length}</span></p>
  ${p.tasks.map((t,i)=>{const on=!!(p.done||{})[i];return `<button class="inf-task${on?' on':''}" data-task="${i}" aria-pressed="${on}"><i>${on?'✓':''}</i>${h(t)}</button>`}).join('')}
  <p class="muted" style="font-size:14px;margin:4px 0 0">Finish all ${p.tasks.length} this week: +100 influencer points.</p>
  <div class="inf-tech"><small>Technique of the month</small><p>${h(p.technique)}</p></div></div>`}
function points(d){const P=d.points,locked=!!d.preview;
 return `<div class="card"><h2>Influencer points</h2><div style="display:flex;justify-content:space-between;align-items:baseline"><strong style="font-size:34px;font-variant-numeric:tabular-nums">${n(P.balance)}</strong><span class="muted" style="font-size:14px">${P.mult}× per $1 sold</span></div>
  <p class="muted" style="font-size:15px;margin:6px 0 12px">Every order through your link or code earns points.${P.order_perks.length?' Big orders earn more: '+P.order_perks.map(h).join(' · ')+'.':''}</p>
  ${P.rewards.map(r=>`<div class="inf-rw"><div class="ic" aria-hidden="true">${r.icon}</div><div style="flex:1;min-width:0"><b>${h(r.name)}${r.free_left?`<span class="free">${r.free_left} free</span>`:''}</b><span>${h(r.blurb)}</span><span style="color:var(--gold-d);font-weight:700;margin-top:4px">${r.free_left?'Free this month with your level':n(r.cost)+' points'}</span></div>
   <button data-redeem="${h(r.id)}" ${locked||(!r.free_left&&P.balance<r.cost)?'class="ghost" disabled':''}>${locked?'Soon':'Get it'}</button></div>`).join('')}
  ${locked?'<p class="muted" style="font-size:14px;margin:0">Rewards open after your preview month. Your points are saved for you.</p>':''}
  ${P.ledger.length?`<p style="font-weight:700;margin:16px 0 4px">Recent</p>${P.ledger.slice(0,INF.allLed?30:6).map(l=>`<div class="inf-led"><span>${h(l.note)}<br><small class="muted">${new Date(l.at*1000).toLocaleDateString('en-US',{month:'short',day:'numeric'})}</small></span><b class="${l.points<0?'neg':''}">${l.points>0?'+':''}${n(l.points)}</b></div>`).join('')}${P.ledger.length>6&&!INF.allLed?'<button class="link" id="infAllLed">See all</button>':''}`:''}</div>`}

// ---------- Me: our values ----------
function values(){const d=INF.d;if(!d)return '';return `<div class="card"><h2>Who we are</h2>${d.values.map(v=>`<div class="inf-val"><b>${h(v.t)}</b><span>${h(v.why)}</span></div>`).join('')}<button class="ghost" id="infWelcome" style="width:100%;margin-top:10px">See the welcome again</button></div>`}

// ---------- the welcome: values first ----------
function slides(){const d=INF.d,first=h(d.first||'');const s=[{n:'',t:`Welcome${first?', '+first:''}.`,p:['This is Glow Influencers.','Before we talk about how to sell, we want you to know who we are and why we do what we do.']}];
 d.values.forEach((v,i)=>s.push({n:'0'+(i+1),t:v.t,p:[v.why]}));
 s.push(d.preview?{n:'',t:'Your preview month',p:['Your first 30 days are a preview. You earn Glow Points (store credit, with 25% extra) while you build your habits.','After that you choose cash or credit, your levels open, and next month’s plan is made for you from how this month went.']}
  :{n:'',t:'How you rise',p:['Five levels, from Rising to Icon. Your level each month comes from what you sold the month before, and each level pays more and unlocks more.','Every order earns influencer points you can trade for a product to film, a flash code for your followers or a shout-out from Heather.']});
 s.push({n:'',t:'Be the glow.',p:['Show up every day. The rest follows.','Every morning, your GLOW is waiting on Home: Growth, Leadership, Opportunity, Wellness, and Be the glow.'],last:true});return s}
function onboard(){const S2=slides(),i=Math.min(INF.step,S2.length-1),x=S2[i];let el=$$('#infOn');if(!el){el=document.createElement('div');el.id='infOn';el.className='inf-on';el.setAttribute('role','dialog');el.setAttribute('aria-modal','true');document.body.appendChild(el)}
 el.innerHTML=`${sun(720)}<div class="body"><div class="fade" key="${i}">${x.n?`<div class="num">${x.n} / 0${S2.length-3}</div>`:''}<h1>${x.t}</h1>${x.p.map(p=>`<p>${h(p)}</p>`).join('')}<div class="dots">${S2.map((_,k)=>`<i class="${k===i?'on':''}"></i>`).join('')}</div></div></div>
 <div class="foot">${i?'<button class="back" id="infBack">Back</button>':''}<button id="infNext">${x.last?'I’m in':i?'Next':'Show me'}</button></div>`;
 $$('#infNext').onclick=async()=>{try{window.buzz&&buzz()}catch{}if(x.last){el.remove();document.body.style.overflow='';INF.d.seen_values=true;api('/partner/inf/seen',{}).catch(()=>{});return}INF.step++;onboard()};
 const b=$$('#infBack');if(b)b.onclick=()=>{INF.step--;onboard()};document.body.style.overflow='hidden';$$('#infNext').focus()}

// ---------- paint into the page ----------
INF.paint=()=>{const home=$$('#inf-home');if(home)home.innerHTML=renewBanner()+hero()+deck();const r=$$('#inf-rise');if(r)r.innerHTML=rise();const me=$$('#inf-me');if(me)me.innerHTML=values();
 const rt=$$('#infRetry');if(rt)rt.onclick=()=>INF.load(true);const al=$$('#infAllLed');if(al)al.onclick=()=>{INF.allLed=true;INF.paint()};const w=$$('#infWelcome');if(w)w.onclick=()=>{INF.step=0;onboard()};
 if(INF.d&&!INF.d.seen_values&&!$$('#infOn')&&!INF.shown){INF.shown=true;INF.step=0;onboard()}};
INF.afterRender=()=>{INF.paint();INF.load()};
const _paint=INF.paint;INF.paint=()=>{_paint();renewGate()};

document.addEventListener('click',async e=>{
 const c=e.target.closest('[data-deck]');if(c&&INF.d){INF.deck=(INF.deck+1)%INF.d.advice.length;try{window.buzz&&buzz()}catch{}const home=$$('#inf-home');if(home)home.innerHTML=renewBanner()+hero()+deck();return}
 const t=e.target.closest('[data-task]');if(t&&INF.d&&INF.d.plan){const i=Number(t.dataset.task),on=!INF.d.plan.done[i];t.disabled=true;try{const r=await api('/partner/inf/check',{task:i,done:on});INF.d.plan.done=r.done;INF.d.points.balance=r.balance;try{window.buzz&&buzz()}catch{}if(r.bonus){window.toast&&toast('A full week ✨ +'+r.bonus+' points');window.celebrate&&celebrate();INF.load(true)}}catch(x){window.toast&&toast(x.message)}INF.paint();return}
 const rd=e.target.closest('[data-redeem]');if(rd&&INF.d)return redeemSheet(INF.d.points.rewards.find(r=>r.id===rd.dataset.redeem))});
document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches&&e.target.matches('[data-deck]')){e.preventDefault();e.target.click()}});

function redeemSheet(r){if(!r)return;const el=document.createElement('div');el.className='inf-sheet';const close=()=>el.remove();
 el.innerHTML=`<div role="dialog" aria-modal="true"><h3>${r.icon} ${h(r.name)}</h3><p class="muted" style="margin:0 0 12px">${h(r.blurb)}</p>
 ${r.id==='film'?'<label for="infDet">Which product would you like to film?</label><textarea id="infDet" maxlength="300" placeholder="For example: GHK-Cu, or “surprise me”"></textarea>':r.id==='shoutout'?'<label for="infDet">Anything Heather should say? (optional)</label><textarea id="infDet" maxlength="300" placeholder="Your @handle, what you love about Glow Lab…"></textarea>':''}
 <p style="font-weight:700;margin:12px 0">${r.free_left?'Free this month with your level.':n(r.cost)+' points'}</p><p class="err" role="alert"></p>
 <div style="display:flex;gap:8px"><button class="ghost" id="infX" style="flex:1">Not now</button><button id="infGo" style="flex:2">${r.id==='flash'?'Make my code':'Send my request'}</button></div></div>`;
 document.body.appendChild(el);el.onclick=e=>{if(e.target===el)close()};el.querySelector('#infX').onclick=close;
 el.querySelector('#infGo').onclick=async ev=>{const b=ev.target;b.disabled=true;const det=el.querySelector('#infDet');
  try{const x=await api('/partner/inf/redeem',{id:r.id,details:det?det.value:''});try{window.buzz&&buzz()}catch{}window.celebrate&&celebrate();
   el.firstElementChild.innerHTML=x.code?`<h3>⚡ Your flash code</h3><p class="muted" style="margin:0">10% off for your followers until ${new Date(x.expires*1000).toLocaleString('en-US',{weekday:'short',hour:'numeric',minute:'2-digit'})}. Every order still counts for you.</p><div class="inf-code">${h(x.code)}</div><button style="width:100%" data-copy="${h(x.code)}" data-what="Code copied">Copy code</button><button class="ghost" style="width:100%;margin-top:8px" id="infX2">Done</button>`
    :`<h3>Request sent ✨</h3><p>${r.id==='film'?'The team will pick your product and send it to you. We’ll email you when it ships.':'Heather’s team has your request. We’ll let you know when your shout-out is planned.'}</p><button style="width:100%" id="infX2">Done</button>`;
   el.querySelector('#infX2').onclick=close;INF.load(true)}
  catch(x){el.querySelector('.err').textContent=x.message;b.disabled=false}}}

// ---------- the new application (current affiliates, Dec 2026) ----------
// In the app: a card on Home until it is in; after the deadline the app shows only the form. From the email link
// (#renew=<id>.<token>) the same form opens on its own page, no sign-in needed.
const RW_CSS=`.inf-rw-card{border-radius:22px;padding:16px;margin:0 0 14px;background:linear-gradient(135deg,#fff8e6,#fff);border:1px solid #ecd9a8}
.inf-rw-card b{display:block;font-family:Georgia,serif;font-size:21px;font-weight:400}.inf-rw-card p{margin:4px 0 12px;color:var(--muted);font-size:15px}.inf-rw-card button{width:100%}
.inf-form h4{font:800 12px/1.2 -apple-system,system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:var(--gold-d);margin:22px 0 8px}
.inf-form .q{font-weight:600;margin:12px 0 8px}.inf-chips{display:flex;flex-wrap:wrap;gap:8px}
.inf-chip{position:relative;margin:0;font-weight:600}.inf-chip input{position:absolute;opacity:0;width:1px;height:1px}
.inf-chip span{display:inline-flex;align-items:center;min-height:44px;padding:8px 14px;border-radius:999px;border:1px solid var(--line);background:#fff;color:var(--ink);font-size:15px;cursor:pointer}
.inf-chip input:checked+span{background:var(--ink);color:#fff;border-color:var(--ink)}.inf-chip input:focus-visible+span{outline:3px solid var(--gold);outline-offset:2px}
.inf-form .grid2{display:grid;grid-template-columns:1fr 1fr;gap:8px}.inf-form .grid2 label{margin:0}.inf-form .grid2 input{margin-top:4px}
.inf-form label.sm{font-size:14px;font-weight:600;color:var(--muted);margin:0}
.inf-form select,.inf-form textarea{width:100%;padding:13px;border:1px solid var(--line);border-radius:12px;background:#fff;font:inherit;font-size:17px;color:var(--ink)}
.inf-form textarea{min-height:84px}.inf-agree{display:flex;gap:10px;align-items:flex-start;font-weight:500;margin:16px 0 0}.inf-agree input{width:22px;height:22px;flex:none;margin-top:4px;accent-color:#c9a24b}
.inf-form .go{width:100%;margin-top:16px;min-height:54px}.inf-agree span{font-family:Georgia,serif;font-size:20px}.inf-fine{font-size:13px;color:var(--muted);margin:8px 0 0 32px}.inf-auth .inf-fine{color:#c9bba0}
.inf-auth .inf-form h4{color:#e2c178}.inf-auth .inf-form .q,.inf-auth .inf-agree{color:#f6ecd8}.inf-auth .inf-chip span{background:rgba(255,255,255,.06);border-color:rgba(226,193,120,.35);color:#f6ecd8}
.inf-auth .inf-chip input:checked+span{background:#e2c178;color:#1a140c;border-color:#e2c178}.inf-auth .inf-form label.sm{color:#d9c49a}
.inf-auth .inf-form select,.inf-auth .inf-form textarea{background:rgba(255,255,255,.94);border-color:transparent}
.inf-gate{position:fixed;inset:0;z-index:58;overflow:auto;background:var(--bg)}.inf-gate>div{max-width:560px;margin:0 auto;padding:calc(22px + env(safe-area-inset-top,0px)) 18px calc(40px + env(safe-area-inset-bottom,0px))}
@media (max-width:380px){.inf-form .grid2{grid-template-columns:1fr}}`;
{const x=document.createElement('style');x.textContent=RW_CSS;document.head.appendChild(x)}
function renewBanner(){const r=INF.d&&INF.d.renewal;if(!r)return '';
 if(r.status==='invited'&&!r.missed)return `<div class="inf-rw-card"><b>Your Glow Influencers application</b><p>Due ${h(r.deadline_text)} · ${r.days_left} day${r.days_left===1?'':'s'} left. Your link and code keep working until then. It takes about 3 minutes.</p><button data-renew>Fill it out</button></div>`;
 if(r.status==='submitted')return `<div class="inf-rw-card"><b>Application in ✨</b><p>Thank you. A real person on our team is looking it over. Your link and code keep working.</p></div>`;
 if(r.status==='declined')return `<div class="inf-rw-card"><b>Thank you for applying</b><p>We’re not able to bring you into Glow Influencers right now. You’re always welcome to shop with us.</p></div>`;
 return ''}
function renewForm(r){const c=r.choices,p=r.prefill||{},a=r.answers||{},chip=(type,name,val,label,on)=>`<label class="inf-chip"><input type="${type}" name="${name}" value="${h(val)}" ${on?'checked':''}><span>${h(label)}</span></label>`;
 const v=k=>h(a[k]||p[k]||'');
 return `<form class="inf-form" id="infRenew" novalidate>
 <h4>You</h4><p class="q">How much have you sold online or shared products before?</p><div class="inf-chips">${Object.entries(c.experience).map(([k,l])=>chip('radio','experience',k,l,a.experience===k)).join('')}</div>
 <h4>Your goals</h4><p class="q">What do you want from Glow Influencers? Pick any.</p><div class="inf-chips">${Object.entries(c.goals).map(([k,l])=>chip('checkbox','goals',k,l,(a.goals||[]).includes(k))).join('')}</div>
 <label class="sm" for="rwGoals" style="display:block;margin-top:12px">Anything else you’re working toward? (optional)</label><textarea id="rwGoals" name="goals_text" maxlength="600">${h(a.goals_text||'')}</textarea>
 <p class="q">How much time a week can you give it?</p><div class="inf-chips">${Object.entries(c.hours).map(([k,l])=>chip('radio','hours',k,l,a.hours===k)).join('')}</div>
 <h4>Where you share</h4><div class="grid2">${[['instagram','Instagram','@yourname'],['tiktok','TikTok','@yourname'],['facebook','Facebook',''],['youtube','YouTube',''],['website','Website','yoursite.com'],['phone','Phone (optional)','']].map(([k,l,ph])=>`<label class="sm">${l}<input name="${k}" maxlength="160" value="${v(k)}" placeholder="${ph}" ${k==='phone'?'type="tel" autocomplete="tel"':''}></label>`).join('')}</div>
 <p class="q">Where is most of your audience?</p><div class="inf-chips">${Object.entries(c.platforms).map(([k,l])=>chip('radio','main',k,l,a.main===k)).join('')}</div>
 <p class="q">About how many followers there?</p><div class="inf-chips">${Object.entries(c.sizes).map(([k,l])=>chip('radio','audience_size',k,l,a.audience_size===k)).join('')}</div>
 <label class="sm" for="rwAbout" style="display:block;margin-top:14px">How do you share Glow Lab today? (optional)</label><textarea id="rwAbout" name="about" maxlength="1200">${h(a.about||'')}</textarea>
 <label class="inf-agree"><input type="checkbox" name="agree"><span>Ready to get your Glow On?</span></label><p class="sm inf-fine">By sending this you agree to present Glow Lab products for research use only, with no health claims.</p>
 <p class="err" role="alert"></p><button class="go">Send my application</button></form>`}
function renewData(f){const fd=new FormData(f),o={goals:fd.getAll('goals'),agree:!!f.agree.checked};for(const k of ['experience','hours','main','audience_size','goals_text','instagram','tiktok','facebook','youtube','website','phone','about'])o[k]=fd.get(k)||'';return o}
function wireRenew(f,send,done){f.onsubmit=async e=>{e.preventDefault();const b=f.querySelector('.go'),err=f.querySelector('.err');b.disabled=true;err.textContent='';try{await send(renewData(f));done()}catch(x){err.textContent=x.message||'That did not go through. Try again.';b.disabled=false;err.scrollIntoView({block:'center',behavior:'smooth'})}}}
function renewSheet(){const r=INF.d&&INF.d.renewal;if(!r)return;const el=document.createElement('div');el.className='inf-sheet';
 el.innerHTML=`<div role="dialog" aria-modal="true" aria-label="Glow Influencers application"><h3>Your application</h3><p class="muted" style="margin:0">About 3 minutes. Due ${h(r.deadline_text)}.</p>${renewForm(r)}<button class="ghost" id="rwX" style="width:100%;margin-top:8px">Not now</button></div>`;
 document.body.appendChild(el);el.querySelector('#rwX').onclick=()=>el.remove();
 wireRenew(el.querySelector('#infRenew'),d=>api('/partner/inf/renew',d),()=>{el.remove();window.celebrate&&celebrate();window.toast&&toast('Application sent ✨');INF.load(true)})}
// After the deadline: only the form.
function renewGate(){const r=INF.d&&INF.d.renewal,g=$$('#infGate');if(!(r&&r.missed)){if(g)g.remove();return}if(g)return;
 const el=document.createElement('div');el.id='infGate';el.className='inf-gate';el.innerHTML=`<div><div class="logo" style="text-align:center">GLOW <b>INFLUENCERS</b></div><p class="hello" style="text-align:center">One step to keep going, ${h(r.first)}</p><p class="center muted">Your application was due ${h(r.deadline_text)}. Your shop link is paused until you send it. It takes about 3 minutes.</p>${renewForm(r)}</div>`;
 document.body.appendChild(el);wireRenew(el.querySelector('#infRenew'),d=>api('/partner/inf/renew',d),()=>{el.remove();window.celebrate&&celebrate();window.toast&&toast('Application sent ✨');INF.load(true)})}
document.addEventListener('click',e=>{if(e.target.closest('[data-renew]'))renewSheet()});
// From the email link.
INF.renewPage=async token=>{const shell=inner=>{app.innerHTML=INF.authShell(inner)};const app=$$('#app');shell('<p class="center muted">Loading your application…</p>');
 let r;try{r=await api('/partner/renew/check',{token})}catch(x){shell(`<p class="hello">This link has expired</p><p class="center">${h(x.message)}</p><p class="center"><a class="abtn" href="/influencers">Go to sign in</a></p>`);return}
 if(r.status==='submitted'||r.status==='approved'||r.status==='declined'){shell(`<p class="hello">${r.status==='approved'?'You’re in ✨':'Thank you, '+h(r.first)}</p><p class="center">${r.status==='approved'?'Your application was approved. Sign in to your app to start.':r.status==='declined'?'Your application was reviewed. Thank you for everything you’ve shared.':'Your application is in. A real person on our team is looking it over, and your link and code keep working.'}</p><p class="center"><a class="abtn" href="/influencers">Open my app</a></p>`);return}
 shell(`<p class="hello">Welcome, ${h(r.first)}</p><p class="center muted">Your Glow Influencers application. About 3 minutes${r.deadline_text?', due '+h(r.deadline_text):''}.</p>${renewForm(r)}`);
 wireRenew($$('#infRenew'),d=>api('/partner/renew',{...d,token}),()=>{history.replaceState(null,'',location.pathname);window.celebrate&&celebrate();shell(`<p class="hello">Application sent ✨</p><p class="center">Thank you, ${h(r.first)}. A real person on our team will look it over soon, and we’ll email you. Your link and code keep working.</p><p class="center"><a class="abtn" href="/influencers">Open my app</a></p>`)})};
})();
