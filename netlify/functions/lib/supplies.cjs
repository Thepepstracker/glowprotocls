'use strict';
// Supplies receiving (Jonah, 4 Dec 2026: "connect to the amazon account so that we can make a receiving area for that too. for
// supplies and everything. it needs to be separate"). Its own page, store-next/supplies.html, apart from peptide receiving.
//   Coming   — every Amazon order from Heather's Gmail: what, when ordered, shipped, arriving, delivered. Amazon has no API
//              for a shopper's own orders, so the store reads Amazon's "Ordered / Shipped / Out for delivery / Delivered"
//              emails (Gmail, read-only: it can never send, change or delete mail).
//   On hand  — counts of boxes, mailers, tape, labels, bags and so on; a delivered Amazon item can be added in one tap.
//   Reorder  — anything at or below its low mark, with its Amazon link (you still check out yourself).
// Read every 30 minutes by the Autopilot pass once Heather's Gmail is connected, and on "Check Amazon now".
const crypto=require('node:crypto'),{transaction}=require('./store-db.cjs');
const now=()=>Math.floor(Date.now()/1000);
const bad=(m,status=400)=>{throw Object.assign(new Error(m),{status})};
const sha=v=>crypto.createHash('sha256').update(String(v)).digest('hex');
const SCOPE='https://www.googleapis.com/auth/gmail.readonly openid email',CONN='gmail_amazon',STATE='amazon_oauth_state',EVERY=1800;
let fetchImpl=(...a)=>fetch(...a),tokenCache={token:'',until:0,ver:''};
const clientId=()=>String(process.env.GMAIL_CLIENT_ID||process.env.GOOGLE_CLIENT_ID||'').trim();
const clientSecret=()=>String(process.env.GMAIL_CLIENT_SECRET||process.env.GOOGLE_CLIENT_SECRET||'').trim();
const origin=()=>String(process.env.STORE_ORIGIN||'https://glowglps.com').replace(/\/$/,'');
const redirectUri=(h={})=>{try{return require('./google-signin.cjs').redirectUri(h).replace(/\/store-next\/account$/,'/store-next/admin')}catch{return origin()+'/store-next/admin'}};
const lower=v=>String(v||'').trim().toLowerCase();
// The Amazon account's inbox (Jonah, 4 Dec 2026: "its Szederheather@gmail.com").
const amazonEmail=()=>lower(process.env.SUPPLIES_GMAIL||'szederheather@gmail.com');
const clean=(v,n)=>String(v==null?'':v).replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,n);

