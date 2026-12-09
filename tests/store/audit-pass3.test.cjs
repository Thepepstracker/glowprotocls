'use strict';
// Deep check, pass 3 (Jonah, 9 Dec 2026: "lets keep looking deep search").
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-pass3-'));Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'owner-test-password',STORE_SESSION_SECRET:'audit-pass3-tests-session-secret-32chars+',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'0'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs'),{seed}=require('../../tools/store/seed-data.cjs');
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
const call=(p,b,cookie)=>handle({path:p,method:b?'POST':'GET',headers:{'x-store-request':'1',...(cookie?{cookie}:{})},body:b||{}});
const day=n=>new Date(Date.now()+n*86400000).toLocaleDateString('en-CA',{timeZone:'America/New_York'});

test('subscriptions: a box that charges soon with a sold-out or waited-on product is listed for the owner',async()=>{
 let ids;await transaction(async s=>{await seed(s);const ps=(await s.list('products')).filter(p=>p.active&&p.price>0&&!p.stock_pool).slice(0,3);ids=ps.map(p=>p.id);
  ps[0].sold_out=1;await s.put('products',ps[0].id,ps[0]);await s.put('waiting_on','w1',{id:'w1',product_id:ps[1].id,name:ps[1].name,status:'waiting',created:1});
  const sub=(id,next,items,status='active')=>s.put('subscriptions',id,{id,status,every:'1m',next_date:next,created:1,customer:{name:'Melissa Lopez',email:'m@example.test'},items});
  await sub('SUB-SOON',day(4),[{id:ps[0].id,quantity:1},{id:ps[2].id,quantity:1}]);await sub('SUB-WAIT',day(12),[{id:ps[1].id,quantity:2}]);
  await sub('SUB-FINE',day(5),[{id:ps[2].id,quantity:1}]);await sub('SUB-FAR',day(60),[{id:ps[0].id,quantity:1}]);await sub('SUB-GONE',day(4),[{id:ps[0].id,quantity:1}],'canceled')});
 const owner=(await call('/admin/login',{password:process.env.STORE_ADMIN_PASSWORD})).headers['Set-Cookie'].split(';')[0];
 const r=await call('/admin/subscriptions',null,owner);assert.equal(r.status,200);const c=r.body.stats.cant_ship;
 assert.deepEqual(c.map(x=>x.id),['SUB-SOON','SUB-WAIT'],'soonest first; fine, far-off and canceled boxes are left out');
 assert.equal(c[0].items.length,1);assert.equal(c[0].items[0].why,'sold out');assert.equal(c[1].items[0].why,'waiting on it');assert.equal(c[1].items[0].quantity,2);
});
test('reports: an affiliate buying through their own link is not counted as commission',()=>{
 const {selfBuy}=require('../../netlify/functions/lib/business-reports.cjs');
 assert.equal(selfBuy({goaffpro_status:'failed',goaffpro_message:'Self-purchase detected. This order is not eligible for affiliate commission.'}),true);
 assert.equal(selfBuy({goaffpro_status:'synced',goaffpro_message:''}),false);assert.equal(selfBuy({goaffpro_status:'failed',goaffpro_message:'The affiliate is no longer approved in GoAffPro.'}),false);
});
