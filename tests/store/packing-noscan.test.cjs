'use strict';
// Never again (Jonah, 2 Dec 2026): Andrea Carey's label was made on 15 Nov, its PDF link never reached the store, nothing
// printed it, and the box sat for 17 days. Packing Check now shows a red box for any label past 6 PM Eastern on the next
// business day that UPS has never scanned, and a Shippo purchase without a saved link still counts as a label.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(__dirname+'/../../store-next/packing.html','utf8');
const grab=name=>{const i=html.indexOf('function '+name+'(');assert.ok(i>0,name+' not found');
 let d=0,j=html.indexOf('{',i);for(let k=j;k<html.length;k++){const c=html[k];if(c==='{')d++;else if(c==='}'){d--;if(!d)return html.slice(i,k+1)}}throw new Error('unbalanced '+name)};
const t=s=>Math.floor(Date.parse(s)/1000);
const load=now=>{const ctx=vm.createContext({Intl,Date,Math,Number,String});vm.runInContext(['var NOSCAN_HOUR=18,all=[],manuals=[];function nowS(){return '+now+'}',...['etParts','noScanDeadline','hasLabel','carrierName','scanned','noScanCandidate','noScanList','needsPacking'].map(grab)].join('\n'),ctx);return ctx};
const run=(ctx,src)=>vm.runInContext(src,ctx);
const order=(labelAt,extra={})=>({id:'GLP-X',is_test:false,status:'shipped',customer:{name:'A'},shipment:{label_url:'https://x',label_created_at:t(labelAt),carrier:'ups',carrier_name:'UPS'},...extra});
const list=(ctx,orders)=>{ctx.all=orders;return run(ctx,'noScanList().map(function(o){return o.id})')};

test('deadline is 6 PM Eastern on the next weekday, across weekends and clock changes',()=>{const c=load(t('2026-12-03T12:00:00Z'));
 const f=x=>new Date(x*1000).toLocaleString('en-US',{timeZone:'America/New_York',weekday:'short',hour:'numeric'});
 assert.equal(f(run(c,'noScanDeadline('+t('2026-12-02T21:00:00Z')+')')),'Thu 6 PM');
 assert.equal(f(run(c,'noScanDeadline('+t('2026-11-27T22:00:00Z')+')')),'Mon 6 PM','a Friday label is due Monday');
 assert.equal(f(run(c,'noScanDeadline('+t('2026-11-28T15:00:00Z')+')')),'Mon 6 PM','a Saturday label is due Monday');
 assert.equal(f(run(c,'noScanDeadline('+t('2026-03-06T20:00:00Z')+')')),'Mon 6 PM','across the spring clock change');});

test('Andrea Carey: label 15 Nov, never saved, never scanned → in the red box',()=>{const c=load(t('2026-12-02T23:00:00Z'));
 const andrea={id:'GLP-676A611002',is_test:false,status:'shipped',customer:{name:'Andrea Carey'},shipment:{carrier:'ups',label_created_at:t('2026-11-15T19:33:00Z'),shippo_transaction_id:'a'.repeat(32),label_url:''},track:{state:'pre_transit'}};
 assert.deepEqual(list(c,[andrea]),['GLP-676A611002']);
 assert.equal(run(c,'hasLabel('+JSON.stringify(andrea)+')'),true,'a Shippo purchase without a link still counts as a label');});

test('not flagged before the deadline, or once UPS scanned or delivered it',()=>{const c=load(t('2026-12-03T22:00:00Z')); // Thu 5 PM ET
 assert.deepEqual(list(c,[order('2026-12-02T21:00:00Z')]),[],'Wed label, Thu 5 PM: not yet');
 const later=load(t('2026-12-03T23:30:00Z')); // Thu 6:30 PM ET
 assert.deepEqual(list(later,[order('2026-12-02T21:00:00Z')]),['GLP-X'],'Thu 6:30 PM: flagged');
 assert.deepEqual(list(later,[order('2026-12-02T21:00:00Z',{track:{first_scan_at:1}})]),[]);
 assert.deepEqual(list(later,[order('2026-12-02T21:00:00Z',{track:{state:'in_transit'}})]),[]);
 assert.deepEqual(list(later,[order('2026-12-02T21:00:00Z',{delivery:{delivered:true}})]),[]);
 assert.deepEqual(list(later,[order('2026-12-02T21:00:00Z',{is_test:true})]),[]);
 assert.deepEqual(list(later,[order('2026-12-02T21:00:00Z',{status:'paid'})]),[],'paid with no label is the Buy list, not this one');});

test('a fresh Shippo purchase without a link stays on the packing list so it gets printed',()=>{const c=load(t('2026-12-03T15:00:00Z'));
 const o={id:'GLP-N',is_test:false,status:'shipped',shipment:{carrier:'ups',label_created_at:t('2026-12-03T14:00:00Z'),shippo_transaction_id:'c'.repeat(32)}};
 assert.equal(run(c,'needsPacking('+JSON.stringify(o)+')'),true);});

test('a box already sent again by hand (resend with its own label) is not flagged again',()=>{const c=load(t('2026-12-03T23:30:00Z'));
 const old={id:'GLP-676A611002',is_test:false,status:'shipped',customer:{name:'Andrea Carey'},shipment:{carrier:'ups',label_created_at:t('2026-11-15T19:33:00Z'),shippo_transaction_id:'a'.repeat(32)}};
 c.manuals=[{id:'SHIP-633184CC78',order_id:'GLP-676A611002',status:'open',created:t('2026-12-03T04:00:00Z'),label_url:'https://x',tracking:'1Z3G52C30200002917'}];
 assert.deepEqual(list(c,[old]),[]);
 c.manuals=[{id:'SHIP-X',order_id:'GLP-676A611002',status:'canceled',created:t('2026-12-03T04:00:00Z'),label_url:'https://x'}];
 assert.deepEqual(list(c,[old]),['GLP-676A611002'],'a canceled resend does not count');});