// ---------- Heather's Gmail (read-only) ----------
async function connectStart(h){if(!clientId()||!clientSecret())bad('Google is not set up on the store yet.',503);const secret=crypto.randomBytes(24).toString('base64url'),redirect=redirectUri(h);
 await transaction(s=>s.put('integrations',STATE,{id:STATE,hash:sha(secret),created:now(),redirect}));
 return{url:'https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({client_id:clientId(),redirect_uri:redirect,response_type:'code',scope:SCOPE,access_type:'offline',prompt:'consent select_account',include_granted_scopes:'false',login_hint:amazonEmail(),state:'am.'+secret})}}
function idEmail(t){try{const p=JSON.parse(Buffer.from(String(t).split('.')[1],'base64url').toString('utf8'));return p.email_verified===false?'':lower(p.email)}catch{return ''}}
async function connectFinish(body){const code=String(body?.code||''),m=String(body?.state||'').match(/^am\.([A-Za-z0-9_-]{32})$/);if(!m||!code||code.length>600)bad('This Gmail link is not valid. Tap Connect again.');
 const st=await transaction(async s=>{const r=await s.get('integrations',STATE);if(!r||r.used||r.created<now()-900||r.hash!==sha(m[1]))bad('This Gmail link expired. Tap Connect again.',403);r.used=now();await s.put('integrations',STATE,r);return r});
 const r=await fetchImpl('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code,client_id:clientId(),client_secret:clientSecret(),redirect_uri:st.redirect||redirectUri(),grant_type:'authorization_code'}).toString()});
 const j=await r.json().catch(()=>({}));if(!r.ok||!j.refresh_token)bad('Google did not give the store access ('+String(j.error_description||j.error||r.status).slice(0,120)+'). Tap Connect again.',502);
 if(!String(j.scope||'').includes('gmail.readonly'))bad('Google did not allow reading mail. Tick the Gmail box on the Google page and try again.',409);
 const email=idEmail(j.id_token);if(email!==amazonEmail())bad('That was '+(email||'a different account')+'. Connect '+amazonEmail()+' (the Amazon account’s Gmail) instead.',409);await transaction(s=>s.put('integrations',CONN,{id:CONN,email,refresh_token:j.refresh_token,connected:now(),ver:crypto.randomBytes(6).toString('hex')}));tokenCache={token:'',until:0,ver:''};
 return{connected:true,email}}
async function token(conn){if(tokenCache.token&&tokenCache.until>now()+60&&tokenCache.ver===conn.ver)return tokenCache.token;
 const r=await fetchImpl('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:clientId(),client_secret:clientSecret(),refresh_token:conn.refresh_token,grant_type:'refresh_token'}).toString()});
 const j=await r.json().catch(()=>({}));if(!r.ok||!j.access_token){if(j.error==='invalid_grant')await transaction(async s=>{const c=await s.get('integrations',CONN);if(c&&c.ver===conn.ver){c.broken=now();await s.put('integrations',CONN,c)}});throw new Error('Gmail sign-in failed: '+String(j.error_description||j.error||r.status).slice(0,120))}
 tokenCache={token:j.access_token,until:now()+Math.min(3500,Number(j.expires_in)||3500),ver:conn.ver};return j.access_token}
async function gmail(conn,path){const r=await fetchImpl('https://gmail.googleapis.com/gmail/v1/users/me'+path,{headers:{authorization:'Bearer '+await token(conn)}});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error('Gmail '+r.status+': '+String(j?.error?.message||'').slice(0,140));return j}

// ---------- reading Amazon's emails ----------
const hdr=(m,n)=>{const x=(m.payload?.headers||[]).find(h=>lower(h.name)===lower(n));return x?String(x.value||''):''};
const b64=d=>Buffer.from(String(d||'').replace(/-/g,'+').replace(/_/g,'/'),'base64').toString('utf8');
function bodyText(p){let plain='',html='';(function walk(x){if(!x)return;if(x.mimeType==='text/plain'&&x.body?.data)plain+=b64(x.body.data)+'\n';else if(x.mimeType==='text/html'&&x.body?.data)html+=b64(x.body.data)+'\n';(x.parts||[]).forEach(walk)})(p);
 if(plain.trim())return plain;return html.replace(/<(style|script)[\s\S]*?<\/\1>/gi,' ').replace(/<br\s*\/?>|<\/(p|div|tr|td|li|h\d|table)>/gi,'\n').replace(/<[^>]+>/g,' ').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&#39;|&rsquo;/g,"'").replace(/&quot;/g,'"').replace(/[ \t]+/g,' ').replace(/\n\s*\n+/g,'\n')}
const RANK={ordered:1,shipped:2,out:3,delivered:4,canceled:5};
// One Amazon email → {order, kind, items, more, arriving}. Exported for tests.
function parse(subject,text,dateMs){const s=String(subject||''),t=String(text||'');
 const kind=/^\s*(fwd?:\s*)?delivered\b/i.test(s)||/your package (was|has been) delivered/i.test(t.slice(0,600))?'delivered':/^\s*(fwd?:\s*)?out for delivery\b|arriving today/i.test(s)?'out':/^\s*(fwd?:\s*)?(shipped|your .*has shipped|arriving)\b/i.test(s)||/\bhas shipped\b/i.test(s)?'shipped':/^\s*(fwd?:\s*)?(ordered|your amazon(\.com)? order|order confirmation)\b/i.test(s)?'ordered':/\b(canceled|cancelled)\b/i.test(s)?'canceled':'';
 const order=(t.match(/\b(\d{3}-\d{7}-\d{7})\b/)||s.match(/\b(\d{3}-\d{7}-\d{7})\b/)||[])[1]||'';
 const head=(s.match(/["“]([^"”]{3,200})["”]/)||[])[1]||'',more=Number((s.match(/and (\d+) more item/i)||[])[1]||0);
 const items=[];const re=/([^\n]{6,160}?)\s*\n?\s*Quantity:\s*(\d{1,4})/gi;let m;while((m=re.exec(t))&&items.length<30){const name=clean(m[1].replace(/^[\s•\-–*]+/,''),140);if(name&&!/^(order|total|price|sold by|qty)\b/i.test(name))items.push({name,qty:Number(m[2])})}
 if(!items.length&&head)items.push({name:clean(head.replace(/\.\.\.$|…$/,''),140),qty:1});
 const arr=(t.match(/\b(?:Arriving|Estimated delivery|Delivery estimate|Guaranteed delivery)[:\s]+((?:today|tomorrow|(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+[A-Za-z]+\.?\s+\d{1,2}(?:\s*-\s*[A-Za-z]*\.?\s*\d{1,2})?|[A-Za-z]+\.?\s+\d{1,2}))/i)||[])[1]||'';
 return{order,kind,items,more,head:clean(head,160),arriving:clean(arr,40),at:Math.floor((dateMs||Date.now())/1000)}}
async function sync({force=false,limit=60}={}){
 const conn=await transaction(s=>s.get('integrations',CONN));if(!conn||conn.broken)return{status:conn?'broken':'not_connected'};
 if(!force&&(conn.last_sync||0)>now()-EVERY+30)return{status:'recent'};
 await transaction(async s=>{const c=await s.get('integrations',CONN);c.last_sync=now();await s.put('integrations',CONN,c)});
 const q='from:amazon.com newer_than:120d {subject:Ordered subject:Shipped subject:Delivered subject:"Out for delivery" subject:Arriving subject:"Your Amazon.com order" subject:"has shipped" subject:canceled subject:cancelled}';
 const list=await gmail(conn,'/messages?maxResults='+limit+'&q='+encodeURIComponent(q));const ids=(list.messages||[]).map(x=>x.id);
 const seen=new Set((await transaction(s=>s.get('integrations','amazon_seen')))?.ids||[]);let read=0;const found=[];
 for(const id of ids){if(seen.has(id))continue;const m=await gmail(conn,'/messages/'+id+'?format=full');read++;seen.add(id);
  const from=lower(hdr(m,'From'));if(!/amazon\.com/.test(from))continue;const p=parse(hdr(m,'Subject'),bodyText(m.payload),Number(m.internalDate)||Date.now());if(!p.kind||!p.order)continue;found.push({...p,msg:id})}
 await transaction(async s=>{for(const p of found.sort((a,b)=>a.at-b.at)){const o=await s.get('supply_orders',p.order)||{id:p.order,source:'amazon',items:[],created:now(),events:[]};
   if(!o.events.some(e=>e.msg===p.msg))o.events.push({kind:p.kind,at:p.at,msg:p.msg});
   if((RANK[p.kind]||0)>=(RANK[o.status]||0))o.status=p.kind;o[p.kind+'_at']=o[p.kind+'_at']||p.at;if(p.arriving)o.arriving=p.arriving;
   if(p.items.length&&(p.items.length>=o.items.length||!o.items.length))o.items=p.items;if(p.more)o.more=p.more;if(!o.head&&p.head)o.head=p.head;
   o.link='https://www.amazon.com/gp/your-account/order-details?orderID='+encodeURIComponent(p.order);o.updated=now();await s.put('supply_orders',o.id,o)}
  await s.put('integrations','amazon_seen',{id:'amazon_seen',ids:[...seen].slice(-3000)})});
 return{status:'ok',read,orders:new Set(found.map(f=>f.order)).size}}

// ---------- on hand + reorder ----------
const slug=v=>String(v||'').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,60);
const int=(v,min,max)=>{const n=Math.floor(Number(v));return Number.isFinite(n)?Math.max(min,Math.min(max,n)):null};
function amazonUrl(v){const s=String(v||'').trim();if(!s)return '';try{const u=new URL(s);if(u.protocol==='https:'&&/(^|\.)amazon\.com$|(^|\.)a\.co$/.test(u.hostname))return u.href.slice(0,500)}catch{}bad('Use an amazon.com link (or leave it blank).')}
async function saveSupply(b,who){const name=clean(b.name,80);if(name.length<2)bad('Give the supply a name.');
 return transaction(async s=>{const id=b.id?String(b.id).slice(0,60):slug(name)||'supply';const old=await s.get('supplies',id);if(!b.id&&old)bad('There is already a supply called '+old.name+'.',409);
  const x={...old,id,name,unit:clean(b.unit||old?.unit||'each',20),on_hand:int(b.on_hand??old?.on_hand??0,0,1e6)??0,low_at:int(b.low_at??old?.low_at??0,0,1e6)??0,reorder_qty:int(b.reorder_qty??old?.reorder_qty??0,0,1e6)??0,amazon_url:b.amazon_url!==undefined?amazonUrl(b.amazon_url):old?.amazon_url||'',updated:now(),updated_by:who,created:old?.created||now()};
  await s.put('supplies',id,x);return x})}
async function adjust(b,who){const delta=int(b.delta,-1e6,1e6);if(!delta)bad('Enter how many to add or take off.');
 return transaction(async s=>{const x=await s.get('supplies',String(b.id||'').slice(0,60));if(!x)bad('That supply is gone. Refresh.',404);x.on_hand=Math.max(0,(x.on_hand||0)+delta);x.updated=now();x.updated_by=who;
  x.log=[...(x.log||[]),{at:now(),delta,by:who,note:clean(b.note||'',120),order:clean(b.order||'',30)}].slice(-60);await s.put('supplies',x.id,x);
  if(b.order){const o=await s.get('supply_orders',String(b.order).slice(0,30));if(o){o.put_away=[...(o.put_away||[]),{supply:x.id,qty:delta,at:now()}];await s.put('supply_orders',o.id,o)}}return x})}
async function view(){return transaction(async s=>{const c=await s.get('integrations',CONN),orders=(await s.list('supply_orders')).sort((a,b)=>(b.ordered_at||b.created||0)-(a.ordered_at||a.created||0)).slice(0,120),supplies=(await s.list('supplies')).sort((a,b)=>a.name.localeCompare(b.name));
 return{conn:c?{email:c.email,connected:c.connected,last_sync:c.last_sync||0,broken:!!c.broken}:null,orders,supplies,reorder:supplies.filter(x=>x.low_at>0&&x.on_hand<=x.low_at)}})}
async function route(path,body,h,method,{session}){if(!path.startsWith('/admin/supplies'))return null;
 const who=await transaction(async s=>{const sid=await session(s,h);const x=await s.get('sessions',sid);return x?.staff_id||'owner'});const ok=b=>({status:200,headers:{},body:b});
 if(path==='/admin/supplies'&&method==='GET')return ok(await view());if(method!=='POST')bad('Method not allowed.',405);
 if(path==='/admin/supplies/connect')return ok(await connectStart(h));
 if(path==='/admin/supplies/connect-finish'){const r=await connectFinish(body);try{await sync({force:true})}catch{}return ok(r)}
 if(path==='/admin/supplies/disconnect'){await transaction(s=>s.remove('integrations',CONN));tokenCache={token:'',until:0,ver:''};return ok({connected:false})}
 if(path==='/admin/supplies/sync')return ok({...await sync({force:true}),...await view()});
 if(path==='/admin/supplies/item')return ok({supply:await saveSupply(body||{},who)});
 if(path==='/admin/supplies/adjust')return ok({supply:await adjust(body||{},who)});
 if(path==='/admin/supplies/remove'){await transaction(s=>s.remove('supplies',String(body?.id||'').slice(0,60)));return ok({removed:true})}
 if(path==='/admin/supplies/order'){const r=await transaction(async s=>{const o=await s.get('supply_orders',String(body?.id||'').slice(0,30));if(!o)bad('Order not found.',404);o.hidden=!!body.hidden;await s.put('supply_orders',o.id,o);return o});return ok({order:r})}
 bad('Endpoint not found.',404)}
module.exports={route,sync,parse,bodyText,_setFetch:f=>{fetchImpl=f;tokenCache={token:'',until:0,ver:''}}};
