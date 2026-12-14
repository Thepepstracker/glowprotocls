'use strict';
// Label kinds (Jonah, 13 Nov 2026): pick vial, nasal spray (10 per sheet) or big bottle (30 per sheet); each has its own
// sticker count, start sticker and preview, and labels of different kinds never share a sheet.
const test=require('node:test'),assert=require('node:assert/strict');
const lab=require('../../netlify/functions/lib/labels.cjs');
test('every kind has its stickers placed exactly once per sticker, and every label belongs to a kind with an image and thumbnail',()=>{
 const L=lab.lib();assert.deepEqual(Object.keys(L.kinds).sort(),['big','box','nasal','nasalbox','serum','serumbox','square','vial','vial15']);
 assert.equal(L.kinds.nasal.cm.length,10);assert.equal(L.kinds.big.cm.length,30);for(const m of [...L.kinds.nasal.cm,...L.kinds.big.cm])assert.equal(m.length,6);
 const n=L.labels.filter(l=>l.kind==='nasal');assert.equal(n.length,22,'15 sprays + Glutathione 1,500 mg (24 Nov 2026) + Rose Recovery Mist 60 mL (25 Nov 2026, same 4 × 2 in sticker) + GLP-2T 30 mg and GLP-3R 30 mg in 10 mL (4 Dec 2026) and in 15 mL (8 Dec 2026) + Tesamorelin 10 mg (14 Dec 2026)');assert.ok(n.some(l=>l.id==='nasal-tesamorelin-10-mg'));assert.ok(n.some(l=>l.id==='nasal-glp-2t-30-mg-15-ml')&&n.some(l=>l.id==='nasal-glp-3r-30-mg-15-ml'));assert.ok(n.some(l=>l.id==='nasal-glp-2t-30-mg')&&n.some(l=>l.id==='nasal-glp-3r-30-mg'));assert.ok(n.some(l=>l.id==='nasal-rose-recovery-mist-60-ml'));assert.ok(n.some(l=>l.id==='nasal-glutathione-1500-mg'));assert.deepEqual(L.labels.filter(l=>l.kind==='big').map(l=>l.id),['big-bac-water-30-ml','big-nasal-glp-2t-30-mg-15-ml','big-nasal-glp-3r-30-mg-15-ml','big-nasal-rose-recovery-mist-60-ml','big-glow-lab-brand'],'BAC Water 30 mL and the Glow Lab brand label (13 Nov)');
 for(const l of L.labels)assert.ok(Array.isArray(l.img)&&l.thumb&&l.thumb[1]>0,l.id);
});
test('nasal: 10 per sheet, 2 across, start sticker and new row; mixing kinds is refused',()=>{
 let p=lab.plan([{id:'nasal-kpv-10-mg',count:3},{id:'nasal-aicar-50-mg',count:2}],{kind:'nasal',start:4});
 assert.equal(p.length,1);assert.equal(p[0].length,10);assert.deepEqual(p[0].map(x=>x&&x.slice(6,10)),[null,null,null,'kpv-','kpv-','kpv-','aica','aica',null,null]);
 p=lab.plan([{id:'nasal-kpv-10-mg',count:25}],{kind:'nasal'});assert.equal(p.length,3);
 assert.throws(()=>lab.plan([{id:'nasal-kpv-10-mg',count:1}],{kind:'nasal',start:11}),/1 to 10/);
 assert.throws(()=>lab.plan([{id:'bac-water-30-ml',count:1}],{kind:'nasal'}),/different sheets/);
 assert.throws(()=>lab.plan([{id:'nasal-kpv-10-mg',count:1}]),/different sheets/,'a nasal label is not a vial label');
});
test('the PDF for a nasal sheet places each sticker with its own matrix, one image for the label',()=>{
 const pdf=lab.pdf(lab.plan([{id:'nasal-glow-fuel-120-mg',count:10}],{kind:'nasal'}),'t','nasal').toString('latin1');
 assert.equal((pdf.match(/ cm\n\/L0 Do/g)||[]).length,10);assert.equal((pdf.match(/\/Subtype \/Image/g)||[]).length,1);
 const big=lab.pdf(lab.plan([{id:'big-bac-water-30-ml',count:30}],{kind:'big'}),'t','big').toString('latin1');assert.equal((big.match(/ cm\n\/L0 Do/g)||[]).length,30);
});

