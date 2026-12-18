'use strict';
// One label, one box (Jonah, 7 Dec 2026: Debbie Kocsis got her order twice; "if we do reprint it make sure we give a
// reason"). Packing Check asks why before printing a label a second time, and flags separate orders to the same house.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(__dirname+'/../../store-next/packing.html','utf8');
const grab=name=>{const i=html.indexOf('function '+name+'(');assert.ok(i>0,name+' not found');
 let d=0,j=html.indexOf('{',i);for(let k=j;k<html.length;k++){const c=html[k];if(c==='{')d++;else if(c==='}'){d--;if(!d)return html.slice(i,k+1)}}throw new Error('unbalanced '+name)};
const now=1796660000,DAY=86400;
const ctx=vm.createContext({});
vm.runInContext(['var printLog={},orders=[],all=[];function esc(v){return String(v)}',grab('labelPrinted'),grab('addrKey'),grab('sameAddress'),grab('addrTag')].join('\n'),ctx);
const set=(k,v)=>{ctx.__v=v;vm.runInContext(k+'=__v',ctx)};const run=c=>vm.runInContext(c,ctx);

test('a label counts as printed only after it was printed, and a newer re-bought label is not a reprint',()=>{
 set('orders',[{id:'GLP-D4A7227854',shipment:{label_created_at:now-5*DAY}},{id:'GLP-NEWLABEL01',shipment:{label_created_at:now-60}}]);
 set('printLog',{});assert.equal(run("labelPrinted('GLP-D4A7227854')"),false,'never printed: no question');
 set('printLog',{'GLP-D4A7227854':{label:{at:now-4*DAY,count:1}},'GLP-NEWLABEL01':{label:{at:now-3*DAY,count:1}}});
 assert.equal(run("labelPrinted('GLP-D4A7227854')"),true,'printed once: printing again asks why');
 assert.equal(run("labelPrinted('GLP-NEWLABEL01')"),false,'the old label was voided and a new one bought since: first print of the new one');
});
test('every print path that could make a second copy goes through the reason question',()=>{
 const sp=grab('sendToPrinter');assert.match(sp,/if\(!opts\.reason&&labelPrinted\(cardId\)\)return new Promise/);assert.match(sp,/var slip=!r&&opts\.slip!==false&&sendSlip\(id\)/,'a reprint sends the packing slip too');assert.ok(!html.includes('reprintNote'),'no COPY LABEL note any more');assert.match(sp,/'reprint':'printer'/);
 assert.ok(html.includes("if(labelPrinted(pid)){e.preventDefault()"),'the Print label link asks too');
 assert.ok(html.includes("if(labelPrinted(o.id)){var lu=o.shipment.label_url;askReprint("),'the L key asks too');
 const ask=grab('askReprint');for(const s of ['Only ONE box goes out for this order','Why print it again?','already PACKED','rpother'])assert.ok(ask.includes(s),s);
 assert.ok(html.includes("logPrint([pid],'label','reprint',null,why);if(sendSlip(pid))"),'Print label link: label + slip');
 assert.ok(html.includes("logPrint([o.id],'label','reprint',null,why);if(sendSlip(o.id))"),'L key: label + slip');
});
test('separate orders to the same house are flagged on each card (Debbie + David Kocsis)',()=>{
 const deb={id:'GLP-D4A7227854',is_test:false,status:'paid',created:now,customer:{name:'Debbie Kocsis',address:'8370 Maltby Road',zip:'34609'}};
 const dav={id:'GLP-6E93CDA5CF',is_test:false,status:'paid',created:now+3600,customer:{name:'David Kocsis',address:'8370 maltby rd',zip:'34609-1234'}};
 const other={id:'GLP-OTHER00001',is_test:false,status:'paid',created:now,customer:{name:'Pat',address:'1 Main St',zip:'34609'}};
 const old={...dav,id:'GLP-OLD0000001',created:now-30*DAY};
 set('all',[deb,dav,other,old]);ctx.__o=deb;
 assert.deepEqual(run('sameAddress(__o)').map(x=>x.id),['GLP-6E93CDA5CF'],'Road/rd and zip+4 match; a different house and a month-old order do not');
 assert.match(run('addrTag(__o)'),/SAME ADDRESS AS GLP-6E93CDA5CF \(David\)/);
 ctx.__o=other;assert.equal(run('addrTag(__o)'),'');
 ctx.__o={...deb,replacement:'x'};assert.equal(run('addrTag(__o)'),'','replacement boxes are not flagged');
});
