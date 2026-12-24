'use strict';
// No gaps in Subscribe & save (Jonah, 13 Dec 2026). One subscription per person at a time; a customer who cancels before
// the 2nd box is paid waits 90 days to start another. Same person = account, email, delivery address or saved card.
const test=require('node:test'),assert=require('node:assert/strict');
const {startBlock,doorOf,COOLDOWN_DAYS}=require('../../netlify/functions/lib/subscriptions.cjs');
const T=1797000000,D=86400;
const door={address:'12 Peach St',city:'Ball Ground',state:'GA',zip:'30107'};
const me={id:'acct-judy',email:'judy@example.test',door:doorOf(door)};
const sub=(o)=>({id:'SUB-'+Math.random().toString(16).slice(2,8),customer_id:'acct-judy',customer:{email:'judy@example.test',...door},status:'canceled',canceled_by:'customer',canceled_at:T-10*D,first_paid_at:T-20*D,orders:['GLP-A'],...o});
const paid=id=>({id,status:'shipped',paid:T-20*D}),unpaid=id=>({id,status:'expired',paid:0});

test('one at a time: an active, paused or waiting-for-card subscription blocks a second one',()=>{
 for(const status of ['active','paused','needs_card'])assert.equal(startBlock([sub({status,canceled_at:0})],[paid('GLP-A')],me,T).kind,'one',status);
});
test('canceled by the customer after only the first box: blocked for 90 days, then open again',()=>{
 const x=sub();const b=startBlock([x],[paid('GLP-A')],me,T);assert.equal(b.kind,'cooldown');assert.equal(b.until,x.canceled_at+COOLDOWN_DAYS*D);assert.match(b.message,/90 days later, on /);
 assert.equal(startBlock([x],[paid('GLP-A')],me,x.canceled_at+COOLDOWN_DAYS*D+1),null);
});
test('a 2nd box that was made but never paid still counts as canceling early',()=>{
 assert.equal(startBlock([sub({orders:['GLP-A','GLP-B'],deliveries:2})],[paid('GLP-A'),unpaid('GLP-B')],me,T).kind,'cooldown');
});
test('not blocked: 2 paid boxes, a checkout that was never paid, or a wait the team waived',()=>{
 assert.equal(startBlock([sub({orders:['GLP-A','GLP-B']})],[paid('GLP-A'),paid('GLP-B')],me,T),null);
 assert.equal(startBlock([sub({cooldown_waived:true})],[paid('GLP-A')],me,T),null);
 assert.equal(startBlock([sub({canceled_by:'checkout'})],[paid('GLP-A')],me,T),null);
 assert.equal(startBlock([sub({first_paid_at:0})],[unpaid('GLP-A')],me,T),null);
});
test('a second account does not get around it: same door (written differently) or same card',()=>{
 const other={id:'acct-new',email:'new@example.test',door:doorOf({address:'12 peach st.',zip:'30107-1234'})};
 assert.equal(startBlock([sub()],[paid('GLP-A')],other,T).kind,'cooldown');
 const elsewhere={id:'acct-new',email:'new@example.test',door:doorOf({address:'9 Elm Rd',zip:'30115'})};
 assert.equal(startBlock([sub()],[paid('GLP-A')],elsewhere,T),null,'a real other person is not blocked');
 assert.equal(startBlock([sub({card:{fingerprint:'fpJUDY'}})],[paid('GLP-A')],{card:'fpJUDY'},T).kind,'cooldown');
});
test('staff-started subscriptions count their source order as the first box',()=>{
 assert.equal(startBlock([sub({source:'staff',source_order:'GLP-S',orders:[]})],[paid('GLP-S')],me,T).kind,'cooldown');
 assert.equal(startBlock([sub({source:'staff',source_order:'GLP-S',orders:['GLP-R']})],[paid('GLP-S'),paid('GLP-R')],me,T),null);
});
