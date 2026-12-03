'use strict';
// Stone-cold copy on the Mac (Jonah, 2 Dec 2026). GET /backup/snapshot answers only with the right X-Backup-Key, never shows
// secrets, and its file loads straight into an empty database with /admin/backup-import.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'backup-pull-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'fixture-owner-password',STORE_SESSION_SECRET:'fixture-backup-pull-session-secret-xxxx',STORE_ORIGIN:'http://127.0.0.1:8787'});
delete process.env.BACKUP_KEY;delete process.env.BACKUPKEY;
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs');
const KEY='k'.repeat(20)+'-fixture-backup-key-123456';
const get=(key)=>handle({path:'/backup/snapshot',method:'GET',headers:{host:'glowglps.com',...(key?{'x-backup-key':key}:{})},body:{}});
before(async()=>{await transaction(async s=>{
 await s.put('settings','main',{demo:false,shipping_cents:1500});
 await s.put('products',1,{id:1,name:'KPV · 10 mg',price:3399,stock:5,active:1,brand:'glow'});
 await s.put('orders','GLP-AAA1',{id:'GLP-AAA1',status:'paid',brand:'glow',created:5,token_hash:'secret-order-token-hash',checkout_session:'cs_test_1',items:[{id:1,quantity:1}],customer:{name:'A',email:'a@example.test'},total:3399});
 await s.put('manual_shipments','SHIP-1',{id:'SHIP-1',status:'open',created:6,to:{name:'B'}});
 await s.put('staff','st1',{id:'st1',name:'Mom',email:'mom@example.test',role:'full',password_hash:'pw-hash'});})});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
test('off until BACKUP_KEY is saved on the server',async()=>{const r=await get(KEY);assert.equal(r.status,503)});
test('wrong or missing key is refused',async()=>{process.env.BACKUP_KEY=KEY;assert.equal((await get('nope')).status,401);assert.equal((await get('')).status,401)});
test('a short BACKUP_KEY never switches it on',async()=>{process.env.BACKUP_KEY='short';assert.equal((await get('short')).status,503);process.env.BACKUP_KEY=KEY});
test('right key: orders, products and shipments, without secrets',async()=>{process.env.BACKUP_KEY=KEY;const r=await get(KEY);assert.equal(r.status,200);const b=r.body;
 assert.equal(b.kind,'glow-store-snapshot');assert.ok(b.at>0);
 assert.deepEqual(b.orders.map(o=>o.id),['GLP-AAA1']);assert.equal(b.orders[0].checkout_session,'cs_test_1','Stripe session id is kept');
 assert.equal(JSON.stringify(b).includes('secret-order-token-hash'),false);assert.equal(JSON.stringify(b).includes('pw-hash'),false);
 assert.equal(b.products[0].stock,5);assert.equal(b.manual_shipments[0].id,'SHIP-1');assert.equal(b.settings.shipping_cents,1500);
 assert.deepEqual(b.staff,[{id:'st1',name:'Mom',email:'mom@example.test',role:'full'}]);});
test('the key saved as BACKUPKEY (no underscore) works too',async()=>{delete process.env.BACKUP_KEY;process.env.BACKUPKEY=KEY;assert.equal((await get(KEY)).status,200);assert.equal((await get('nope')).status,401);delete process.env.BACKUPKEY;process.env.BACKUP_KEY=KEY});
test('a POST is not allowed',async()=>{const r=await handle({path:'/backup/snapshot',method:'POST',headers:{'x-store-request':'1',host:'glowglps.com','x-backup-key':KEY},body:{}});assert.equal(r.status,405)});
