'use strict';
// Love is Vial applications (Jonah, 19 Dec 2026).
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-liv-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_SESSION_SECRET:'love-is-vial-tests-session-secret-32xx',STORE_EMAIL_ENABLED:'0'});
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
const {transaction}=require('../../netlify/functions/lib/store-db.cjs');
const push=require('../../netlify/functions/lib/web-push.cjs');const pushed=[];push.sendAll=async m=>{pushed.push(m);return 1};
const liv=require('../../netlify/functions/lib/love-is-vial.cjs');
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const H={'x-forwarded-for':'203.0.113.9'};
test('an application needs a name, an email, a photo and the yes; it is saved with the consent and Jonah is told',async()=>{
 const base={name:'Ruth Kane',email:'Ruth@Example.com',phone:'(404) 555-0101',consent:true,photo:{mime:'image/png',file:png}};
 await assert.rejects(liv.apply({...base,consent:false},H),/tick the box/);
 await assert.rejects(liv.apply({...base,photo:null},H),/add a photo/);
 await assert.rejects(liv.apply({...base,email:'nope'},H),/good email/);
 await assert.rejects(liv.apply({...base,name:''},H),/your name/);
 const r=await liv.apply(base,H);assert.equal(r.ok,true);assert.match(r.id,/^LIV-[0-9A-F]{10}$/);assert.match(r.message,/Thank you, Ruth/);
 const list=await transaction(s=>liv.list(s));assert.equal(list.length,1);const a=list[0];
 assert.equal(a.email,'ruth@example.com');assert.equal(a.status,'new');assert.equal(a.consent.text,liv.CONSENT);assert.ok(a.consent.at>0);
 const ph=await transaction(s=>s.get('liv_photos',a.photo));assert.ok(ph&&ph.data&&ph.mime,'photo saved apart');assert.equal(a.data,undefined,'the list never carries the photo itself');
 assert.ok(pushed.some(m=>/Love is Vial/.test(m.title)),'phone alert');
 const st=await transaction(s=>liv.setStatus(s,a.id,'picked','owner'));assert.equal(st.status,'picked');
 await assert.rejects(transaction(s=>liv.setStatus(s,a.id,'bogus')),/Unknown choice/);
 const route=await liv.route('/love-is-vial/apply',{...base,email:'two@example.com'},H,'POST');assert.equal(route.status,200);assert.equal(route.body.ok,true);
});
