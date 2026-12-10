'use strict';
// Sell > Orders made simple (Jonah, 10 Dec 2026: "make the sell a lot more simple with choosing between the unfinished
// checkouts and everything"): six choices, one search box, cards on a phone. And the iPhone checks done for iOS 27.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../../store-next/app.js'),'utf8'),css=fs.readFileSync(path.join(__dirname,'../../store-next/styles.css'),'utf8');
const now=Math.floor(Date.now()/1000);
const o=(id,status,x={})=>({id,created:now-3600,status,is_test:false,total:5000,customer:{name:'Name '+id,email:id.toLowerCase()+'@example.com',phone:''},items:[{id:1,name:'BPC-157 10 mg',quantity:2}],payment_method:'zelle',...x});
function setup(orders,orderStatus){const names=['orderLabel','orderTime','orderAge','orderRows','matchesOrderStatus','isCheckoutDraft','adminOrderUrl','orderStore'];
 const fns=source.split('\n').filter(l=>names.some(n=>l.startsWith('function '+n+'(')));
 const ctx={Date,Intl,encodeURIComponent,state:{admin:{orders},orderStatus,orderMode:'live',orderSearch:''},esc:v=>String(v??''),money:n=>'$'+(n/100).toFixed(2),trackLink:t=>t,BR:()=>({id:'glow',name:'Glow Lab'}),BRANDS:{glow:{id:'glow',name:'Glow Lab'}}};
 vm.createContext(ctx);vm.runInContext(fns.join('\n'),ctx);return ctx}
const draft={proof_required:true,checkout_stage:'draft',has_receipt:false};
test('"Needs you" is one list: payment to check, invoice to send, money owed either way; never an unfinished checkout',()=>{
 const ctx=setup([],'needs_you'),m=(x)=>{ctx.x=x;return vm.runInContext('matchesOrderStatus(x,"needs_you")',ctx)};
 assert.ok(m(o('A','payment_submitted')));assert.ok(m(o('B','order_received')));assert.ok(m(o('C','paid',{balance_due_cents:500})));assert.ok(m(o('D','paid',{refund_due_cents:500})));
 assert.ok(!m(o('E','paid')));assert.ok(!m(o('F','shipped')));assert.ok(!m(o('G','awaiting_payment')));assert.ok(!m(o('H','order_received',draft)),'a saved checkout is not an order yet')});
test('unfinished checkouts: the ones still open come first, each with what is in the bag and a Call / Email button',()=>{
 const ctx=setup([o('OLD','expired',{...draft,created:now-5*86400}),o('OPEN','order_received',{...draft,created:now-7200,customer:{name:'Open Olive',email:'olive@example.com',phone:'(555) 010-2222'}}),o('REAL','paid')],'checkout_drafts');
 const html=vm.runInContext('orderRows()',ctx),cards=html.slice(html.indexOf('so-cards'),html.indexOf('<table'));
 assert.ok(cards.indexOf('Open Olive')<cards.indexOf('Name OLD')&&cards.indexOf('Open Olive')>0,'still-open first');assert.ok(!cards.includes('Name REAL'));
 assert.match(cards,/Still open/);assert.match(cards,/Expired · never paid/);assert.match(cards,/2 × BPC-157 10 mg/);assert.match(cards,/href="tel:5550102222"/);assert.match(cards,/href="mailto:olive@example\.com"/);assert.match(cards,/Zelle/);
 assert.match(html,/class="so-table"/,'the full table is still there for a computer screen');assert.match(html,/Time since order/)});
test('empty lists say so in plain words, and a long list shows the newest 80 on a phone',()=>{
 assert.match(vm.runInContext('orderRows()',setup([],'checkout_drafts')),/No unfinished checkouts\./);assert.match(vm.runInContext('orderRows()',setup([],'needs_you')),/Nothing needs you here/);
 const many=Array.from({length:95},(_,i)=>o('M'+i,'shipped')),html=vm.runInContext('orderRows()',setup(many,'shipped'));assert.equal(html.split('class="so-card"').length-1,80);assert.match(html,/Showing the newest 80 of 95/)});
test('the Orders screen offers six choices and folds the long how-to away',()=>{
 const line=source.split('\n').find(l=>l.startsWith('function adminContent(){'));
 for(const k of ['needs_you','checkout_drafts','awaiting_payment','paid','shipped','all'])assert.ok(line.includes("['"+k+"','"),k);
 assert.match(line,/class="so-tiles"/);assert.match(line,/<details class="so-more"><summary>More filters and how this works<\/summary>/);assert.ok(!/<div class="actions" aria-label="Order queues">/.test(line),'the nine stacked buttons are gone');
 assert.match(source,/state\.orderStatus=\['all','needs_you','checkout_drafts'/,'coming back from an order keeps the list you were on')});
test('phone and iOS 27 checks: cards under 760px, 16px search box, a More sheet that fits short screens, 44px tap areas',()=>{
 assert.match(css,/@media\(max-width:760px\)\{\.so-cards\{display:block\}\.so-panel \.so-table\{display:none!important\}/);
 assert.match(css,/\.so-find input\{width:100%;font-size:16px\}/);
 assert.match(css,/\.app-mode \.app-sheet-card\{max-height:calc\(100vh[^}]*max-height:calc\(100dvh[^}]*overflow-y:auto/);
 assert.match(css,/\.app-mode \.brand-switch button,\.app-mode \.mgmt \.mg-sub button\{min-height:44px\}/)});
