'use strict';
// Face ID / Touch ID for the Glow Admin and Glow Lab apps (Jonah, 6 Dec 2026: "Face ID + speed"). The same WebAuthn passkeys
// the Glow Partners app has had since 28 Nov, verified here with node:crypto, no outside service.
//   kind 'owner'    the owner sign-in (the store password)            → a Management session, 30 days
//   kind 'staff'    a staff member's own login                         → a Management session, 30 days
//   kind 'customer' a customer account                                 → a customer session
// A passkey is made only while signed in (password first), and only works on the site it was made on. A staff or customer
// password change (auth_version) turns their passkeys off. Removing one is one tap in the app.
const crypto=require('node:crypto'),{transaction}=require('./store-db.cjs'),brands=require('./brands.cjs');
const now=()=>Math.floor(Date.now()/1000);
const fail=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
const hash=v=>crypto.createHash('sha256').update(String(v)).digest('hex');
const b64u=v=>Buffer.from(String(v||''),'base64url');
const eq=(a,b)=>{const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&crypto.timingSafeEqual(x,y)};
const KINDS=['owner','staff','customer'],COL='passkeys',CH='passkey_challenges';
const NAMES={owner:'Glow Admin',staff:'Glow Admin',customer:'Glow Lab'};

function origins(){try{return new URL(process.env.STORE_ORIGIN).origin}catch{return ''}}
function rpFor(h){const host=brands.hostOf(h['x-forwarded-host'])||brands.hostOf(h.host);const all=new Set([...brands.BRANDS.glow.hosts,...brands.BRANDS.zader.hosts]);
 if(all.has(host))return{rp:host.replace(/^www\./,''),origin:'https://'+host};
 if(process.env.STORE_LOCAL&&(host==='localhost'||host==='127.0.0.1'||host==='zader.localhost')){const o=origins();return{rp:host,origin:o&&new URL(o).hostname===host?o:'http://'+host+(String(h['x-forwarded-host']||h.host||'').match(/:\d+$/)||[''])[0]}}
 fail('Face ID works in the app on glowglps.com.',403)}

function clientData(b,type,challenge,origin){const raw=b64u(b.client_data);if(!raw.length||raw.length>4096)fail('Face ID did not finish. Try again.',401);let c;try{c=JSON.parse(raw.toString('utf8'))}catch{fail('Face ID did not finish. Try again.',401)}
 if(c.type!==type||!eq(c.challenge||'',challenge)||c.origin!==origin||c.crossOrigin===true)fail('Face ID did not match this app. Try again.',401);return raw}
function authData(b,rp){const d=b64u(b.auth_data);if(d.length<37)fail('Face ID did not finish. Try again.',401);if(!eq(d.subarray(0,32).toString('hex'),crypto.createHash('sha256').update(rp).digest('hex')))fail('Face ID did not match this app. Try again.',401);
 const flags=d[32];if(!(flags&1)||!(flags&4))fail('Face ID or Touch ID needs to confirm it is you.',401);return{d,flags,count:d.readUInt32BE(33)}}

// Signed in: start making a passkey for this person.
async function regStart(s,who,h){if(!KINDS.includes(who.kind))fail('Unknown sign-in.');const {rp}=rpFor(h),challenge=crypto.randomBytes(32).toString('base64url');
 await s.put(CH,'reg:'+who.kind+':'+who.uid,{id:'reg:'+who.kind+':'+who.uid,challenge,rp,expires:now()+300});
 const mine=(await s.list(COL)).filter(p=>p.kind===who.kind&&p.uid===who.uid);
 return{challenge,rp_id:rp,rp_name:NAMES[who.kind],user:{id:Buffer.from(who.kind[0]+':'+who.uid).toString('base64url').slice(0,64),name:who.name||NAMES[who.kind],display:who.display||who.name||NAMES[who.kind]},exclude:mine.map(p=>p.cred)}}
