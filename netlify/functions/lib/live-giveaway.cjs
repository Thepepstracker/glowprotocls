'use strict';
// Live giveaway (Jonah, 12 Dec 2026). Mom runs it on the big screen during the TikTok live; customers watch it in the app.
//
// THE RULES (Jonah):
//  - Get on the board: a paid Glow order placed while entries are open, or the free trivia (no purchase necessary,
//    same chance — Georgia O.C.G.A. 16-12-20 / 10-1-393(b)(16)). A person's name is on the board at most once at a time.
//  - 14 prizes are drawn one at a time. The 15th and last draw is the $500 grand prize.
//  - When someone is drawn for one of the 14, Mom taps what they say on the live:
//      KEEP  -> they win that prize and their name leaves the board.
//      GO FOR THE $500 -> they give the prize back, it is redrawn right away, and their name stays on the board for the
//                         $500 final only.
//  - A winner who kept a prize can get back on the board for the $500 final only, once: one more order placed during the
//    live (or the trivia again). So at most 2 entries per person: the first one, and one comeback after a win.
//  - The draw is decided on the server (crypto randomness) when Mom presses Draw. Every screen plays the same reveal
//    from the same start time and the same reel of names.
// Stored as live_giveaway/current.
const crypto=require('crypto');
const {transaction}=require('./store-db.cjs');
const now=()=>Math.floor(Date.now()/1000);
const bad=(m,status=400)=>{const e=new Error(m);e.status=status;throw e};
const clean=(v,n)=>String(v??'').replace(/[\u0000-\u001f<>]/g,'').trim().slice(0,n);
const emailOf=v=>{const e=String(v||'').trim().toLowerCase();return /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/.test(e)?e:''};
const display=n=>{const p=clean(n,60).split(/\s+/).filter(Boolean);if(!p.length)return 'Glow friend';const f=p[0].replace(/^./,c=>c.toUpperCase());return p.length>1?f+' '+p[p.length-1][0].toUpperCase()+'.':f};
const norm=v=>String(v||'').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,' ').trim();
const SPIN_MS=9000,PAUSE_MS=700,CONGRATS_MS=2600,DRUM_MS=3200,LEAD_MS=1500; // the reveal timeline every screen follows
const REVEAL_MS=SPIN_MS+PAUSE_MS+CONGRATS_MS+DRUM_MS;
const id=()=>crypto.randomBytes(6).toString('hex');

// 14 prizes + the $500 grand prize. Cash-value prizes are Glow store credit (Georgia: promotional prizes must be noncash).
const DEFAULT_PRIZES=[
 {name:'Pep Ho for Life set',value:'$40',items:['Pep Ho for Life tee','Pep Ho for Life tote bag','Pep Ho for Life zipper pouch']},
 {name:'NAD+ Nasal Spray',value:'$34',items:['NAD+ Nasal Spray · 500 mg']},
 {name:'Angel’s Wings Duo',value:'$68',items:['Protocol 01 · 15 mL','Glow Eyes Luxe with KPV · 10 mL']},
 {name:'2 sets of The Mantel Minis',value:'$40',items:['2 × The Mantel Minis','Protocol 01, Protocol 02, Rose Recovery Mist, Cu-Hair 02 and Glow Eyes minis']},
 {name:'Epithalon set',value:'$232',items:['Epithalon · 10 mg · Kit of 10']},
 {name:'Metabolic Reset',value:'$88',items:['Metabolic Reset · 10 mg']},
 {name:'GLP-2T 15 mg Kit',value:'$419',items:['GLP-2T · 15 mg · Kit of 10']},
 ...[1,2,3,4,5].map(()=>({name:'$100 Glow store credit',value:'$100',items:['$100 to spend at Glow Lab']})),
 ...[1,2].map(()=>({name:'$250 Glow store credit',value:'$250',items:['$250 to spend at Glow Lab']})),
 {name:'GRAND PRIZE · $500 Glow store credit',value:'$500',items:['$500 to spend at Glow Lab'],grand:true},
];
const fresh=()=>({id:id(),title:'Glow Lab Live Giveaway',status:'setup',created:now(),opened_at:null,closed_at:null,
 prizes:DEFAULT_PRIZES.map(p=>({id:id(),...p,items:[...p.items]})),free:[],draws:[]});
