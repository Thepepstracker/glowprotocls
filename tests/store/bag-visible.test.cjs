'use strict';
// The bag at the top of the shop (Jonah, 22 Dec 2026: "on the website the bag is hidden at the top").
// It read as one more link beside a loud gold language box. It now has an icon, a count badge and a real border,
// and the language widget no longer restyles the shop's own header.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const dir=path.join(__dirname,'../../store-next'),read=f=>fs.readFileSync(path.join(dir,f),'utf8');
const app=read('app.js'),css=read('styles.css'),lang=read('language.js');
const grab=n=>{const i=app.indexOf('function '+n+'(');assert.ok(i>0,n);let d=0;for(let k=app.indexOf('{',i);k<app.length;k++){if(app[k]==='{')d++;else if(app[k]==='}'&&!--d)return app.slice(i,k+1)}};

test('the button shows a bag, the word and how many are in it, and says so out loud for a screen reader',()=>{
 const mk=(isBag=true)=>({classList:{contains:()=>isBag,toggle(){}},setAttribute(k,v){this[k]=v},closest:()=>null,hidden:true,innerHTML:''});const el=mk();
 const ctx=vm.createContext({state:{cart:new Map([[1,2],[7,1]])},storeAppBag(){},document:{querySelectorAll:()=>[el]},Array});
 vm.runInContext(app.match(/const BAG_ICON='[^']*';/)[0]+grab('updateBagButton')+';updateBagButton()',ctx);
 assert.equal(el.hidden,false);assert.match(el.innerHTML,/^<svg /);assert.match(el.innerHTML,/<span class="bag-word">Bag<\/span>/);
 assert.match(el.innerHTML,/<span class="bag-n">3<\/span>/,'2 + 1 items');assert.equal(el['aria-label'],'View bag — 3 items');
 const one=mk();
 const c2=vm.createContext({state:{cart:new Map([[1,1]])},storeAppBag(){},document:{querySelectorAll:()=>[one]},Array});
 vm.runInContext(app.match(/const BAG_ICON='[^']*';/)[0]+grab('updateBagButton')+';updateBagButton()',c2);assert.equal(one['aria-label'],'View bag — 1 item');
 const plain=mk(false);
 const c3=vm.createContext({state:{cart:new Map()},storeAppBag(){},document:{querySelectorAll:()=>[plain]},Array});
 vm.runInContext(app.match(/const BAG_ICON='[^']*';/)[0]+grab('updateBagButton')+';updateBagButton()',c3);
 assert.equal(plain.textContent,'View bag (0)','the toast button keeps its words')});

test('it is visible on its own: a real border, a filled badge, and dark as soon as something is in it',()=>{
 const rule=css.match(/\n\.bag-toggle\{([^}]*)\}/)[1];
 assert.match(rule,/border:1\.5px solid var\(--gold\)/);assert.match(rule,/background:#fff/);assert.match(rule,/display:inline-flex/);
 assert.match(css,/\.bag-toggle \.bag-n\{[^}]*background:var\(--gold\)/);
 assert.match(css,/\.bag-toggle\.has-items\{background:#1b1b1b;color:#fff/);
 const phone=css.match(/header \.bag-toggle\{([^}]*)\}/)[1];
 assert.match(phone,/position:absolute/);assert.match(phone,/z-index:3/,'above the fade at the end of the phone nav');
 assert.match(phone,/box-shadow/,'it lifts off the page on a phone');
 assert.match(css,/header \.bag-toggle \.bag-word\{[^}]*clip-path:inset\(50%\)/,'on a phone the icon and number carry it')});

test('the language widget keeps to itself: it no longer wraps the shop header or out-shouts the bag',()=>{
 assert.ok(!/header nav\{flex-wrap:wrap\}/.test(lang),'it used to rewrap the shop’s own header');
 assert.ok(!/#b99b56!important/.test(lang),'its box was louder than the bag');
 assert.match(lang,/border:1px solid #e0d6bd!important/)});
