'use strict';
// Serum batch labels (Jonah, 18 Dec 2026): "labels printed for each batch … custom tailored to the batch with the batch
// number, and then the expiration date. The batch number includes the batch number combined in with the bottle number
// and ends with C02, C01, P01, P02, GL, GLL, PLP (Plump Protocol), RRM (Rose Recovery Mist) or CPR (Glow CPR)."
// Decisions (same day): printed right onto each bottle's own serum label; format 1218-01-07-P01 = made date (MMDD),
// batch of the day, bottle, product code; expiration = made date + 12 months.
// Each bottle gets the approved label art from the label hub with one stamp added in a blank part of the art:
//   serum labels (2⅝ × 1 in): one line along the empty strip under the words, "BATCH … · EXP …", in Montserrat like the label
//   Rose Recovery Mist (2⅝ × 1 in): one line between the directions and the gold bar
//   Plump Protocol (vertical 2 × 4 in): two lines in the empty band before FOR EXTERNAL USE ONLY, turned like the words
// Glow CPR has no label art in the hub yet, so its labels are refused with a plain message until one is added.
const {transaction}=require('./store-db.cjs');
const bad=(m,status=400)=>{throw Object.assign(new Error(m),{status})};

const CODES={C01:'Cu-Hair 01',C02:'Cu-Hair 02',P01:'Protocol 01',P02:'Protocol 02',GL:'Glow Eyes',GLL:'Glow Eyes Luxe',PLP:'Plump Protocol',RRM:'Rose Recovery Mist',CPR:'Glow CPR'};
// The Serum Station used these before 18 Dec 2026. Old pages still send them; they mean the same products.
const OLD={H01:'C01',H02:'C02',GE:'GL',GEL:'GLL',RM:'RRM'};
const normCode=c=>{c=String(c||'').toUpperCase().replace(/[^A-Z0-9]/g,'');return OLD[c]||c};
// Product SKU on the site → its bottle label in the hub. 1 mL minis have no bottle label of their own (not numbered).
const SKU_LABEL={
 'protocol-01-15-ml-0-5-oz':'serum-protocol-01-15-ml','protocol-01-50-ml-1-7-oz':'serum-protocol-01-50-ml',
 'protocol-02-15-ml':'serum-protocol-02-15-ml','protocol-02-30-ml':'serum-protocol-02-30-ml',
 'cu-hair-01-30-ml':'serum-cu-hair-01-30-ml','cu-hair-02-30-ml':'serum-cu-hair-02-30-ml',
 'glow-eyes-0-34-fl-oz-10-ml':'serum-glow-eyes','glow-eyes-luxe-kpv-0-34-fl-oz-10-ml':'serum-glow-eyes-luxe-kpv',
 'rose-recovery-mist-60-ml':'big-nasal-rose-recovery-mist-60-ml','cosmetic-plump-protocol-7-ml':'serumbox-plump-protocol-7-ml'};
// Which labels each code may print on (for labels-only batches and as a check).
const CODE_LABELS={P01:['serum-protocol-01-15-ml','serum-protocol-01-50-ml'],P02:['serum-protocol-02-15-ml','serum-protocol-02-30-ml'],C01:['serum-cu-hair-01-30-ml'],C02:['serum-cu-hair-02-30-ml'],
 GL:['serum-glow-eyes'],GLL:['serum-glow-eyes-luxe-kpv'],RRM:['big-nasal-rose-recovery-mist-60-ml'],PLP:['serumbox-plump-protocol-7-ml'],CPR:[]};

// The stamp is set in the label's own lettering (embedded by labels.cjs): Montserrat Medium on the serum labels (F1), Poppins
// Medium on Rose Recovery Mist and Plump Protocol (F2). "BATCH", "EXP" and the dot are in the label gold, the numbers in ink.
const FONTS=()=>require('./labels.cjs').fonts();
const GOLD='0.69 0.525 0.19',INK='0.14 0.14 0.14';
// Text width in the label's pixels: font widths (per 1000 em) + letter spacing after every character.
function width(t,size,font='montserrat',track=0){const f=FONTS()[font];return [...t].reduce((n,c)=>n+(f.widths[c]??600),0)*size/1000+track*size*[...t].length}
const pdfStr=t=>'('+t.replace(/[\\()]/g,m=>'\\'+m).replace(/\u00b7/g,'\\267')+')';
const segsOf=(b,e)=>[['BATCH ',GOLD],[b,INK],['  \u00b7  ',GOLD],['EXP ',GOLD],[e,INK]];
// Where the stamp goes, in each label's pixel space measured from the art (top-left origin, as the image is stored).
// ptpx = image width ÷ the sticker width (pt) the sheet matrix draws it at. track = letter spacing in em.
const PLACES={
 serum:{w:1167,h:450,ptpx:1167/188,font:'montserrat',F:'F1',size:4.2,track:0.08,cx:771.5,top:410},       // under the "FL OZ / ML" line (ink ends row 376), same centre (x 771.5)
 big:{w:1167,h:450,ptpx:1167/188,font:'poppins',F:'F2',size:4.0,track:0.03,x:351,top:399},               // words end at row 370, gold bar from 405
 serumbox:{w:2400,h:1200,ptpx:2400/290,font:'poppins',F:'F2',size:7.2,track:0.04,two:true,cols:[1795,1885],mid:600}}; // empty band x 1609–1970
