'use strict';
// Live giveaway rules (Jonah, 12 Dec 2026): 14 prizes then the $500; Keep (off the board) or Go for the $500 (prize
// redrawn, name stays for the final only); a keeper gets one comeback entry for the final (order or trivia); a name is on
// the board once at a time; the $500 is drawn last from everyone still on the board.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-lg-'));Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'store.sqlite'),STORE_ADMIN_PASSWORD:'lg-test-admin-password',STORE_SESSION_SECRET:'lg-test-session-secret-long-enough-xx'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),lg=require('../../netlify/functions/lib/live-giveaway.cjs');
let clock=Date.parse('2026-12-12T20:30:00-05:00');const realNow=Date.now;Date.now=()=>clock;const advance=ms=>{clock+=ms};
after(()=>{Date.now=realNow;fs.rmSync(tmp,{recursive:true,force:true})});
const A=(p,b)=>lg.adminRoute('/admin/live-giveaway'+(p?'/'+p:''),b||{},p?'POST':'GET','Heather');
const pub=async email=>(await lg.publicRoute('/giveaway/live',{},email?{'x-giveaway-email':email}:{},'GET')).body;
const enter=(b)=>lg.publicRoute('/giveaway/enter',{agree:true,...b},{},'POST');
let oid=1;const order=(email,name)=>transaction(async s=>{const id='GLP-T'+(oid++);await s.put('orders',id,{id,brand:'glow',is_test:false,status:'paid',paid:Math.floor(clock/1000),created:Math.floor(clock/1000),customer:{email,name},items:[],total:1000});return id});
const finishReveal=()=>advance(lg.REVEAL_MS+100);
const by=(st,name)=>st.board.find(p=>p.name===name);

test('full night: keep, go for the $500, redraw, comeback, 2-entry limit, $500 last',async()=>{
 let st=await A('open');assert.equal(st.status,'open');
 await A('trivia',{q:'What color is the Glow Lab logo?',a:'gold'});
 // Buyers and trivia
 await order('amy@x.test','Amy Jones');await order('amy@x.test','Amy Jones'); // 2nd order while on the board: still one name
 await order('bo@x.test','Bo Lee');
 await assert.rejects(enter({name:'Cat Diaz',email:'cat@x.test',answer:'blue'}),/Not quite/);
 await enter({name:'Cat Diaz',email:'cat@x.test',answer:'Gold'});
 for(const n of ['Dee Fox','Eve Hill','Fay Ray','Gus Bell','Hal Moss','Ivy Park','Jo Cruz','Kim Kay','Lou Tate','Max Reed','Ned Ash','Oz Vega','Pia Lin'])await A('add',{name:n});
 st=await pub();assert.equal(st.count,16);assert.equal(st.board.filter(p=>p.name==='Amy J.').length,1);assert.equal(st.left,14);
 // The $500 can't be drawn first
 const grand=(await A()).prizes.find(p=>p.grand);await assert.rejects(A('draw',{prize_id:grand.id}),/last draw/);
 // Draw 1 → Go for the $500 → redraw of the same prize
 let a=await A('draw');const p1=a.draw.prize.id,w1=a.draw.name;assert.ok(a.waiting);
 await assert.rejects(A('decide',{choice:'up'}),/Wait for the name/);
 await assert.rejects(A('draw'),/finish/);
 advance(1600+lg.SPIN_MS);a=await A('decide',{choice:'up'});finishReveal();
 st=await pub();assert.ok(by(st,w1).final,'up → final only');assert.deepEqual(st.going_for_500,[w1]);assert.equal(st.left,14);
 assert.equal(a.next_prize,p1,'the given-back prize is next');
 a=await A('draw');assert.equal(a.draw.prize.id,p1);assert.ok(a.draw.redraw);assert.notEqual(a.draw.name,w1,'a $500-only name is not drawn for a regular prize');
 const w2=a.draw.name;advance(1600+lg.SPIN_MS);await A('decide',{choice:'keep'});finishReveal();
 st=await pub();assert.equal(by(st,w2),undefined,'keeper leaves the board');assert.equal(st.left,13);assert.equal(st.winners[0].name,w2);
 // Undo works on the last tap only
 a=await A('undo');assert.ok(a.waiting);advance(10);await A('decide',{choice:'keep'});
 // Draw the other 13, everyone keeps; make Cat (trivia, has email) a keeper so she can come back
 for(let i=0;i<13;i++){finishReveal();a=await A('draw');advance(1600+lg.SPIN_MS);await A('decide',{choice:'keep'})}
 finishReveal();st=await pub();assert.equal(st.left,0);assert.ok(st.grand_ready);
 // Comebacks: a keeper who orders again is back for the final; a second comeback is refused
 const kept=(await A()).winners_detail.filter(w=>!w.grand);const buyer=kept.find(w=>/@x\.test$/.test(w.email)&&w.order_id),triv=kept.find(w=>/^trivia:/.test(w.key));
 if(buyer){await order(buyer.email,buyer.name==='Amy J.'?'Amy Jones':'Bo Lee');st=await pub();assert.ok(by(st,buyer.name)?.final,'order brings a keeper back for the $500');
  await order(buyer.email,'x');st=await pub();assert.equal(st.board.filter(p=>p.name===buyer.name).length,1,'never on the board twice')}
 if(triv){a=await A('putback',{key:triv.key});st=await pub();assert.ok(by(st,triv.name)?.final);await assert.rejects(A('putback',{key:triv.key}),/can’t come back/)}
 // The $500: drawn from everyone on the board (all + final), and it ends the night
 const onBoard=new Set((await pub()).board.map(p=>p.name));a=await A('draw');assert.ok(a.draw.prize.grand);assert.ok(onBoard.has(a.draw.name));assert.equal(a.draw.decision,'keep');
 finishReveal();st=await pub();assert.ok(st.done);assert.equal(st.winners.length,15);assert.equal(st.winners.at(-1).grand,true);
 advance(2000);await assert.rejects(A('draw'),/No prize|already won/);
});