async function load(s){let g=await s.get('live_giveaway','current');if(!g){g=fresh();await s.put('live_giveaway','current',g)}return g}

// Placed orders count right away (Jonah: "the name pops up after they order"), paid or still awaiting payment; canceled/expired/test don't.
const paid=o=>o&&o.is_test===false&&!o.comped&&(o.brand||'glow')==='glow'&&['awaiting_payment','paid','shipped'].includes(o.status);
const prizeOf=(g,pid)=>g.prizes.find(p=>p.id===pid)||{};
const isGrand=(g,d)=>!!prizeOf(g,d.prize_id).grand;
// Prizes for one box (Jonah, 13 Dec 2026: "make sure the giveaway winners their prizes are popped up in the packing area
// since theyre not on the packing slip"): what a winner KEPT (or the grand prize), matched by the order they entered with
// (any order in the box) or by the email they entered with. Store credit is marked credit (nothing to pack).
function boxPrizes(g,ids,email){if(!g||!Array.isArray(g.draws))return[];const e=String(email||'').trim().toLowerCase();
 return g.draws.filter(d=>(d.decision==='keep'||isGrand(g,d))&&((d.order_id&&ids.includes(d.order_id))||(e&&String(d.key||'').trim().toLowerCase()===e))).map(d=>{const name=prizeOf(g,d.prize_id).name||'';return{n:d.n,name,credit:/store credit/i.test(name)}})}
const claimed=(g,pid)=>g.draws.some(d=>d.prize_id===pid&&(d.decision==='keep'||isGrand(g,d)));
// Draw order (Jonah): first a $250, then a $100, then random from the rest; the $500 last. A given-back prize is redrawn next.
function nextPrize(g){const last=g.draws[g.draws.length-1];if(last&&last.decision==='up'&&!claimed(g,last.prize_id))return prizeOf(g,last.prize_id);
 const left=g.prizes.filter(p=>!p.grand&&!claimed(g,p.id));if(!left.length)return g.prizes.find(p=>p.grand&&!claimed(g,p.id))||null;
 const c=g.prizes.filter(p=>!p.grand).length-left.length,by=v=>left.find(p=>/\$\s?250\b/.test(p.name+' '+p.value)&&v==250||/\$\s?100\b/.test(p.name+' '+p.value)&&v==100);
 if(c===0&&by(250))return by(250);if(c<=1&&by(100))return by(100);
 const h=crypto.createHash('sha256').update(g.id+':'+c).digest().readUInt32BE(0);return left[h%left.length]}
const pendingDraw=g=>{const d=g.draws[g.draws.length-1];return d&&!isGrand(g,d)&&!d.decision?d:null};

// Everyone who entered, with where they stand right now.
//   all      on the board for every draw
//   pending  just drawn, waiting for Keep / Go for the $500
//   final    on the board for the $500 final only (gave a prize back, or came back after keeping one)
//   kept     won a prize and kept it; off the board until one comeback entry
//   grand    won the $500
async function people(s,g){
 const map=new Map();if(!g.opened_at)return [];
 const end=g.closed_at||Infinity,add=(key,ev)=>{let p=map.get(key);if(!p){p={key,name:display(ev.name),events:[]};map.set(key,p)}p.events.push(ev)};
 for(const o of await s.list('orders')){if(!paid(o))continue;const t=Number(o.created||o.paid||0);if(!(t>=g.opened_at&&t<=end))continue;const e=emailOf(o.customer?.email);if(e)add(e,{t,via:'order',order_id:o.id,name:o.customer?.name})}
 for(const f of g.free||[])if(f.at>=g.opened_at&&f.at<=end)add(f.email,{t:f.at,via:f.manual?'trivia':'free',name:f.name});
 const out=[];
 for(const p of map.values()){p.events.sort((a,b)=>a.t-b.t);const first=p.events[0],mine=g.draws.filter(d=>d.key===p.key);
  const grand=mine.find(d=>isGrand(g,d)),kept=mine.find(d=>d.decision==='keep'&&!isGrand(g,d)),up=mine.find(d=>d.decision==='up'),pend=mine.find(d=>!d.decision&&!isGrand(g,d));
  let status='all',back=null;
  if(grand)status='grand';
  else if(kept){back=p.events.slice(1).find(e=>e.t>=kept.decided_at)||null;status=back?'final':'kept'}
  else if(pend)status='pending';
  else if(up)status='final';
  out.push({key:p.key,name:p.name,status,via:first.via,order_id:(p.events.find(e=>e.order_id)||{}).order_id||null,entries:back?2:1,kept:kept?prizeOf(g,kept.prize_id).name:null,up:!!up,back:!!back});
 }
 return out;
}
const onBoard=p=>['all','pending','final'].includes(p.status);

