'use strict';
// Review names (Jonah, 4 Dec 2026: "change it to first name last initial"). Saved reviews keep whatever was stored;
// the store always shows "First L." — fixed caps, usernames hidden — for old reviews and new ones.
const {test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'glow-revnames-'));
Object.assign(process.env,{STORE_LOCAL:'1',STORE_SQLITE_PATH:path.join(tmp,'db.sqlite'),STORE_ADMIN_PASSWORD:'revnames-owner-password',STORE_SESSION_SECRET:'review-names-tests-session-secret-32ch!',STORE_ORIGIN:'http://127.0.0.1:8787',STORE_EMAIL_ENABLED:'0'});
const {transaction}=require('../../netlify/functions/lib/store-db.cjs'),{handle}=require('../../netlify/functions/lib/store-core.cjs');
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
test('the store shows every review as first name + last initial',async()=>{
 const rows=[['terri H.','Terri H.'],['MONICA M.','Monica M.'],['fisherv333','Verified buyer'],['jennifer-marshall','Jennifer M.'],['Anita Elaine Hueitt','Anita H.'],['Mary Jo Smith Jr.','Mary S.'],['lupita munos','Lupita M.'],['Elizabeth','Elizabeth'],['jon@example.com','Verified buyer'],["O'NEIL mcdonald","O'Neil M."],['','Verified buyer']];
 await transaction(async s=>{let i=0;for(const [name] of rows){i++;await s.put('reviews','GLP-RN'+String(i).padStart(8,'0'),{id:'GLP-RN'+i,order_id:'GLP-RN'+i,rating:5,text:'Great',name,state:'TX',created:1796000000+i,approved_at:1796000000+i,status:'approved'})}});
 const r=await handle({path:'/reviews',method:'GET',headers:{'x-store-request':'1'},body:{}});const shown=r.body.reviews.map(x=>x.name).sort();
 assert.deepEqual(shown,rows.slice(0,12).map(x=>x[1]).sort());
});
