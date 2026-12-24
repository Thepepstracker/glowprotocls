'use strict';
// The link in the email that signs a customer in to the app: works from the inbox, and only as far as it should.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'app-link-'));Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(dir,'t.sqlite'),STORE_SESSION_SECRET:'x'.repeat(40)});delete process.env.STORE_DATABASE_URL;
const L='../../netlify/functions/lib/',{transaction}=require(L+'store-db.cjs'),Link=require(L+'app-link.cjs'),accounts=require(L+'customer-accounts.cjs'),growth=require(L+'growth.cjs'),server=require('../../tools/sevalla/server.cjs');
test.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
const H={host:'glowglps.com','x-forwarded-for':'1.1.1.1'},key=u=>new URL(u).searchParams.get('hi');
const make=(email,name)=>transaction(s=>Link.create(s,{email,name,reason:'test'})).then(key),go=(token,where,h={})=>Link.redeem({token,where},{...H,...h});
const cookieOf=r=>r.headers['Set-Cookie'].split(';')[0],who=h=>transaction(s=>accounts.session(s,{...H,...h})),gone=/already used or has expired/;
test('someone who never made an account is signed in by the app, and their email counts as proven',async()=>{
 const t=await make('New@x.com','Nia'),r=await go(t,'app'),a=await who({cookie:cookieOf(r)});
 assert.equal(a.email,'new@x.com');assert.equal(a.verified,true);assert.equal(a.name,'Nia');assert.equal(a.password,null);assert(a.app_seen_at);
 assert.match(r.headers['Set-Cookie'],/HttpOnly; SameSite=Strict/);assert.match(r.headers['Set-Cookie'],/Max-Age=7776000/);
 await assert.rejects(go(t,'app'),gone);
});
test('getting the app in the browser first does not use up the app’s sign-in, and the browser has a limit',async()=>{
 const t=await make('b@x.com');for(let i=0;i<3;i++)await go(t,'web');await assert.rejects(go(t,'web'),gone);assert(cookieOf(await go(t,'app')));
});
test('an iPhone that copied the browser’s sign-in keeps it, and the link is spent',async()=>{
 const t=await make('c@x.com'),web=cookieOf(await go(t,'web')),r=await go(t,'app',{cookie:web});assert.deepEqual(r.body,{ok:true,kept:true});assert.equal(r.headers['Set-Cookie'],undefined);await assert.rejects(go(t,'app'),gone);
});
test('someone else’s forwarded link never replaces the account you are signed in to',async()=>{
 const mine=cookieOf(await go(await make('me@x.com'),'app')),t=await make('friend@x.com'),r=await go(t,'app',{cookie:mine});
 assert.equal(r.body.kept,true);assert.equal((await who({cookie:mine})).email,'me@x.com');assert(cookieOf(await go(t,'app')),'the friend can still use it');
});
test('someone signed in on the website gets a link for their own account only',async()=>{
 const web=cookieOf(await go(await make('web@x.com'),'web')),r=await Link.mine({...H,cookie:web}),t=new URLSearchParams(r.body.path.split('?')[1]).get('hi');
 assert.match(r.body.path,/^\/store-next\/\?hi=/);assert.equal((await who({cookie:cookieOf(await go(t,'app'))})).email,'web@x.com');await assert.rejects(Link.mine(H),/Sign in/);
});
test('expired, made-up and other-store links do nothing',async()=>{
 const t=await make('d@x.com');await transaction(async s=>{const r=await s.get('app_links',accounts.hash(t));r.expires=1;await s.put('app_links',r.id,r)});
 await assert.rejects(go(t,'app'),gone);await assert.rejects(go('A'.repeat(43),'app'),gone);await assert.rejects(go('x','app'),gone);await assert.rejects(Link.redeem({token:t,where:'app'},{host:'zaderhealth.com'}),/Not available/);
});
test('changing a password cancels a link sent before it',async()=>{
 await go(await make('e@x.com'),'app');const t=await make('e@x.com');await transaction(async s=>{const a=await s.get('customers',accounts.hash('e@x.com'));a.auth_version++;await s.put('customers',a.id,a)});await assert.rejects(go(t,'app'),gone);
});
test('every other sign-in still lasts 7 days',async()=>{
 const c=await transaction(async s=>accounts.newSession(s,await s.get('customers',accounts.hash('me@x.com'))));assert.match(c,/Max-Age=604800(;|$)/);
});
test('opening the app while signed in marks who has it; a browser visit does not',async()=>{
 const id=accounts.hash('b@x.com');await transaction(async s=>{const a=await s.get('customers',id);delete a.app_seen_at;await s.put('customers',id,a)});
 const c=await transaction(async s=>accounts.newSession(s,await s.get('customers',id))).then(v=>v.split(';')[0]);
 await transaction(s=>growth.event(s,{e:'visit'},{...H,cookie:c}));assert(!(await transaction(s=>Link.hasApp(s))).has(id));
 await transaction(s=>growth.event(s,{e:'app_open',src:'app'},{...H,cookie:c}));assert((await transaction(s=>Link.hasApp(s))).has(id));
});
test('the iPhone app icon carries the link; Android and a bad link do not',()=>{
 const T='k'.repeat(43),page='<head><meta name="viewport" content="width=device-width,initial-scale=1"></head>',ios='Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) Version/19.1 Mobile Safari/604.1',droid='Mozilla/5.0 (Linux; Android 16) Chrome/143 Mobile Safari/537.36';
 const has=(hi,ua)=>server.storeApp(page,'/store-next/',hi,ua).includes('app.webmanifest?hi='+T);
 assert(has(T,ios));assert(!has(T,droid));assert(!has('"><script>',ios));assert(server.storeApp(page,'/store-next/tiff',T,ios).includes('app.webmanifest?s=tiff&amp;hi='+T));
 assert.equal(JSON.parse(server.storeManifest('',T)).start_url,'/store-next/?app=1&hi='+T);assert.equal(JSON.parse(server.storeManifest('','bad')).start_url,'/store-next/?app=1');assert.equal(JSON.parse(server.storeManifest('',T)).id,'/store-next/');
});