function run(segs,size,track){return segs.map(([t,c])=>`${c} rg ${pdfStr(t)} Tj`).join(' ')}
function stampOps(kindId,batchNo,exp){const P=PLACES[kindId];if(!P)bad('That label has no place for a batch number yet.');const size=P.size*P.ptpx,tc=(P.track*size).toFixed(2);
 const head=`BT\n/${P.F} ${size.toFixed(2)} Tf ${tc} Tc\n`,segs=segsOf(batchNo,exp),wOf=sg=>width(sg.map(x=>x[0]).join(''),size,P.font,P.track)-P.track*size;
 if(P.two){// turned a quarter left, reading bottom to top like the rest of the words on the vertical label
  const lines=[[segs[0],segs[1]],[segs[3],segs[4]]];
  const y0=P.h-P.mid-Math.max(...lines.map(wOf))/2;// both lines start at the same place, the pair centred on the label
  return head+lines.map((sg,i)=>`0 1 -1 0 ${P.cols[i]} ${y0.toFixed(2)} Tm ${run(sg)}\n`).join('')+'ET\n'}
 const x=P.cx!=null?P.cx-wOf(segs)/2:P.x;
 return head+`1 0 0 1 ${x.toFixed(2)} ${(P.h-P.top).toFixed(2)} Tm ${run(segs)}\nET\n`}

// Dates are Eastern calendar days (YYYYMMDD, as the batch log keeps them). Expiration = same day 12 months on
// (Feb 29 → Feb 28 when the next year has no 29th).
function expOf(day){const y=+day.slice(0,4)+1,m=+day.slice(4,6),d=Math.min(+day.slice(6,8),new Date(Date.UTC(y,m,0)).getUTCDate());return `${y}${String(m).padStart(2,'0')}${String(d).padStart(2,'0')}`}
const usDate=day=>`${day.slice(4,6)}/${day.slice(6,8)}/${day.slice(0,4)}`;
const pad=(n,w=2)=>String(n).padStart(w,'0');
// Batch number for the whole batch (no bottle) and for one bottle.
const batchNo=(day,nn)=>`${day.slice(4,8)}-${pad(nn)}`;
const bottleNo=(day,nn,bottle,code,total)=>`${batchNo(day,nn)}-${pad(bottle,total>99?3:2)}-${code}`;

// The bottles a batch prints, in order: each labelled yield line in turn, numbered 01, 02 … across the whole batch.
async function bottlesOf(s,b){
 if(Array.isArray(b.bottles)&&b.bottles.length)return b.bottles.map(x=>({label:x.label,quantity:x.quantity,name:x.name||''}));
 const out=[],skipped=[];for(const y of b.yields||[]){if(!(y.quantity>0))continue;const p=await s.get('products',y.id),lab=p&&SKU_LABEL[p.sku];
  if(lab)out.push({label:lab,quantity:y.quantity,name:y.name});else skipped.push(y.name)}
 return Object.assign(out,{skipped})}

async function build(body){
 const lab=require('./labels.cjs'),L=lab.lib();
 const id=String(body.id||'');if(!/^sb-[0-9a-f]{20}$/.test(id))bad('Batch not found.',404);
 const {b,bottles}=await transaction(async s=>{const b=await s.get('serum_batches',id);if(!b)bad('Batch not found.',404);return{b,bottles:await bottlesOf(s,b)}});
 if(b.voided_at)bad('That batch was undone, so it has no labels.');
 if(!b.batch_no||!b.exp_day)bad('That batch was logged before batch labels started. Only new batches print them.');
 if(b.code==='CPR')bad('Glow CPR has no label artwork in the label hub yet. Add its label first, then print the batch.');
 if(!bottles.length)bad(bottles.skipped&&bottles.skipped.length?'None of these bottles have a label in the hub ('+bottles.skipped.join(', ')+').':'This batch has no bottles to label.');
 const kinds=[...new Set(bottles.map(x=>{const l=L.byId.get(x.label);if(!l)bad('A label for this batch is missing from the hub.');return l.kind||'vial'}))];
 if(kinds.length>1)bad('These bottles use different sheets. Print each size on its own.');const kid=kinds[0],K=lab.lib().kinds[kid],PER=K.cols*K.rows;
 const total=bottles.reduce((n,x)=>n+x.quantity,0),exp=usDate(b.exp_day),start=Math.trunc(Number(body.start)||1);
 if(start<1||start>PER)bad('Start sticker must be 1 to '+PER+'.');if(total+start-1>PER*20)bad('That is more than 20 sheets. Print it in two goes.');
 const slots=[],stamps=[];let i=start-1,n=0;const nn=+b.batch_no.slice(5);
 for(const x of bottles)for(let k=0;k<x.quantity;k++){n++;slots[i]=x.label;stamps[i]=stampOps(kid,bottleNo(b.day,nn,n,b.code,total),exp);i++}
 const nPages=Math.ceil(i/PER),pages=[],st=[];for(let p=0;p<nPages;p++){pages.push(Array.from({length:PER},(_,c)=>slots[p*PER+c]||null));st.push(Array.from({length:PER},(_,c)=>stamps[p*PER+c]||null))}
 // One sheet per file prints reliably on the HP (30 Nov 2026), so the page asks for one sheet at a time.
 const want=body.page==null?0:Math.trunc(Number(body.page));if(want&&(want<1||want>nPages))bad('There are only '+nPages+' sheets.');
 const usePages=want?[pages[want-1]]:pages,useStamps=want?[st[want-1]]:st;
 const first=bottleNo(b.day,nn,1,b.code,total),last=bottleNo(b.day,nn,total,b.code,total);
 return{status:200,headers:{'X-Label-Pages':String(nPages),'X-Label-Bottles':String(total),'X-Label-First':first,'X-Label-Last':last,'X-Label-Exp':exp},
  body:{_binary:lab.pdf(usePages,b.name+' batch '+b.lot,kid,useStamps).toString('base64'),_type:'application/pdf'}}}

module.exports={build,stampOps,expOf,usDate,batchNo,bottleNo,bottlesOf,normCode,CODES,CODE_LABELS,SKU_LABEL,width,PLACES};
