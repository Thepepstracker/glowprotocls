'use strict';
// Checkout on a phone and customer email greetings (Jonah, 9 Dec 2026: "perfect almost every system by going into minute details").
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const src=fs.readFileSync(path.join(__dirname,'../../store-next/app.js'),'utf8'),css=fs.readFileSync(path.join(__dirname,'../../store-next/styles.css'),'utf8');
const line=n=>src.split('\n').find(l=>l.startsWith(n));

test('checkout: the phone can fill the boxes in, the state is a menu, staff ordering for a customer keeps autofill off',()=>{
 const ctx=vm.createContext({esc:String});vm.runInContext([line('const REG_STATES='),line('const CK_AUTO='),line('function ckStates'),line('function ckStateSelect')].join('\n')+';this.out={auto:CK_AUTO,states:ckStates(),ga:ckStateSelect("ga","address-level1"),odd:ckStateSelect("ZZ","off"),blank:ckStateSelect("","address-level1")}',ctx);
 const {auto,states,ga,odd,blank}=ctx.out;
 assert.deepEqual({...auto},{address2:'address-line2',name:'name',email:'email',phone:'tel',address:'address-line1',city:'address-level2',state:'address-level1',zip:'postal-code'});
 const codes=states.map(s=>s[0]);assert.equal(codes.length,59);assert.equal(new Set(codes).size,59);
 // Every code the server accepts is on the menu, and nothing else.
 const core=fs.readFileSync(path.join(__dirname,'../../netlify/functions/lib/store-core.cjs'),'utf8'),ok=core.match(/\^\((AL\|AK[A-Z|]+)\)\$\/\.test\(customer\.state\)/)[1].split('|');
 assert.deepEqual([...codes].sort(),[...ok].sort());
 assert.match(ga,/<select name="state" required autocomplete="address-level1">/);assert.match(ga,/<option value="GA" selected>Georgia<\/option>/);
 assert.match(blank,/<option value="">Choose your state<\/option>/);assert.doesNotMatch(blank,/ selected/);
 assert.match(odd,/<option value="ZZ" selected>ZZ<\/option>/,'a saved value not on the menu is kept, never dropped silently');
 const ck=line('function checkout()');assert.match(ck,/autocomplete="\$\{state\.orderForCustomer\?'off':'on'\}"/);assert.match(ck,/const auto=state\.orderForCustomer\?'off':CK_AUTO\[k\]/);
 assert.doesNotMatch(ck,/two-letter code/);
 assert.match(css,/@media\(max-width:740px\)\{#checkout input:not\(\[type=checkbox\]\):not\(\[type=radio\]\),#checkout select[^}]*font-size:16px\}/,'16px boxes: an iPhone zooms the page on anything smaller');
});
test('the pay page shows the affiliate note only on an order that came through an affiliate',()=>{
 assert.match(line('function renderOrder()'),/\$\{o\.affiliate\?`<div class="notice">Affiliate commission: /);
});
test('greetings: tidy a name typed in one case, keep a name with its own capitals, say "there" to a username',()=>{
 const {greetName,reminderLines}=require('../../netlify/functions/lib/store-email.cjs');
 assert.equal(greetName('ANNETTE APPLEGATE'),'Annette');assert.equal(greetName('coleen s'),'Coleen');assert.equal(greetName('DeShawn Lee'),'DeShawn');
 assert.equal(greetName('mary-ann o'),'Mary-Ann');assert.equal(greetName('tfredlund88'),'there');assert.equal(greetName(''),'there');assert.equal(greetName(null),'there');
 assert.equal(reminderLines({id:'GLP-1',total:100,customer:{name:'JANE SMITH'}})[0],'Hi Jane,');
 const src=fs.readFileSync(require.resolve('../../netlify/functions/lib/store-email.cjs'),'utf8');
 assert.doesNotMatch(src,/When UPS gives a delivery date/);assert.match(src,/Tracking updates start once '\+\(usps\?'USPS':'UPS'\)\+' scans your package/);
});