test('tap to place: an exact layout prints only the stickers chosen, in any spot, on any kind; bad layouts are refused',()=>{
 const per=48,lay=[Array(per).fill(null),Array(per).fill(null)];lay[0][47]='bac-water-30-ml';lay[0][0]='bac-water-30-ml';lay[0][13]='kpv-10-mg';
 const pages=lab.layoutPages(lay,'vial');assert.equal(pages.length,1,'an empty last sheet is dropped');assert.equal(pages[0][47],'bac-water-30-ml');assert.equal(pages[0].filter(Boolean).length,3);
 const pdf=lab.pdf(pages,'t','vial').toString('latin1');assert.equal((pdf.match(/ cm\n\/L\d+ Do/g)||[]).length,3);
 const L=lab.lib(),pos=L.sheet.pos[47];assert.ok(pdf.includes(`${pos[2]} 0 0 ${pos[3]} ${pos[0]} ${pos[1]} cm`),'sticker 48 is drawn at sticker 48');
 const n=Array(10).fill(null);n[9]='nasal-kpv-10-mg';assert.equal(lab.layoutPages([n],'nasal')[0][9],'nasal-kpv-10-mg');
 assert.throws(()=>lab.layoutPages([Array(per).fill(null)],'vial'),/at least one/);
 assert.throws(()=>lab.layoutPages([Array(10).fill(null)],'vial'),/48 stickers/);
 assert.throws(()=>lab.layoutPages([n],'vial'),/48 stickers/);
 const mixed=Array(10).fill(null);mixed[0]='kpv-10-mg';assert.throws(()=>lab.layoutPages([mixed],'nasal'),/different sheets/);
 assert.throws(()=>lab.layoutPages(Array(21).fill(lay[0]),'vial'),/20 sheets/);
});

test('box labels: the Glow Lab brand label prints on the proven vial-sheet positions, 48 per sheet',()=>{
 const L=lab.lib();assert.equal(L.kinds.box.cols*L.kinds.box.rows,48);assert.ok(!L.kinds.box.cm,'uses the proven vial positions');
 const pdf=lab.pdf(lab.plan([{id:'box-glow-lab-brand',count:48}],{kind:'box'}),'t','box').toString('latin1');const pos=L.sheet.pos[0];
 assert.ok(pdf.includes(`${pos[2]} 0 0 ${pos[3]} ${pos[0]} ${pos[1]} cm`));assert.equal((pdf.match(/ cm\n\/L0 Do/g)||[]).length,48);
 assert.throws(()=>lab.plan([{id:'box-glow-lab-brand',count:1}]),/different sheets/,'not mixed onto a vial sheet');
});

test('serum labels: Protocol 01 (15 and 50 mL), Protocol 02 and Glow Eyes Luxe on the OL875 sheet, same spots as BAC Water 30 mL',()=>{
 const L=lab.lib();assert.deepEqual(L.labels.filter(l=>l.kind==='serum').map(l=>l.id),['serum-protocol-01-15-ml','serum-protocol-01-50-ml','serum-protocol-02-15-ml','serum-protocol-02-30-ml','serum-glow-eyes-luxe-kpv','serum-glow-eyes','serum-cu-hair-01-30-ml','serum-cu-hair-02-30-ml'], 'Protocol 02 30 mL added 24 Nov 2026; Glow Eyes, Cu-Hair 01 and 02 30 mL added 25 Nov 2026');
 assert.deepEqual(L.kinds.serum.cm,L.kinds.big.cm);assert.equal(L.kinds.serum.cols,3);assert.equal(L.kinds.serum.rows,10);
 const pages=lab.plan([{id:'serum-protocol-01-15-ml',count:12},{id:'serum-glow-eyes-luxe-kpv',count:12}],{kind:'serum'});assert.equal(pages.length,1);
 const pdf=lab.pdf(pages,'t','serum').toString('latin1');assert.equal((pdf.match(/ cm\n\/L\d+ Do/g)||[]).length,24);
 assert.throws(()=>lab.plan([{id:'serum-protocol-02-15-ml',count:1},{id:'big-bac-water-30-ml',count:1}],{kind:'serum'}));
});

// 1.5 × 0.75 in vial labels on OL1067WG, 60 per sheet (Jonah, 27 Nov 2026: GLP-3R 20 mg).
test('vial15: OL1067WG 60 per sheet, GLP-3R 20 mg, builds a PDF and never mixes with the 1.75 in vial sheet',async()=>{
 const L=lab.lib();assert.equal(L.kinds.vial15.cm.length,60);assert.equal(L.kinds.vial15.cols,5);
 assert.equal(L.labels.filter(l=>l.kind==='vial15').length,L.labels.filter(l=>(l.kind||'vial')==='vial').length,'every vial label has a 1.5 × 0.75 twin (27 Nov 2026)');for(const l of L.labels.filter(l=>l.kind==='vial15')){assert.equal(l.w,900);assert.ok(L.byId.has(l.id.replace(/-ol1067$/,'')))}
 const g=L.labels.find(l=>l.id==='glp-3r-20-mg-ol1067');assert.equal(g.kind,'vial15');assert.equal(g.w,900);assert.equal(g.h,450);
 const p=lab.plan([{id:'glp-3r-20-mg-ol1067',count:60}],{kind:'vial15'});assert.equal(p.length,1);assert.equal(p[0].filter(Boolean).length,60);
 assert.throws(()=>lab.plan([{id:'glp-3r-20-mg-ol1067',count:1}],{kind:'vial'}),/different sheets/);
 const pdf=await lab.pdf(p,'GLP-3R 20 mg','vial15');assert.ok(Buffer.isBuffer(pdf)||pdf instanceof Uint8Array);assert.ok(pdf.length>300000)});