function drawView(d,g){if(!d)return null;const p=prizeOf(g,d.prize_id);
 return{n:d.n,start_ms:d.start_ms,spin_ms:SPIN_MS,pause_ms:PAUSE_MS,congrats_ms:CONGRATS_MS,drum_ms:DRUM_MS,reveal_ms:REVEAL_MS,name:d.name,reel:d.reel,order:d.order,redraw:!!d.redraw,
  prize:{id:p.id,name:p.name,value:p.value,items:p.items||[],grand:!!p.grand},decision:isGrand(g,d)?'keep':d.decision||null,decided_ms:d.decided_ms||null}}

function messageFor(me){if(!me)return null;
 return{all:'You’re on the board ✓',pending:'You were just drawn! 🎉',final:me.up?'You’re going for the $500! 💰':'You’re back on the board for the $500 💰',kept:'You won '+me.kept+'! 🎉',grand:'You won the $500!!! 🏆'}[me.status]}

async function publicState(s,g,email){
 const list=await people(s,g),board=list.filter(onBoard),me=email?list.find(p=>p.key===email):null,pend=pendingDraw(g);
 const left=g.prizes.filter(p=>!p.grand&&!claimed(g,p.id)).length,grand=g.prizes.find(p=>p.grand);
 return{id:g.id,title:g.title,status:g.status,server_ms:Date.now(),count:board.length,
  board:board.slice(0,800).map(p=>({name:p.name,final:p.status==='final'})),
  prizes:g.prizes.map(p=>{const d=g.draws.find(x=>x.prize_id===p.id&&(x.decision==='keep'||isGrand(g,x)));return{id:p.id,name:p.name,value:p.value,items:p.items,grand:!!p.grand,winner:d?d.name:null}}),
  left,grand_ready:!!grand&&left===0&&!claimed(g,grand.id),done:!!grand&&claimed(g,grand.id),
  draw:drawView(g.draws[g.draws.length-1],g),waiting:!!pend,next:(()=>{const n=nextPrize(g);return n?{id:n.id,name:n.name,grand:!!n.grand,redraw:g.draws.some(d=>d.prize_id===n.id)}:null})(),
  winners:g.draws.filter(d=>d.decision==='keep'||isGrand(g,d)).map(d=>({n:d.n,name:d.name,prize:prizeOf(g,d.prize_id).name,grand:isGrand(g,d)})),
  going_for_500:g.draws.filter(d=>d.decision==='up').map(d=>d.name),
  me:email?(me?{entered:true,status:me.status,via:me.via,kept:me.kept,back:me.back,message:messageFor(me)}:{entered:false}):null,
  trivia:g.trivia&&g.trivia.q?{q:g.trivia.q}:null};
}