test('trivia re-entry from the page for a keeper, and refusals',async()=>{
 await A('new',{confirm:'NEW'});await A('open');await A('trivia',{q:'Q?',a:''});
 await enter({name:'Zed Zane',email:'zed@x.test',answer:'anything'});
 let a=await A('draw');assert.equal(a.draw.name,'Zed Z.');advance(1600+lg.SPIN_MS);await A('decide',{choice:'keep'});finishReveal();
 let me=(await pub('zed@x.test')).me;assert.equal(me.status,'kept');
 advance(1000);const r=await enter({name:'Zed Zane',email:'zed@x.test',answer:'x'});assert.equal(r.body.back,true);
 me=(await pub('zed@x.test')).me;assert.equal(me.status,'final');
 const again=await enter({name:'Zed Zane',email:'zed@x.test',answer:'x'});assert.equal(again.body.already,true);
 await A('close');await assert.rejects(enter({name:'New Person',email:'np@x.test',answer:'x'}),/closed/);
});

test('a buyer who kept a prize: one more order puts them back for the $500 only, never twice',async()=>{
 await A('new',{confirm:'NEW'});await A('open');
 await order('una@x.test','Una Vale');
 let a=await A('draw');assert.equal(a.draw.name,'Una V.');advance(1600+lg.SPIN_MS);await A('decide',{choice:'keep'});finishReveal();
 let st=await pub('una@x.test');assert.equal(st.me.status,'kept');assert.equal(st.count,0);
 advance(2000);await order('una@x.test','Una Vale');st=await pub('una@x.test');assert.equal(st.me.status,'final');assert.equal(st.count,1);assert.ok(st.board[0].final);
 await order('una@x.test','Una Vale');st=await pub();assert.equal(st.count,1,'a 3rd order changes nothing');
 const w=(await A()).winners_detail[0];assert.equal(w.can_put_back,false);
 // A $500-only name can't win a regular prize: with only her on the board, the next regular draw has nobody
 await assert.rejects(A('draw'),/Nobody on the board/);
});

test('Open entries can count orders from earlier tonight (e.g. 8:30 PM), not more than 12 hours back',async()=>{
 await A('new',{confirm:'NEW'});const t=Math.floor(clock/1000);await order('early@x.test','Early Bird');advance(60000);
 let a=await A('open',{since:t-5});assert.equal(a.opened_at,t-5);assert.ok((await pub()).board.some(p=>p.name==='Early B.'),'order placed before Open still counts');
 await A('new',{confirm:'NEW'});a=await A('open',{since:t-13*3600});assert.ok(a.opened_at>=Math.floor(clock/1000)-1,'older than 12h is ignored');
});

test('draw order: a $250 first, then a $100, then random; the $500 last',async()=>{
 await A('new',{confirm:'NEW'});await A('open');for(const n of 'A1 B1,A2 B2,A3 B3,A4 B4,A5 B5,A6 B6,A7 B7,A8 B8,A9 B9,A10 B10,A11 B11,A12 B12,A13 B13,A14 B14,A15 B15,A16 B16'.split(','))await A('add',{name:n});
 let a=await A();assert.match(a.prizes.find(p=>p.id===a.next_prize).name,/\$250/);
 a=await A('draw');assert.match(a.draw.prize.name,/\$250/);advance(1600+lg.SPIN_MS);a=await A('decide',{choice:'keep'});finishReveal();
 assert.match(a.prizes.find(p=>p.id===a.next_prize).name,/\$100/);a=await A('draw');assert.match(a.draw.prize.name,/\$100/);advance(1600+lg.SPIN_MS);await A('decide',{choice:'keep'});finishReveal();
 const seen=[];for(let i=0;i<12;i++){a=await A();const nx=a.next_prize;a=await A('draw');assert.equal(a.draw.prize.id,nx,'draws what the screen says is next');assert.ok(!a.draw.prize.grand);seen.push(a.draw.prize.name);advance(1600+lg.SPIN_MS);await A('decide',{choice:'keep'});finishReveal()}
 a=await A('draw');assert.ok(a.draw.prize.grand);
});

test('a name pops onto the board as soon as the order is placed (awaiting payment counts; canceled/expired/test do not)',async()=>{
 await A('new',{confirm:'NEW'});await A('open');
 const put=(id,email,name,status,extra={})=>transaction(s=>s.put('orders',id,{id,brand:'glow',is_test:false,status,paid:null,created:Math.floor(clock/1000),customer:{email,name},items:[],total:1000,...extra}));
 await put('GLP-W1','wait@x.test','Wanda Wait','awaiting_payment');await put('GLP-C1','can@x.test','Cal Cancel','canceled');await put('GLP-E1','exp@x.test','Ed Expire','expired');await put('GLP-T1','test@x.test','Tess Test','paid',{is_test:true});
 const st=await pub();assert.deepEqual(st.board.map(p=>p.name),['Wanda W.']);
});