// Square box labels (Jonah, 4 Dec 2026: "add the square labels for the boxes from mom's messages … to the vial area to print").
// Heather's Canva sheet (PLS299, 2 × 2 in, 12 per sheet): our sheet is placed exactly where hers is, on a clean 3 × 4 grid.
test('square box labels: 12 per sheet, 3 across, same grid as Heather’s Canva sheet',()=>{const L=lab.lib(),K=L.kinds.square;
 assert.equal(K.cols,3);assert.equal(K.rows,4);assert.equal(K.cm.length,12);
 const xs=[...new Set(K.cm.map(m=>m[4]))],ys=[...new Set(K.cm.map(m=>m[5]))];assert.equal(xs.length,3,'every column lines up');assert.equal(ys.length,4,'every row lines up');
 for(const m of K.cm){assert.equal(m[0],121.5);assert.equal(m[3],121.5);assert.ok(m[4]>0&&m[4]+121.5<612&&m[5]>0&&m[5]+121.5<792)}
 const sq=L.labels.filter(l=>l.kind==='square');assert.equal(sq.length,1);
 const p=lab.plan([{id:sq[0].id,count:12}],{kind:'square'});assert.equal(p.length,1);assert.equal(p[0].filter(Boolean).length,12);
 const pdf=lab.pdf(p,'square','square');assert.ok(pdf.length>100000)});

// Vertical nasal box label (Jonah, 4 Dec 2026: "reorganize the nasal label to be vertical" … "it will be going on the box").
test('nasal box labels: one vertical twin per nasal label, same 2 × 4 in sheet',()=>{const L=lab.lib(),n=L.labels.filter(l=>l.kind==='nasal'),b=L.labels.filter(l=>l.kind==='nasalbox');
 assert.equal(b.length,n.length+1,'every nasal + the how-to-mix back-of-box label');assert.ok(L.byId.has('nasalbox-how-to-mix'));for(const l of n)assert.ok(L.byId.has('nasalbox-'+l.id.slice(6)),l.id);
 assert.deepEqual(L.kinds.nasalbox.cm,L.kinds.nasal.cm,'same sticker positions as the nasal sheet');assert.equal(L.kinds.nasalbox.aspect,'1/2');
 const pg=Array(10).fill('nasalbox-kpv-10-mg');const pdf=lab.pdf([pg],'t','nasalbox');assert.ok(pdf.length>100000);assert.throws(()=>lab.layoutPages([['nasalbox-kpv-10-mg','nasal-kpv-10-mg',...Array(8).fill(null)]],'nasalbox'),/different sheets/)});

// Vertical serum labels (10 Dec 2026, Jonah: "the vertical labels like for the nasals but for the serums … one for every
// serum we have"): one per hub serum label, on the same 2 × 4 in nasal sheet, printed on its side like the nasal box labels.
test('vertical serum labels: one per serum, same sticker spots as the nasal sheet',()=>{const L=lab.lib(),s=L.labels.filter(l=>l.kind==='serum'),v=L.labels.filter(l=>l.kind==='serumbox');
 assert.equal(v.length,s.length+1,'every serum + the Plump Protocol lip balm');for(const l of s)assert.ok(L.byId.has('serumbox-'+l.id.slice(6)),l.id);assert.ok(L.byId.has('serumbox-plump-protocol-7-ml'));
 assert.deepEqual(L.kinds.serumbox.cm,L.kinds.nasal.cm);for(const l of v){assert.equal(l.w,2400);assert.equal(l.h,1200)}
 const pg=v.map(l=>l.id).concat([null]);const pdf=lab.pdf([pg],'t','serumbox').toString('latin1');assert.equal((pdf.match(/ cm\n\/L\d+ Do/g)||[]).length,9);
 assert.throws(()=>lab.plan([{id:'serumbox-glow-eyes',count:1},{id:'nasalbox-kpv-10-mg',count:1}],{kind:'serumbox'}))});