async function publicRoute(path,body,h,method){
 if(path==='/giveaway/live'&&method==='GET')return transaction(async s=>{const g=await load(s);let email='';try{email=emailOf((await require('./customer-accounts.cjs').session(s,h))?.email)}catch{}
  if(!email&&h['x-giveaway-email'])email=emailOf(h['x-giveaway-email']);return{status:200,headers:{'Cache-Control':'no-store'},body:await publicState(s,g,email)}});
 if(path==='/giveaway/enter'&&method==='POST')return transaction(async s=>{const g=await load(s);
  if(g.status!=='open')bad(g.status==='setup'?'Entries open when the live giveaway starts.':'Entries are closed for this giveaway.',409);
  const email=emailOf(body.email),name=clean(body.name,60);if(!name)bad('Please enter your name.');if(!email)bad('Please enter a real email address.');
  if(!body.agree)bad('Please tick the box to agree to the giveaway rules.');
  const tq=g.trivia||{};if(tq.q){const ans=clean(body.answer,120);if(!ans)bad('Answer the trivia question to enter.');if(tq.a&&!norm(ans).includes(norm(tq.a)))bad('Not quite — try again!',422)}
  const me=(await people(s,g)).find(p=>p.key===email);
  if(me){if(onBoard(me))return{status:200,headers:{},body:{ok:true,already:true}};
   if(me.status==='grand')bad('You already won the $500! 🏆',409);
   if(me.status==='kept'&&me.back)bad('You’re already back on the board for the $500.',409)}
  if((g.free||[]).length>=5000)bad('Entries are full.',409);
  g.free=[...(g.free||[]),{email,name,at:now()}];await s.put('live_giveaway','current',g);return{status:200,headers:{},body:{ok:true,back:!!me}}});
 return null;
}

async function adminView(s,g){const list=await people(s,g),pub=await publicState(s,g,'');
 return{...pub,people:list.length,buyers:list.filter(p=>p.via==='order').length,free:list.filter(p=>p.via!=='order').length,opened_at:g.opened_at,closed_at:g.closed_at,
  prizes_edit:g.prizes,trivia_edit:g.trivia||{q:'',a:''},
  undrawn:g.prizes.filter(p=>!claimed(g,p.id)&&(!p.grand||pub.left===0)).map(p=>({id:p.id,name:p.name,grand:!!p.grand})),
  next_prize:(nextPrize(g)||{}).id||null,
  can_undo:!!(()=>{const d=g.draws[g.draws.length-1];return d&&d.decision&&!isGrand(g,d)})(),
  winners_detail:g.draws.filter(d=>d.decision==='keep'||isGrand(g,d)).map(d=>{const p=list.find(x=>x.key===d.key)||{};return{n:d.n,name:d.name,via:d.via,order_id:d.order_id,key:d.key,email:/^trivia:/.test(d.key)?'(from the live chat)':d.key,prize:prizeOf(g,d.prize_id).name,grand:isGrand(g,d),status:p.status,can_put_back:p.status==='kept'&&!p.back}})}}