async function regFinish(s,who,b,h){const {rp,origin}=rpFor(h),cid='reg:'+who.kind+':'+who.uid,c=await s.get(CH,cid);if(!c||c.expires<=now()||c.rp!==rp)fail('That took too long. Tap Turn on Face ID again.',401);await s.remove(CH,cid);
 clientData(b,'webauthn.create',c.challenge,origin);const {d,flags}=authData(b,rp);if(!(flags&0x40)||d.length<55)fail('Face ID did not finish. Try again.',401);const len=d.readUInt16BE(53),credId=d.subarray(55,55+len);
 const id=String(b.id||'');if(!/^[A-Za-z0-9_-]{16,400}$/.test(id)||!eq(credId.toString('base64url'),id))fail('Face ID did not finish. Try again.',401);
 const alg=Number(b.alg);if(![-7,-257].includes(alg))fail('This device uses a sign-in type the app does not support yet. Keep using your password.',400);let key;try{key=crypto.createPublicKey({key:b64u(b.public_key),format:'der',type:'spki'})}catch{fail('Face ID did not finish. Try again.',401)}
 if(alg===-7&&!(key.asymmetricKeyType==='ec'&&key.asymmetricKeyDetails&&key.asymmetricKeyDetails.namedCurve==='prime256v1')||alg===-257&&key.asymmetricKeyType!=='rsa')fail('Face ID did not finish. Try again.',401);
 if(await s.get(COL,hash(id)))fail('This device is already set up.',409);
 const mine=(await s.list(COL)).filter(p=>p.kind===who.kind&&p.uid===who.uid).sort((x,y)=>x.created-y.created);for(const old of mine.slice(0,Math.max(0,mine.length-7)))await s.remove(COL,old.id); // 8 devices at most
 const rec={id:hash(id),cred:id,kind:who.kind,uid:who.uid,auth_version:who.auth_version??null,alg,public_key:key.export({format:'der',type:'spki'}).toString('base64url'),count:d.readUInt32BE(33),rp,label:String(b.label||'').replace(/[^\p{L}\p{N} '’.-]/gu,'').trim().slice(0,40)||'This phone',created:now(),used:0};
 await s.put(COL,rec.id,rec);return{ok:true,devices:await list(s,who)}}

async function loginStart(s,h){const {rp}=rpFor(h),challenge=crypto.randomBytes(32).toString('base64url'),id=crypto.randomBytes(16).toString('hex');await s.put(CH,'login:'+id,{id:'login:'+id,challenge,rp,expires:now()+300});return{challenge_id:id,challenge,rp_id:rp}}
// Checks the Face ID answer. kinds: which sign-ins this page accepts. Returns the passkey record (kind + uid).
async function loginFinish(s,b,h,kinds){const {rp,origin}=rpFor(h),cid=String(b.challenge_id||'');const c=/^[a-f0-9]{32}$/.test(cid)&&await s.get(CH,'login:'+cid);if(!c||c.expires<=now()||c.rp!==rp)fail('That took too long. Tap Sign in with Face ID again.',401);await s.remove(CH,'login:'+cid);
 const id=String(b.id||''),pk=/^[A-Za-z0-9_-]{16,400}$/.test(id)&&await s.get(COL,hash(id));
 if(!pk||!kinds.includes(pk.kind))fail('This phone is not set up for Face ID here yet. Sign in with your password, then turn on Face ID.',401);if(pk.rp!==rp)fail('Face ID was set up on a different website. Sign in with your password.',401);
 const raw=clientData(b,'webauthn.get',c.challenge,origin),{d,count}=authData(b,rp),data=Buffer.concat([d,crypto.createHash('sha256').update(raw).digest()]),key=crypto.createPublicKey({key:b64u(pk.public_key),format:'der',type:'spki'});
 let ok=false;try{ok=pk.alg===-7?crypto.verify('sha256',data,{key,dsaEncoding:'der'},b64u(b.signature)):crypto.verify('sha256',data,key,b64u(b.signature))}catch{ok=false}if(!ok)fail('Face ID did not match. Try again or use your password.',401);
 if(count&&pk.count&&count<=pk.count)fail('This sign-in looked copied, so it was blocked. Use your password.',401);pk.count=count;pk.used=now();await s.put(COL,pk.id,pk);return pk}

async function list(s,who){return(await s.list(COL)).filter(p=>p.kind===who.kind&&p.uid===who.uid).sort((a,b)=>b.created-a.created).map(p=>({id:p.id,label:p.label,created:p.created,used:p.used||0}))}
async function remove(s,who,id){const p=await s.get(COL,String(id||''));if(!p||p.kind!==who.kind||p.uid!==who.uid)fail('That phone is already turned off.',404);await s.remove(COL,p.id);return{ok:true,devices:await list(s,who)}}

// ---- Glow Admin ----
function ownerCookie(life){const key=process.env.STORE_SESSION_SECRET||'';if(key.length<32)fail('Admin sessions are not configured.',503);
 const core=(now()+life)+'.'+crypto.randomBytes(16).toString('hex'),sig=crypto.createHmac('sha256',key).update(core).digest('base64url');
 return{core,cookie:`glow_next_admin=${core}.${sig}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${life}${process.env.STORE_LOCAL?'':'; Secure'}`}}
// Who is signed in to Management right now (sid from store-core's session()).
async function adminWho(s,sid){const rec=await s.get('sessions',sid);if(rec?.staff_id){const a=await s.get('staff',rec.staff_id);return{kind:'staff',uid:a.id,name:a.email,display:a.name,auth_version:a.auth_version}}return{kind:'owner',uid:'owner',name:'Glow Admin',display:'Store owner'}}
async function adminLogin(s,b,h){const pk=await loginFinish(s,b,h,['owner','staff']);const life=2592000;
 if(pk.kind==='owner'){const {core,cookie}=ownerCookie(life);await s.put('sessions',core.split('.')[1],{expires:now()+life,via:'face_id'});return cookie}
 const a=await s.get('staff',pk.uid);if(!a?.active||!a.verified||a.auth_version!==pk.auth_version)fail('Your password changed since Face ID was set up. Sign in with your password, then turn Face ID on again.',401);
 return require('./staff-accounts.cjs').newSession(s,a,true)}

// ---- Glow Lab (customers) ----
async function customerLogin(s,b,h){const pk=await loginFinish(s,b,h,['customer']);const a=await s.get('customers',pk.uid);
 if(!a||!a.verified||a.auth_version!==pk.auth_version)fail('Your password changed since Face ID was set up. Sign in with your password, then turn Face ID on again.',401);
 return require('./customer-accounts.cjs').newSession(s,a)}

const rate=(k,n)=>require('./customer-accounts.cjs').rate('passkey',k,n,900);
const res=(body,cookie)=>({status:200,headers:{'Cache-Control':'no-store',...(cookie?{'Set-Cookie':cookie}:{})},body});
// Before any session check: the two sign-in calls.
async function publicRoute(path,body,h,method){if(method!=='POST')return null;const ip=h['x-nf-client-connection-ip']||h['x-forwarded-for']||'local';
 if(path==='/admin/passkey/login-start'||path==='/account/passkey/login-start'){await rate('start:'+ip,40);return res(await transaction(s=>loginStart(s,h)))}
 if(path==='/admin/passkey/login'){await rate('admin:'+ip,20);return res({ok:true},await transaction(s=>adminLogin(s,body,h)))}
 if(path==='/account/passkey/login'){await rate('cust:'+ip,20);return res({ok:true},await transaction(s=>customerLogin(s,body,h)))}
 return null}
// Signed-in management (sid checked by store-core) or customer (session checked here).
async function adminRoute(path,body,h,sid){return transaction(async s=>{const who=await adminWho(s,sid);
 if(path==='/admin/passkey/start')return regStart(s,who,h);if(path==='/admin/passkey/finish')return regFinish(s,who,body,h);
 if(path==='/admin/passkey/list')return{devices:await list(s,who)};if(path==='/admin/passkey/remove')return remove(s,who,body.id);fail('Not found.',404)})}
async function customerRoute(path,body,h){return transaction(async s=>{const a=await require('./customer-accounts.cjs').session(s,h,true);const who={kind:'customer',uid:a.id,name:a.email,display:a.name||a.email,auth_version:a.auth_version};
 if(path==='/account/passkey/start')return regStart(s,who,h);if(path==='/account/passkey/finish')return regFinish(s,who,body,h);
 if(path==='/account/passkey/list')return{devices:await list(s,who)};if(path==='/account/passkey/remove')return remove(s,who,body.id);fail('Not found.',404)})}

module.exports={publicRoute,adminRoute,customerRoute,regStart,regFinish,loginStart,loginFinish,list,remove,rpFor};