async function adminRoute(path,body,method,actor){
 if(path==='/admin/live-giveaway'&&method==='GET')return transaction(async s=>adminView(s,await load(s)));
 if(method!=='POST')return null;
 return transaction(async s=>{let g=await load(s);const t=Date.now();
  if(path==='/admin/live-giveaway/save'){if(g.draws.length)bad('Prizes are locked once the drawing starts.',409);
   const prizes=(Array.isArray(body.prizes)?body.prizes:[]).slice(0,40).map(p=>({id:clean(p.id,20)||id(),name:clean(p.name,80),value:clean(p.value,20),items:(Array.isArray(p.items)?p.items:String(p.items||'').split('\n')).map(x=>clean(x,100)).filter(Boolean).slice(0,10),grand:!!p.grand})).filter(p=>p.name);
   if(!prizes.length)bad('Add at least one prize.');if(prizes.filter(p=>p.grand).length!==1)bad('Mark exactly one prize as the grand prize (start its line with *).');
   g.prizes=[...prizes.filter(p=>!p.grand),...prizes.filter(p=>p.grand)];if(body.title)g.title=clean(body.title,80)}
  else if(path==='/admin/live-giveaway/trivia'){g.trivia={q:clean(body.q,200),a:clean(body.a,120)}}
  else if(path==='/admin/live-giveaway/add'){const name=clean(body.name,60);if(!name)bad('Type the name to add.');if(g.status!=='open')bad('Open entries first.',409);g.free=[...(g.free||[]),{email:'trivia:'+id(),name,manual:true,at:now()}]}
  else if(path==='/admin/live-giveaway/putback'){if(g.status!=='open')bad('Open entries first.',409);const p=(await people(s,g)).find(x=>x.key===String(body.key||''));if(!p)bad('Not found.',404);
   if(p.status!=='kept'||p.back)bad('They can’t come back on the board right now.',409);g.free=[...(g.free||[]),{email:p.key,name:p.name,manual:/^trivia:/.test(p.key),at:now()}]}
  else if(path==='/admin/live-giveaway/open'){const since=Number(body.since);if(!g.opened_at)g.opened_at=Number.isFinite(since)&&since<=now()&&since>=now()-12*3600?Math.floor(since):now();g.status='open';g.closed_at=null}
  else if(path==='/admin/live-giveaway/close'){if(g.status!=='open')bad('Entries are not open.',409);g.status='closed';g.closed_at=now()}
  else if(path==='/admin/live-giveaway/draw'){
   if(g.status==='setup')bad('Open entries first.',409);
   const last=g.draws[g.draws.length-1];if(last&&t<last.start_ms+REVEAL_MS)bad('Let this reveal finish first.',409);
   if(pendingDraw(g))bad('First tap Keep or Go for the $500 for '+pendingDraw(g).name+'.',409);
   const left=g.prizes.filter(p=>!p.grand&&!claimed(g,p.id));
   let prize=g.prizes.find(p=>p.id===body.prize_id);
   if(!prize)prize=nextPrize(g);
   if(!prize||!prize.id)bad('No prize to draw.',409);if(claimed(g,prize.id))bad('That prize is already won.',409);
   if(prize.grand&&left.length)bad('The $500 is the last draw. '+left.length+' prize'+(left.length===1?'':'s')+' to go first.',409);
   const all=await people(s,g),pool=all.filter(p=>prize.grand?(p.status==='all'||p.status==='final'):p.status==='all');if(!pool.length)bad('Nobody on the board for this prize.',409);
   const w=pool[crypto.randomInt(pool.length)];
   // The reel every screen animates: up to 300 names from the pool, always including the winner, in a random order.
   const others=pool.filter(p=>p.key!==w.key);for(let i=others.length-1;i>0;i--){const j=crypto.randomInt(i+1);[others[i],others[j]]=[others[j],others[i]]}
   const reel=[...others.slice(0,299).map(p=>p.name),w.name];for(let i=reel.length-1;i>0;i--){const j=crypto.randomInt(i+1);[reel[i],reel[j]]=[reel[j],reel[i]]}
   g.draws=[...g.draws,{n:g.draws.length+1,prize_id:prize.id,key:w.key,name:w.name,via:w.via,order_id:w.order_id||null,reel,redraw:g.draws.some(d=>d.prize_id===prize.id),start_ms:t+LEAD_MS,order:crypto.randomInt(1e9),by:actor||'staff',at:now(),
    ...(prize.grand?{decision:'keep',decided_at:now(),decided_ms:t+LEAD_MS+REVEAL_MS}:{})}]}
  else if(path==='/admin/live-giveaway/decide'){const d=pendingDraw(g);if(!d)bad('Nobody is waiting on a choice.',409);
   if(t<d.start_ms+SPIN_MS)bad('Wait for the name to land.',409);if(!['keep','up'].includes(body.choice))bad('Choose Keep or Go for the $500.');
   d.decision=body.choice;d.decided_at=now();d.decided_ms=Math.max(t,d.start_ms+REVEAL_MS);d.decided_by=actor||'staff';g.draws=[...g.draws]}
  else if(path==='/admin/live-giveaway/undo'){const d=g.draws[g.draws.length-1];if(!d||!d.decision||isGrand(g,d))bad('Nothing to undo.',409);delete d.decision;delete d.decided_at;delete d.decided_ms;g.draws=[...g.draws]}
  else if(path==='/admin/live-giveaway/new'){if(body.confirm!=='NEW')bad('Type NEW to start a new giveaway.');const old=g;await s.put('live_giveaway','g-'+old.id,old);g=fresh();g.prizes=old.prizes.map(p=>({...p,id:id()}));g.title=old.title;g.trivia=old.trivia}
  else return null;
  await s.put('live_giveaway','current',g);return adminView(s,g);
 });
}

module.exports={boxPrizes,publicRoute,adminRoute,people,display,DEFAULT_PRIZES,SPIN_MS,PAUSE_MS,CONGRATS_MS,DRUM_MS,REVEAL_MS};
