// Year in Glow • original generative artwork shared by the player and the PNG exporter.
(function(root){
'use strict';
const TAU=Math.PI*2, sin=Math.sin, cos=Math.cos;
const money=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',minimumFractionDigits:n%100?2:0}).format(n/100);
const num=n=>n.toLocaleString('en-US'), plural=(n,s)=>num(n)+' '+s+(n===1?'':'s');
const month='January February March April May June July August September October November December'.split(' ');
const day='Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ');
const date=d=>d?month[Number(d.slice(5,7))-1]+' '+Number(d.slice(-2)):'—';
const peak=a=>a.indexOf(Math.max(...a)), pct=n=>Math.max(0,Math.min(1,n));
const uniquePeak=a=>a.filter(n=>n===Math.max(...a)).length===1;
const gold=['#221103','#8d4d04','#f4a609','#ffe363','#fff7c9','#ffb11e','#c86108','#5c2505','#ffd25c','#fff7cb'];
const lilac=['#1f155f','#4939af','#9782ff','#d9c1ff','#ffffff','#b693ff','#6648ee','#352292','#a18aff','#eee7ff'];
const mint=['#022f2c','#006960','#08a786','#82e6bf','#e7ffc9','#4aeab2','#03b694','#075d56','#49eec2','#defff0'];
const red=['#450c04','#9f1c0a','#ff4515','#ff8f49','#ffdfb0','#ff7239','#f0390b','#aa1a0a','#ff581b','#ffc49b'];
const themes=[
  {bg:'#100e0c',fg:'#fff7df',pop:'#ffcb46',soft:'#dcd4bc',metal:gold},
  {bg:'#21183b',fg:'#fff7ff',pop:'#c6adff',soft:'#e6dafb',metal:lilac},
  {bg:'#052d2a',fg:'#f2ffe5',pop:'#96fdd0',soft:'#c8ebd9',metal:mint},
  {bg:'#ffe074',fg:'#21100b',pop:'#a62808',soft:'#592d0b',metal:red},
  {bg:'#d4c5ff',fg:'#24143c',pop:'#511abc',soft:'#3a235a',metal:lilac},
  {bg:'#f7f1dd',fg:'#152924',pop:'#03674b',soft:'#30564b',metal:mint}
];
function persona(s){
  if(!s.orders)return ['The','Fresh Start','Every good story needs a first page. Yours is wide open.',2];
  if(s.orders===1)return ['The','Newcomer','One order in. The rest of your Glow story is yours to write.',1];
  if(s.streak>=5)return ['The','Ritualist',s.streak+' months in a row. You found a rhythm all your own.',0];
  if(s.repeatOrders/s.orders>=.6)return ['The','Loyalist','Familiar faces made it into '+s.repeatOrders+' of your orders. You know what you like.',2];
  if(s.unique>=5)return ['The','Explorer',plural(s.unique,'different find')+' in one year. Curiosity looks good on you.',1];
  if(s.activeMonths===s.orders)return ['The','Timekeeper','A different month for every order. You kept your own kind of time.',2];
  return ['The','Curator','You picked your moments. '+plural(s.orders,'order')+' across '+plural(s.activeMonths,'month')+'.',0];
}
function pattern(s){
  const a=[s.hours.slice(5,12),s.hours.slice(12,17),s.hours.slice(17,22),[...s.hours.slice(22),...s.hours.slice(0,5)]].map(h=>h.reduce((a,b)=>a+b,0));
  const i=peak(a),d=peak(s.weekdays),name=['Mornings','Afternoons','Evenings','Late nights'][i];
  const times=['5 am to noon','noon to 5 pm','5 to 10 pm','10 pm to 5 am'][i];
  return {name, line:a[i]+' of '+s.orders+' orders from '+times+' ET.', tied:!uniquePeak(a), d, a, i};
}
// Skip the quiz when orders are tied or names would be ambiguous on a phone.
function choices(s){
  const top=s.top.slice(0,3);
  if(top.length!==3||top[0].orders<2||top[0].orders===top[1].orders||
     new Set(top.map(f=>f.name.trim().toLowerCase())).size!==3||
     top.some(f=>f.name.length>42))return [];
  const shift=(s.unique+s.activeMonths+s.orders+1)%3;
  return top.map((_,i)=>top[(i+shift)%3].name);
}
function vipLine(v){
  return v.founding?'On Glow’s VIP list since it began.':v.since?'On Glow’s VIP list since '+date(v.since)+', '+v.since.slice(0,4):'Your VIP membership is active.';
}
function nextLine(r){
  return r.next?plural(r.next.needed,'point')+' to '+r.next.name:r.tier==='Diamond'?'You’re at our highest level.':'Your current Glow Rewards level';
}
function rankFact(r){
  if(!r)return null;
  const tier=r.tierPercent>0&&r.tierPercent<100;
  if(r.topPercent>0&&r.topPercent<=50){
    return {head:'Top '+r.topPercent+'%',detail:'by lifetime Glow Points',
      extra:tier?r.tierPercent+'% share your '+r.tier+' level.':'Look at you, '+r.tier+' and glowing.'};
  }
  if(tier)return {head:r.tierPercent+'%',detail:'share your '+r.tier+' rewards level',
    extra:r.lifetime?num(r.lifetime)+' lifetime Glow Points and counting.':'Every Glow story starts somewhere.'};
  return null;
}
function favoriteFact(s){
  const f=s.top[0];
  if(!f)return '';
  if(f.orders===s.orders&&s.orders>1)return 'Every single order. Now that’s a favorite.';
  if(f.orders>1)return num(f.orders)+' of '+num(s.orders)+' orders. You two go way back.';
  return plural(f.quantity,'item')+' in your bag.';
}
function rhythmFact(s){
  const p=pattern(s);
  if(p.tied)return 'A tie! You kept us on our toes.';
  if(p.name==='Mornings')return 'Coffee first or Glow first?';
  if(p.name==='Late nights')return 'Hello, night owl. We saved you a seat.';
  if(p.name==='Afternoons')return 'That little afternoon break? We see you.';
  return 'A little Glow after the day winds down.';
}
function slides(s){
  return ['cover',...(s.orders?['first',...(s.orders>1?['count','months']:[]),...(choices(s).length?['guess']:[]),...(s.top.length?['favorite']:[]),
    ...(s.top.length>1?['list']:[]),...(s.duo?['duo']:[]),...(s.orders>1?['rhythm']:[]),
    ...(s.discounts||s.pointsEarned||s.pointsUsed||s.freeShipping?['perks']:[])]:['welcome']),
    ...(s.vip?['vip']:[]),...(s.rewards?['rewards']:[]),...(rankFact(s.rewards)?['rank']:[]),
    ...(s.pick?['pick']:[]),'type','share'];
}
// A miniature gold and enamel bee. Four jointed wings, two pairs of
// antenna segments, articulated legs and a gently pitching abdomen.
function drop(c,x,y,rx,ry,color,a=0){
  c.beginPath();c.ellipse(x,y,rx,ry,a,0,TAU);c.fillStyle=color;c.fill();
}
function ramp(c,x,y,x2,y2,colors){
  const g=c.createLinearGradient(x,y,x2,y2);
  colors.forEach((v,i)=>g.addColorStop(i/(colors.length-1),v));return g;
}
function glow(c,x,y,r,color){
  const g=c.createRadialGradient(x,y,0,x,y,r);
  g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+'00');
  c.fillStyle=g;c.fillRect(x-r,y-r,2*r,2*r);
}
function line(c,pts,color,w=1,fill=false){
  c.beginPath();c.moveTo(pts[0],pts[1]);
  for(let i=2;i<pts.length;i+=2)c.lineTo(pts[i],pts[i+1]);
  if(fill){c.closePath();c.fillStyle=color;c.fill()}
  else{c.strokeStyle=color;c.lineWidth=w;c.stroke()}
}
function mix(a,b,f){ // blend two colors; keeps the first one's transparency
  const n=v=>[1,3,5].map(i=>parseInt(v.slice(i,i+2),16)),x=n(a),y=n(b);
  return '#'+x.map((v,i)=>Math.round(v+(y[i]-v)*f).toString(16).padStart(2,'0')).join('')+a.slice(7);
}
const sheetOf=(c,w,h)=>{const page=c.canvas.ownerDocument,cv=page?page.createElement('canvas'):new c.canvas.constructor(w,h);cv.width=w;cv.height=h;return cv};
// A soft point of light, painted once per color. Drawing a ready picture is far cheaper than a new gradient every time.
const puffs=new Map();
function puff(c,x,y,r,color){
  let cv=puffs.get(color);
  if(!cv){cv=sheetOf(c,128,128);glow(cv.getContext('2d'),64,64,64,color);puffs.set(color,cv)}
  c.drawImage(cv,x-r,y-r,2*r,2*r);
}
// Fine fur for the bee: fixed hairs, three tones.
const fur=[...Array(150)].map((_,i)=>{const a=i*TAU/150*7.03,q=.55+.45*Math.abs(sin(i*12.9)),k=23+17*q;return [cos(a),sin(a),k-6-5*Math.abs(cos(i*7.7)),k+2.5*q,i%3]});
function flyingBee(c,x,y,scale,t,bank=0,flip=1){
  c.save();c.translate(x,y);c.rotate(bank);c.scale(scale*flip,scale);c.lineCap='round';c.lineJoin='round';
  const beat=t*TAU*4.15,ex=sin(t*4.1),black='#20120d',shine='#fff1b4';
  const enamel=(x,y,w,h)=>ramp(c,x-w,y-h,x+w*.6,y+h,[shine,'#ffda72','#a8640f','#fff99e','#e89618','#6e3404','#ffcd52']);
  const shadow=(x,y,w,h)=>ramp(c,x,y-h,x+w*.3,y+h,['#feda93','#6d3c18','#29130f','#100c13','#382213','#aa6829']);
  puff(c,-8,-16,150,'#ffbc3838');
  function wing(far,hind){
    const phase=beat+(hind?.32:0)+(far?.12:0);
    const flex=cos(phase),lift=sin(phase);
    c.save();c.translate(17+(far?7:-4),far?-20:-14);
    // Perspective foreshortening through each downstroke, with a trailing hindwing.
    c.rotate((far?1.48:.82)+(hind?-.43:0)+.31*lift+.08*ex);
    c.transform((hind?.68:1)*(1+.04*flex),0,.12*flex,(hind?.78:1)*(.82+.18*lift),0,0);
    c.globalAlpha*=far?.86:.96;
    c.beginPath();c.moveTo(1,1);c.bezierCurveTo(-32,-48,-118,-60,-137,-22);c.bezierCurveTo(-148,6,-117,31,-69,24);c.quadraticCurveTo(-34,21,1,1);
    c.fillStyle=ramp(c,-110,-43,-84,29,['#fffdf9','#ffd374ef','#f3fdffd9','#b2e6ffe0','#fffde9ef','#e6af42cb']);c.fill();
    c.strokeStyle='#87511b';c.lineWidth=3.5;c.stroke();c.strokeStyle='#fff2b8';c.lineWidth=1.9;c.stroke();
    c.save();c.clip();
    for(let j=0;j<6;j++){
      c.beginPath();c.moveTo(1,0);c.quadraticCurveTo(-61,-31+j*9,-159,-45+j*17);
      c.strokeStyle=j===2?'#9b640da3':'#ae771179';c.lineWidth=j===2?1.8:.85;c.stroke()
    }
    for(let j=0;j<3;j++){
      const u=-56-j*24;
      line(c,[u-13,-44,u,-19,u-6,-5,u+8,10,u,26],'#b8842c99',1);
    }
    c.fillStyle='#ffffff80';c.beginPath();c.moveTo(-131,-21);c.quadraticCurveTo(-110,-55,-41,-25);c.quadraticCurveTo(-103,-40,-131,-21);c.fill();
    c.restore();c.restore();
  }
  function legs(far){
    for(let j=0;j<3;j++){
      const x0=32-19*j,dx=19-j*21+(far?-9:4),q=5*sin(t*4+j+Number(far));
      const a=[x0,11,x0+dx*.5,31+q,x0+dx+q,46-3*j+q,x0+dx+q-7,48-3*j+q];
      line(c,a,black,far?4:5);line(c,a.slice(0,6),'#ffcb5f',1);
      drop(c,x0+dx*.5,31+q,3,3,'#8e571e');
    }
  }
  legs(true);wing(true,true);wing(true,false);
  c.save();c.rotate(-.12+sin(t*3.5)*.065);
  line(c,[-98,0,-124,2,-95,11],black,0,true);
  c.beginPath();c.moveTo(-111,5);c.bezierCurveTo(-95,-45,-22,-49,1,-13);c.bezierCurveTo(19,31,-61,60,-111,5);
  c.fillStyle=ramp(c,-60,-35,-60,37,['#fffccb','#f9bd3b','#ffdb50','#dea020','#a15509','#623010','#f6b328']);c.fill();
  c.lineWidth=2.2;c.strokeStyle='#f9cf61';c.stroke();c.save();c.clip();
  for(const u of [-90,-54,-20]){
    c.beginPath();c.moveTo(u+6,-45);c.bezierCurveTo(u-20,-25,u-19,21,u+3,47);c.lineTo(u+19,42);
    c.bezierCurveTo(u-2,18,u-3,-18,u+27,-44);c.closePath();
    c.fillStyle=shadow(u,0,13,43);c.fill();
  }
  drop(c,-53,-21,33,6,'#fff4be7d',-.1);c.restore();c.restore();
  legs(false);
  drop(c,12,-3,40,39,shadow(5,-3,10,40));
  ['#f0b95c8c','#8a551f99','#ffe0a27a'].forEach((tone,k)=>{
    c.beginPath();for(const [x,y,a,b,n] of fur)if(n===k){c.moveTo(12+a*x,-3+a*y*.97);c.lineTo(10+b*x,-2+b*y*.97)}
    c.strokeStyle=tone;c.lineWidth=1.15;c.stroke();
  });
  for(let j=0;j<2;j++){
    const x=67+j*24,y=-69+5*ex+j*8;
    c.beginPath();c.moveTo(56,-34);c.quadraticCurveTo(56+12*j,-65,x,y);c.strokeStyle=black;c.lineWidth=4;c.stroke();
    c.strokeStyle='#ffc665';c.lineWidth=1.4;c.stroke();drop(c,x,y,4.5,4.5,black);drop(c,x-1,y-1,2,2,'#fffcd4');
  }
  drop(c,60,-14,32,32,enamel(62,-15,18,32));
  drop(c,66,-15,25,27,shadow(58,-13,24,30));
  drop(c,69,-15,15,19,'#130f18',.28);drop(c,72,-23,6,5,'#fffef3');drop(c,65,-13,2.8,2.8,'#e8b872');
  drop(c,89,-6,4,4,'#4b260a');
  wing(false,true);wing(false,false);
  sparkle(c,-39,-22,8+3*sin(t*5),shine);
  c.restore();
}

// Each chapter has a hand-composed landscape. Only the current one is held
// in memory. The moving foreground travels faster than the distant skyline.
const stops={
  royal:    ['#180e28','#fff9ea','#ffda77','#fbe8f9','#4d266e','#c35775','#ffb559','#793b70','#361a43'],
  orchard:  ['#082824','#fffce8','#ffca61','#fff1c6','#326578','#8acfb3','#ffea8f','#558046','#184933'],
  balloons: ['#241939','#fffbeb','#ffda89','#ffe9e1','#475aab','#e697ab','#ffdf9a','#916c99','#403659'],
  garden:   ['#09242e','#fffbe8','#a8ffc9','#ffecdf','#356988','#69bfc2','#ffdfac','#348577','#11443e'],
  dawn:['#180f20','#fff8e4','#ffcf63','#ffecce','#46203b','#fa7853','#ffd570','#872e3d','#341529'],
  sakura:['#211632','#fff2ef','#ffbcaa','#f7dff9','#725384','#e7a3c0','#ffe5b6','#97618a','#3d2f56'],
  coast:['#091d34','#fffbee','#ffd06e','#e0eeff','#283f7a','#ff9468','#ffd37d','#165e75','#0a3050'],
  alps:['#10243a','#fcffff','#b8eeff','#edfbff','#567fb7','#96c8ee','#fbe9dc','#53789c','#10364d'],
  woods:['#081f25','#fffff0','#cef994','#e0fde0','#143552','#487d83','#d1e6a3','#32776f','#0d3b37'],
  island:['#052b30','#f3fff6','#a0ffe2','#e4f6e4','#266379','#6bc7c1','#fff19b','#128983','#034150'],
  city:['#130e2b','#fff6e9','#ffd287','#efe2ff','#46318f','#ca6993','#ffc17d','#593469','#221839'],
  lavender:['#211333','#fff7f8','#e7bcff','#f2ddff','#70488b','#ed8da1','#ffcf9a','#765098','#362052'],
  canyon:['#231736','#fff8ed','#ffce91','#ffe9de','#5c437c','#e97670','#ffd57a','#a43531','#50213e'],
  harvest:['#2d1714','#fff9dd','#ffd46c','#ffefcf','#bf5036','#fa9639','#ffe579','#b04318','#662427'],
  aurora:['#07172b','#f2fbff','#96ffdc','#def1ff','#10265a','#0c696d','#47d4b2','#2f5775','#0e2442']
};
const flightPlan={
  vip:['royal',256,579,.93],rewards:['orchard',270,490,.84],
  rank:['balloons',300,576,.86],pick:['garden',150,418,.70],
  cover:['dawn',212,760,1.38],welcome:['dawn',0,565,1],
  first:['sakura',326,650,.87],count:['coast',290,661,.89],months:['alps',210,483,.70],
  guess:['woods',74,345,.54],favorite:['island',6,581,1.09],list:['city',40,316,.48],
  duo:['lavender',187,562,.87],rhythm:['canyon',38,616,.95],
  perks:['harvest',6,572,.84],type:['aurora',5,592,1.13]
};
function visual(s,k){
  if(!flightPlan[k])return themes[0];
  const [bg,fg,pop,soft]=stops[flightPlan[k][0]];
  return {bg,fg,pop,soft};
}
function seedFor(v){
  let n=v;return ()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296};
}
function extraLandscape(place,z,c,w,h,r,base,fg,accent,soft,dusk,haze,light,mid,low){
  const box=(x,y,a,b,color)=>{c.fillStyle=color;c.fillRect(x,y,a,b)};
  const poly=(color,...pts)=>line(c,pts,color,1,true);
  const stroke=(color,width,...pts)=>line(c,pts,color,width);
  const fill=color=>{c.fillStyle=color;c.fill()};
  const edge=(color,width)=>{c.strokeStyle=color;c.lineWidth=width;c.stroke()};
  const at=(x,y,k,draw)=>{c.save();c.translate(x,y);c.scale(k,k);draw();c.restore()};
  const hill=(y,amp,offset,color)=>{
    const pts=[-4,h];
    for(let x=-4;x<=w+5;x+=2.5)pts.push(x,y+amp*(sin(x*.008+offset)+.25*cos(x*.021+offset))-.8*r());
    pts.push(w+4,h);c.beginPath();c.moveTo(pts[0],pts[1]);for(let i=2;i<pts.length;i+=2)c.lineTo(pts[i],pts[i+1]);c.closePath();
    fill(ramp(c,0,y-amp*1.3,0,y+amp+120,[mix(color,light,.24),color,mix(color,base,.5)]))
  };
  // A broadleaf crown with light from above, used at several depths.
  function crown(x,y,size,colors){
    drop(c,x,y,size,size*.79,colors[0]);
    for(let j=0;j<43;j++){
      const a=r()*TAU,dx=cos(a)*r(),dy=sin(a)*r(),s=size*(.1+r()*.21);
      drop(c,x+dx*size,y+dy*size*.76,s,s*.83,colors[dy<-.53?2:dy<0?1:0],a)
    }
  }
  function leaf(x,y,a,len,col,ratio=.24){
    c.save();c.translate(x,y);c.rotate(a);
    c.beginPath();c.moveTo(0,0);c.quadraticCurveTo(len*.52,-len*ratio*1.5,len,0);
    c.quadraticCurveTo(len*.45,len*ratio*1.4,0,0);fill(col);
    stroke('#fff7bc36',Math.max(.6,len*.016),1,0,len*.84,-len*.018);c.restore()
  }
  function floret(x,y,size,color){
    at(x,y,size,()=>{
      c.rotate(r()*TAU);
      for(let i=0;i<5;i++){c.rotate(TAU/5);drop(c,0,-.61,.42,.65,color);drop(c,.06,-.46,.1,.35,'#ffbb6f73')}
      drop(c,0,0,.33,.33,'#ffb539');drop(c,-.05,-.07,.16,.16,'#fff6b1')
    })
  }
  c.save();c.lineJoin='round';c.lineCap='round';
  if(place==='royal'){
    const metal=['#77311e','#e88721','#fff5a6','#ffc431','#ac5224','#5a2238'];
    function tower(x,y,k){
      at(x,y,k,()=>{
        box(-39,0,78,216,ramp(c,-39,0,39,0,['#9b4029','#ef9843','#aa472b','#63203a']));
        for(let j=0;j<3;j++){
          box(-43,66*j,86,6,'#62203e');box(-44,66*j,88,2,'#ffdc76');
          for(let col=-1;col<=1;col++){
            const xx=24*col,yy=66*j+24;
            const lit=r()>.24;
            c.beginPath();c.moveTo(xx-7,yy+26);c.lineTo(xx-7,yy);c.lineTo(xx,yy-8);
            c.lineTo(xx+7,yy);c.lineTo(xx+7,yy+26);fill(lit?'#ffcd56':'#4c1738');edge('#732739',2);
            if(lit){box(xx-3,yy,5,21,'#fff4ab');glow(c,xx,yy+14,18,'#ffbb468a')}
          }
        }
        c.beginPath();c.moveTo(-43,-3);c.bezierCurveTo(-66,-49,-16,-59,0,-99);
        c.bezierCurveTo(14,-60,66,-48,43,-3);fill(ramp(c,-48,0,48,0,metal));edge('#ffe887',1.6);
        for(const m of [-1,-.5,0,.5,1]){
          c.beginPath();c.moveTo(42*m,-4);c.bezierCurveTo(53*m,-46,13*m,-56,0,-96);edge('#8e351883',1.7)
        }
        for(let j=0;j<3;j++){box(-48+j,-5+j*4,96-2*j,4,j===1?'#8c3a25':'#ffcf52')}
        stroke('#ffdf91',2,0,-95,0,-124);drop(c,0,-109,5,5,'#fff2b2');
        sparkle(c,0,-124,11,'#fff9cc');glow(c,0,-124,22,'#ffe77390')
      })
    }
    if(z===1){
      hill(343,24,2,mid+'99');hill(379,31,1.4,mid);
      for(let i=0;i<5;i++){
        const x=58+i*59,y=331+r()*33;
        box(x-14,y-29,28,105,low);poly(low,x-18,y-29,x,y-65-r()*51,x+18,y-29);
        for(let j=0;j<4;j++)box(x-9+j*5,y-20,2,9,light)
      }
      const x=636;
      for(const d of [-1,1]){
        tower(x+119*d,313,.62);tower(x+70*d,249,.71)
      }
      box(469,356,326,91,low);tower(x,212,1.06);
      for(const d of [-1,1])tower(x+55*d,326,.5);
      box(444,388,388,22,'#5b2747');
      for(let j=0;j<25;j++)box(448+j*16,378,9,13,'#8f4248');
      box(444,388,388,3,accent);
      hill(406,13,1,low);
      box(0,422,w,198,ramp(c,0,419,0,589,['#e58967','#7d3f70',base]));
      for(let j=0;j<620;j++){
        const x=r()*w,y=422+r()*132;
        drop(c,x,y,2+r()*17,.55+r(),Math.abs(x-636)<78*r()||Math.abs(x-318)<64*r()?'#ffdc70db':'#6324517a')
      }
    }else{
      hill(547,32,3.65,base);
      for(let j=0;j<38;j++){
        const x=(j%2?0:920)+(j%2?1:-1)*r()*303,y=510+r()*83,s=25+(310-Math.min(x,920-x))*.72*r();
        drop(c,x,y-s*.4,s*.15,s*.63,j%4?low:base)
      }
      for(let j=0;j<18;j++){
        const x=j*55,y=513+23*cos(x*.009);stroke(base,5,x,y,x,607);
        glow(c,x,y,23,'#ffba6970');drop(c,x,y,4,7,'#ffdf7b')
      }
    }
  }else if(place==='orchard'){
    const canopy=['#104934','#37723e','#88a74a'];
    function citrus(x,y,k){
      at(x,y,k,()=>{
        stroke('#522b16',12,0,64,0,2,-27,-17);stroke('#522b16',7,0,13,23,-13);
        crown(0,-22,63,canopy);
        for(let i=0;i<25;i++){
          const a=r()*TAU,d=Math.sqrt(r()),xx=58*cos(a)*d,yy=-22+44*sin(a)*d;
          leaf(xx,yy,a,17+r()*21,i%2?'#62933d':'#175f2e');
          if(i%2)orange(xx,yy,5+r()*4)
        }
      })
    }
    function orange(x,y,s){
      const g=c.createRadialGradient(x-.42*s,y-.49*s,s*.08,x,y,s);
      ['#fff187','#ffb609','#fb7310','#b73c08'].forEach((f,i)=>g.addColorStop(i/3,f));
      drop(c,x,y,s,s*1.04,g);drop(c,x-.37*s,y-.49*s,s*.24,s*.12,'#fffcc18a',-.62);
      leaf(x,y-s*.95,-.51,s*1.21,'#6b9d37')
    }
    if(z===1){
      hill(343,27,2,mid+'a9');hill(380,20,2,'#759840');hill(396,22,.4,'#b5ad42');
      poly('#ffdd72',480,376,500,376,655,620,205,620);
      for(let j=0;j<3;j++)for(let i=0;i<8;i++){
        const d=i*(40+27*j);
        citrus(462-d-j*36,371+j*45+.15*d,.32+.13*j+.00046*d);
        citrus(527+d+j*39,371+j*45+.15*d,.32+.13*j+.00046*d)
      }
    }else{
      for(const side of [-1,1]){
        const sx=460+side*365;
        stroke('#3b2b18',29,sx,590,sx-side*14,351,sx-side*39,225,sx-side*99,181);
        for(let j=0;j<7;j++)crown(sx-side*r()*112,84+36*j,66+r()*35,canopy);
        for(let j=0;j<170;j++){
          const xx=sx-side*(140*r()+40*r()),yy=87+235*r()+27*sin(xx*.04);
          leaf(xx,yy,r()*TAU,20+35*r(),['#184f28','#3d7927','#5c9929','#87af37'][j%4]);
          if(!(j%7))floret(xx,yy,5+r()*4,'#fffbe5')
        }
        for(let j=0;j<12;j++)orange(sx-side*(22+55*(j%3)+14*r()),130+55*Math.floor(j/3)+28*r(),14+11*r());
        orange(sx-side*168,332,27);citrus(sx-side*44,467,1.47);
      }
      hill(562,21,2,low)
    }
  }else if(place==='balloons'){
    function balloon(x,y,size,colors){
      at(x,y,size,()=>{
        for(const d of [-1,1])stroke('#4d253b',2,d*21,53,d*11,80);
        box(-12,78,24,16,'#5e2632');box(-14,77,28,4,'#eda849');
        const gore=(m,reverse)=>{
          if(reverse)c.bezierCurveTo(m*33,24,m*77,6,m*77,-51),c.bezierCurveTo(m*77,-102,m*50,-128,0,-128);
          else c.bezierCurveTo(m*50,-128,m*77,-102,m*77,-51),c.bezierCurveTo(m*77,6,m*33,24,m*19,61)
        };
        const ribs=[-1,-.89,-.62,-.21,.21,.62,.89,1];
        for(let j=0;j<7;j++){
          c.beginPath();c.moveTo(0,-128);gore(ribs[j],false);c.lineTo(ribs[j+1]*19,61);gore(ribs[j+1],true);
          fill(colors[j%2]);edge('#63295150',1.3)
        }
        c.beginPath();c.moveTo(0,-128);gore(-1,false);c.lineTo(19,61);gore(1,true);
        fill(ramp(c,-75,0,77,0,['#470c412a','#fff4af4d','#ffffff00','#430c435c']));
        for(let j=0;j<2;j++){
          c.beginPath();c.moveTo(-75,-41+j*7);c.quadraticCurveTo(0,-21+j*7,75,-41+j*7);edge('#ffd473',3)
        }
        box(-20,57,40,6,'#762741');glow(c,0,62,24,'#ffad569e')
      })
    }
    if(z===1){
      for(let i=0;i<3;i++)hill(339+42*i,27+i*5,1.2*i,[mid+'80',mid,low][i]);
      for(let i=0;i<14;i++){
        const x=490+i*31,y=387+22*sin(i*.47);
        box(x,y,27,26,'#ea9a73');poly('#762e45',x-2,y,x+12,y-14,x+29,y);box(x+8,y+7,5,9,'#452943')
      }
      balloon(390,165,.24,['#e6605d','#ffd285']);balloon(526,273,.30,['#5b51b0','#fff6ca']);
      balloon(666,217,.65,['#106c75','#fff5c2']);balloon(779,313,.25,['#e14b38','#fff5cf']);
      balloon(233,267,1.08,['#db3d30','#ffdf98'])
    }else{
      hill(473,23,2.2,'#603269');hill(495,18,.9,'#45204b');
      for(let j=0;j<9;j++){
        const x=460+95*j-390,y=504+18*cos(.018*x);
        drop(c,x,y,52,22,low);drop(c,x+20,y-17,25,21,low)
      }
      hill(535,23,.4,base)
    }
  }else if(place==='garden'){
    if(z===1){
      hill(325,20,1.5,mid+'99');
      for(let j=0;j<55;j++)crown(r()*w,366+r()*49,38+40*r(),[low,mid,'#76ad75']);
      function house(x,y,k){
        at(x,y,k,()=>{
          const iron='#194442',glass=ramp(c,-107,-87,109,0,['#44868c','#bcf1dc','#f9efbf','#58ac9e','#408385']);
          c.beginPath();c.arc(0,0,113,Math.PI,TAU);c.lineTo(113,108);c.lineTo(-113,108);c.closePath();fill(glass);edge(iron,5);
          for(let j=-4;j<=4;j++){
            const xx=j*23;
            c.beginPath();c.moveTo(0,-113);c.bezierCurveTo(xx*.63,-110,xx,-52,xx,0);c.lineTo(xx,108);edge(iron,2.5)
          }
          for(const t of [-76,-43,0,38,87]){
            const xx=Math.sqrt(113*113-Math.min(t,0)**2);
            stroke(iron,t===0?6:3,-xx,t,xx,t);
            stroke('#f7ca7c',1,-xx,t+2,xx,t+2)
          }
          box(-17,-131,34,19,iron);box(-13,-128,26,12,light);
          poly(iron,-22,-131,0,-154,22,-131);stroke(iron,3,0,-149,0,-170);drop(c,0,-170,4,4,light);
          for(let i=0;i<30;i++)leaf(r()*202-101,104,-1.53+r()-.5,25+r()*43,'#164d3f91');
          c.beginPath();c.arc(0,48,24,Math.PI,TAU);c.lineTo(24,108);c.lineTo(-24,108);fill(iron);
          c.beginPath();c.arc(0,48,18,Math.PI,TAU);c.lineTo(18,108);c.lineTo(-18,108);fill('#ffd983');stroke(iron,3,0,31,0,108)
        })
      }
      house(487,344,.61);house(767,345,.61);house(629,306,1);
      hill(432,18,1,mid);hill(462,27,2,low);
      poly('#fbb28d',610,416,645,416,752,622,240,622)
    }else{
      for(let j=0;j<2;j++){
        const x=j?825:96;
        for(let i=0;i<52;i++)leaf(x+r()*95-50,505+r()*37,-1.54+r()*1.82-.9,77+r()*241,['#0d4841','#12584b','#23735a','#85b354'][i%4],.16);
      }
      hill(530,37,2,base);
      for(let i=0;i<195;i++){
        const x=r()*w,y=435+105*r()+54*sin(x*.008-2);
        leaf(x,y,r()*TAU,21+46*r(),[low,mid,'#318f5c','#57953c'][i%4]);
        if(i%2)floret(x,y,5+r()*13,['#ff737c','#ffd688','#fffbe3','#ffac93','#ec4279'][i%5])
      }
    }
  }
  c.restore()
}
// Landscapes are painted at twice their page size, so they stay crisp on a phone's sharp screen.
const DETAIL=2;
function scenicLayer(target,place,z){
  const w=920,h=620,canvas=sheetOf(target,w*DETAIL,h*DETAIL);
  const c=canvas.getContext('2d');c.scale(DETAIL,DETAIL);const r=seedFor(534+Object.keys(stops).indexOf(place)*953+z*97);
  const [base,fg,accent,soft,dusk,haze,light,mid,low]=stops[place];
  const poly=(pts,color)=>line(c,pts,color,1,true);
  function rect(x,y,a,b,color){c.fillStyle=color;c.fillRect(x,y,a,b)}
  function ridge(y,a,color,phase=0,sharp=1){
    // Hills catch the light along the top and sink into shade below.
    const points=[-5,h];let rough=0;
    for(let x=0;x<=w+4;x+=2.5){
      rough=rough*.72+(r()-.5)*sharp*.8;
      points.push(x,y+a*(.56*sin(x*.009+phase)+.38*cos(x*.018+phase)+.15*sin(.045*x+phase))+rough);
    }
    poly([...points,w+5,h],ramp(c,0,y-a,0,y+a+130,[mix(color,light,.22),color,mix(color,base,.5)]));
  }
  // A tall pointed garden cypress.
  function cypress(x,y,tall,color){
    c.beginPath();c.moveTo(x,y-tall);c.bezierCurveTo(x+tall*.09,y-tall*.72,x+tall*.17,y-tall*.3,x+tall*.07,y);
    c.lineTo(x-tall*.07,y);c.bezierCurveTo(x-tall*.17,y-tall*.3,x-tall*.09,y-tall*.72,x,y-tall);
    c.fillStyle=ramp(c,x-tall*.14,0,x+tall*.14,0,[mix(color,base,.35),color,mix(color,light,.25)]);c.fill();
  }
  function conifer(x,y,height,color){
    c.save();c.translate(x,y);c.scale(height/100,height/100);
    rect(-2,-97,4,97,color);
    for(let j=0;j<9;j++){
      const b=j*9-100,f=5+j*2.55;
      poly([0,b,-f,b+29,-f*.48,b+26,-f*.65,b+30,0,b+26,f,b+31,f*.74,b+24,f*.94,b+25],color);
    }
    c.restore();
  }
  function treeLine(y,a,height,color,offset){
    for(let x=-10;x<w+24;){
      const sz=(.6+r())*height;
      conifer(x,y+sin(.012*x+offset)*a,sz,color);x+=sz*(.13+r()*.18)
    }
  }
  function peaks(y,mass,snow){
    for(let i=0;i<8;i++){
      const x=i*143-42,top=y-r()*100,span=98+r()*90;
      poly([x-span,455,x-75,top+79,x-47,top+62,x,top,x+23,top+33,x+36,top+37,x+95,top+113,x+span,455],mass);
      poly([x,top,x+23,top+33,x+36,top+37,x+95,top+113,x+span,455,x+48,408,x+8,top+80,x+20,top+59],base+'73');
      poly([x-74,top+80,x-47,top+62,x,top,x+23,top+33,x+36,top+37,x+64,top+74,x+25,top+53,x+19,top+64,x-1,top+24,x-19,top+79,x-22,top+47,x-54,top+88,x-56,top+73],snow);
      for(let j=0;j<12;j++){
        const a=x-45+r()*74,b=top+80+r()*60;
        poly([a,b,a-43,b+81,a-6,b+22],snow+'48')
      }
    }
  }
  function water(y,color,sunX){
    rect(0,y,w,620-y,ramp(c,0,y,0,h,[color,mid,low,base]));
    for(let i=0;i<610;i++){
      const yy=r()*(610-y),size=r()*(6+yy*.24),x=r()*w;
      const reflection=Math.abs(x-sunX)<18+yy*.36+r()*35;
      drop(c,x,y+yy,size,.3+r()*1.9,reflection?light+'cb':(i%2?'#ffffff2a':base+'3b'))
    }
  }
  function flower(x,y,size,col,kind){
    c.save();c.translate(x,y);c.scale(size,size);c.rotate(r()*.8);c.scale(1,.52+.48*r());
    const n=kind==='sunflower'?19:kind==='sakura'?5:11;
    for(let i=0;i<n;i++){
      c.rotate(TAU/n);drop(c,0,-.67,.2+(n===5?.33:0),.62,col);
      drop(c,0,-.48,.044,.4,'#ffb04c63')
    }
    drop(c,0,0,n===19?.53:.31,n===19?.53:.31,n===19?'#682600':'#e88008');
    drop(c,-.06,-.08,n===19?.36:.19,n===19?.36:.19,n===19?'#37121a':'#ffe081');
    c.restore();
  }
  function meadow(sun=false){
    ridge(453,35,low,1);
    for(let i=0;i<1050;i++){
      const x=r()*w,y=425+174*r(),sz=1+(y-415)*.045;
      drop(c,x,y,sz*.62,sz*.4,[mid,light,accent,base,'#fff0c3','#e56913'][i%6]+(i%3?'73':'a6'));
    }
    for(let i=0;i<118;i++){
      const x=r()*w,y=557+r()*121,H=r()*119+50+Math.abs(x-430)*.07,sz=(H/10)*(sun?1.45:.77),dx=(r()-.5)*44;
      c.strokeStyle=i%3?low:'#818035';c.lineWidth=1.3+sz*.09;
      c.beginPath();c.moveTo(x,y);c.quadraticCurveTo(x+dx*.7,y-H*.65,x+dx,y-H);c.stroke();
      drop(c,x+dx*.55-7,y-H*.6,sz*1.2,sz*.3,i%2?'#525622':'#495121',.64);
      const col=sun?['#ffb414','#ffcc21','#fc7905']:['#ffcc3f','#ff9368','#fff7c7','#fbbe39','#fef3e5'];
      flower(x+dx,y-H,sz,col[i%col.length],sun?'sunflower':'daisy')
    }
  }
  const twilight=place==='city'||place==='aurora';
  const sunX=({dawn:599,harvest:282,coast:314,lavender:660,sakura:603,canyon:256,aurora:647,woods:405,city:659,alps:326,island:578,royal:318,orchard:528,balloons:388,garden:300})[place];
  if(!z){
    rect(0,0,w,h,ramp(c,0,0,0,497,[base,dusk,haze,light,mid]));
    if(place==='aurora'){
      rect(0,0,w,h,ramp(c,0,0,0,490,['#07172b','#0c2050','#26407a','#098486','#629dba']));
      c.save();c.globalCompositeOperation='lighter';
      for(let j=0;j<3;j++){
        let ray=0;
        for(let x=0;x<w;x+=1.5){
          ray=ray*.86+(r()-.5)*.55;
          const b=182+j*32+51*sin(x*.009+j*.79)+19*sin(x*.021+j)+8*sin(x*.044);
          const length=165+70*cos(x*.017+j)+58*ray,strong=.62+.38*sin(x*.013+j*2.1);
          const tone=['#7f5cf0','#1fe6b4','#7df5a0'][j],hx=v=>Math.round(v*strong).toString(16).padStart(2,'0');
          rect(x,b-length,2.2,length,ramp(c,0,b-length,0,b,[tone+'00',tone+hx(16),tone+hx(38),tone+hx(92),tone+'00']));
        }
      }
      c.restore();
    }
    if(place!=='woods'){
      glow(c,sunX,265,244,twilight?'#c8dbff79':light+'df');
      const disc=c.createRadialGradient(sunX-8,255,4,sunX,265,twilight?33:58);
      disc.addColorStop(0,'#ffffff');disc.addColorStop(.7,twilight?'#fffaf1':'#fff6cf');disc.addColorStop(1,twilight?'#e9ecff':mix('#fff1b8',light,.45));
      drop(c,sunX,265,twilight?33:58,twilight?33:58,disc);
      if(twilight)for(const [x,y,q] of [[-9,-6,7],[10,4,5],[-2,13,6],[13,-12,3.4]])drop(c,sunX+x,265+y,q,q*.9,'#c9cfe63d');
      if(twilight)glow(c,sunX,265,77,'#ffefd25f');
    }
    if(!twilight&&place!=='woods'){
      for(let i=0;i<24;i++){
        const x=r()*1010,y=112+r()*195;
        // Soft streaks of cloud, brightest near the sun.
        const near=Math.max(0,1-Math.abs(x-sunX)/420),tone=i%4===0?mix(mid,dusk,.4):mix('#fff1dc',light,.3);
        c.save();c.translate(x,y);c.rotate(-.039);
        for(let j=0;j<7;j++){c.save();c.translate((r()-.5)*170,(r()-.5)*13);c.scale(1,.055+.07*r());glow(c,0,0,38+r()*96,tone+(i%4===0?'5e':near>.4?'7d':'52'));c.restore()}
        c.restore()
      }
    }
    if(twilight)for(let i=0;i<179;i++)drop(c,r()*w,r()*283,.3+r()*1.2,.9,'#ffffff99');
    // Fine colored grain softens large gradients on phone displays.
    for(let j=0;j<15000;j++)rect(w*r(),h*r(),.6,.6,j%2?'#ffffff1c':'#15051417');
    return canvas;
  }
  if(['royal','orchard','balloons','garden'].includes(place)){
    extraLandscape(place,z,c,w,h,r,base,fg,accent,soft,dusk,haze,light,mid,low);
    if(z===1){c.globalCompositeOperation='source-atop';glow(c,sunX,265,330,light+'46')}
    return canvas;
  }
  if(z===1){
    if(place==='alps'||place==='aurora'){
      peaks(300,mid,place==='alps'?'#fff8ee':'#bfc3f9'); 
      ridge(384,22,low,2.6,5);treeLine(411,16,55,low,.84);
      water(414,place==='alps'?'#7dd8ed':'#336894',sunX);
    }else if(place==='coast'||place==='island'){
      ridge(360,29,mid+'95',1.1,8);water(365,place==='island'?'#80eff1':'#f8b587',sunX);
      if(place==='coast'){
        poly([518,416,545,377,576,373,617,338,713,339,740,364,766,358,855,407,917,443,917,461],low);
        const x=643,y=343;
        poly([x-23,y,x-12,y-134,x+12,y-134,x+23,y],'#ffedc0');
        poly([x-16,y-92,x+16,y-92,x+19,y-64,x-19,y-64],'#c8351e');
        poly([x+2,y,x+3,y-135,x+12,y-135,x+23,y],'#63294791');
        rect(x-16,y-162,32,31,low);rect(x-11,y-156,22,19,'#ffe394');rect(x-22,y-135,44,8,low);
        poly([x-22,y-162,x,y-180,x+22,y-162],low);rect(x-2,y-192,4,18,low);
        poly([x-12,y-150,x-305,y-130,x-305,y-57], '#ffed9136');glow(c,x-5,y-145,45,'#fff590c9');
        rect(x-5,y-35,10,35,low);rect(x-7,y-113,9,12,low);
        rect(x+25,y-31,46,32,'#ffe5b5');poly([x+19,y-32,x+48,y-51,x+81,y-32],'#b03127');
      }else{
        {
          const x=663,y=389;
          poly([x-43,y+25,x+45,y+25,x+29,y+34,x-29,y+34],base);
          line(c,[x,y-64,x,y+25],low,2);poly([x-3,y-62,x-36,y+20,x-3,y+20],'#fffbdb');poly([x+4,y-40,x+30,y+20,x+4,y+20],'#ff8759')
        }
      }
    }else if(place==='sakura'){
      peaks(327,'#92628c','#ffe7d8');water(405,'#edb5bb',sunX);
      c.save();c.translate(433,437);
      for(const [dy,sw] of [[-18,6],[0,5],[13,23]]){
        c.beginPath();c.moveTo(-317,dy);c.quadraticCurveTo(0,-190+dy,317,dy);c.lineWidth=sw;c.strokeStyle=dy>0?'#5b2538':'#a32f24';c.stroke()
      }
      for(let i=-10;i<=10;i++){const x=30*i,y=-95+95*(x/317)**2;rect(x,y-24,6,39,'#8e302f');drop(c,x+3,y-25,5,4,'#ffdf94')}
      for(const x of [-174,158])rect(x,-64,17,95,'#65253b');
      c.restore();
    }else if(place==='city'){
      for(let j=0;j<2;j++){
        for(let x=-5;x<w;){
          const wid=18+38*r(),h0=116+r()*143+(j?0:65),y=572-h0;
          const col=j?low:mid;rect(x,y,wid,h0,col);
          if(r()>.52)rect(x+wid*.26,y-18,wid*.5,23,col);
          for(let a=x+6;a<x+wid-4;a+=9)for(let b=y+10;b<531;b+=12)if(r()>.6)rect(a,b,3.3,5,r()>.5?'#ffdda2':'#ec8e71');
          x+=wid-1;
        }
      }
      const x=228;
      poly([x-60,532,x-22,372,x-12,345,x,238,x+12,345,x+22,372,x+60,532],base);
      for(let i=0;i<3;i++){rect(x-22-i*10,350+i*50,44+20*i,4.5,accent)}
      glow(c,x,238,27,'#ffbc52cb');rect(x-2.5,232,5,7,'#fcba71')
    }else if(place==='canyon'){
      for(let j=0;j<3;j++){
        const x=190+j*274,y=211+j*49;
        poly([x-131,416,x-64,y+85,x-48,y+79,x-41,y+21,x-29,y+18,x-28,y,x+45,y,x+52,y+70,x+65,y+90,x+104,438],j===1?'#c36142':mid);
        for(let i=0;i<16;i++)rect(x-21+62*r(),y+2,2+4*r(),35+68*r(),'#62204a36');
      }
      ridge(408,22,'#80313b',1.6);ridge(449,40,low,4.2)
    }else if(place==='woods'){
      glow(c,405,280,295,'#ebffc5a3');
      for(let j=0;j<2;j++){
        for(let i=0;i<27;i++){
          const x=r()*w;line(c,[x,532,x+32*r(),30],j?'#17434b83':'#31636343',5+9*r())
        }
      }
      for(let i=0;i<9;i++)poly([564+80*r(),0,591+70*r(),0,199+166*r(),490,95+r()*158,490],'#f9ffae0d');
      ridge(420,43,mid,0);ridge(455,29,low,1)
    }else{
      ridge(346,35,mid+'96',2,3);ridge(381,32,mid,.25,3);ridge(428,56,low,2.25);
      if(place==='lavender'||place==='harvest'){
        const lx=place==='harvest'?630:310;
        rect(lx-50,314,98,65,'#ffdeb2');poly([lx-64,315,lx-8,271,lx+61,315],'#742235');
        rect(lx-4,346,16,35,low);
        for(let j=-1;j<=1;j+=2)rect(lx+30*j,335,12,15,'#844446');
        for(let x=0;x<4;x++)cypress(lx-104+x*17,383,88+r()*46,low);
        if(place==='harvest'){
          for(let j=0;j<4;j++){c.save();c.translate(lx,291);c.rotate(.38+j*TAU/4);rect(-2,-84,5,88,low);rect(0,-84,16,52,'#fff2c4');c.restore()}
          drop(c,lx,291,7,7,low);
        }
      }
    }
    // Sunlight spills over the hills in front of it. Painted in once, so it costs nothing while playing.
    c.globalCompositeOperation='source-atop';glow(c,sunX,265,330,(twilight?'#8ea2dc':light)+'52');
    return canvas;
  }
  if(place==='dawn'||place==='harvest'){
    meadow(place==='harvest')
  }else if(place==='sakura'){
    for(let j=0;j<2;j++){
      c.save();if(j){c.translate(905,200);c.scale(-.62,.7)}
      const points=[[36,500],[100,355],[122,211],[163,132],[231,116],[315,60]];
      for(let i=0;i<points.length-1;i++){
        const [x,y]=points[i],[u,v]=points[i+1];line(c,[x,y,u,v],'#442139',42-i*8);
        for(let a=0;a<4;a++){
          const dx=x+r()*139-20,dy=y-r()*103;
          line(c,[x,y,dx,dy],'#442139',6);
          for(let j=0;j<10;j++)flower(dx+r()*91-50,dy+r()*58-34,4+10*r(),['#fdb8bb','#ffdee6','#ed819a','#fff2d5'][j%4],'sakura')
        }
      }
      c.restore()
    }
  }else if(place==='alps'||place==='aurora'||place==='woods'){
    ridge(565,27,base,2);
    for(let j=0;j<2;j++)for(let i=0;i<30;i++){
      const x=330*r(),h=35+(325-x)*r()*.97;
      conifer(j?920-x:x,560+45*r(),h,low)
    }
    if(place==='woods'){
      for(const x of [119,772]){
        // Trunks widen into the forest floor.
        c.beginPath();c.moveTo(x-40,h);c.bezierCurveTo(x-20,560,x-13,430,x-9,332);c.lineTo(x-40,0);c.lineTo(x+4,0);c.lineTo(x+34,332);
        c.bezierCurveTo(x+30,430,x+34,560,x+62,h);c.closePath();c.fillStyle=ramp(c,x-30,0,x+40,0,[mix(base,mid,.22),base,base]);c.fill();
        for(let j=0;j<140;j++)drop(c,x+r()*230-113,r()*206,10+r()*49,12+32*r(),j%2?low:base);
      }
    }
  }else if(place==='island'){
    for(const [x,flip] of [[95,1],[841,-1]]){
      c.save();c.translate(x,565);c.scale(flip,1);c.rotate(flip*.09);
      c.beginPath();c.moveTo(0,60);c.quadraticCurveTo(8,-147,65,-311);c.lineWidth=19;c.strokeStyle=low;c.stroke();
      c.translate(65,-311);
      for(let j=0;j<9;j++){
        c.save();c.rotate(j*.55-2.55);const len=130+r()*75;
        c.beginPath();c.moveTo(0,0);c.quadraticCurveTo(len*.5,-76,len,10);c.quadraticCurveTo(len*.61,-43,0,0);
        c.fillStyle=low;c.fill();
        for(let i=8;i<len;i+=3.4){
          const f=i/len,m=-122*f*(1-f)+10*f*f,L=(46*sin(Math.PI*Math.min(1,f*.96+.04))+7)*(.86+.28*r()),tone=i%2>1?mix(low,mid,.35):low;
          poly([i-2,m,i+2.2,m,i+L*.46,m+L],tone);poly([i-1.6,m,i+1.8,m,i+L*.62,m-L*.42],mix(low,base,.3));
        }
        c.restore();
      }
      c.restore()
    }
  }else if(place==='lavender'){
    const field=()=>{for(let i=-6;i<=6;i++){
      const x=415+i*8;
      poly([x-5,378,x+6,378,465+i*124,620,362+i*124,620],i%2?'#7737a0':'#a450ad');
      for(let j=0;j<290;j++){
        const f=r(),u=x+(i*116+r()*100-50)*f;
        drop(c,u,379+f*236,1+f*4,1+f*11,['#d2abff','#ab58df','#f6c8ff','#662d91'][j%4],i*.07)
      }
    }};field()
  }else if(place==='coast'){
    ridge(558,47,base,0,17);
    for(let i=0;i<70;i++)drop(c,r()*w,546+66*r(),13+45*r(),6+22*r(),i%2?base:low);
  }else if(place==='canyon'){
    for(let i=0;i<16;i++){
      const x=r()*w,y=547+r()*39,h=46+r()*153;
      c.save();c.translate(x,y);c.scale(h/130,h/130);c.lineCap='round';
      line(c,[0,0,0,-126],base,17);line(c,[-28,-92,-28,-66,0,-59],base,11);line(c,[29,-73,29,-46,0,-41],base,12);c.restore()
    }
    ridge(549,30,base,1);
  }else if(place==='city')water(479,'#6c3766',659);
  return canvas;
}

// Leave the center of each vista open for the flight path. Only the current landscape and the next one are kept, and
// they hold no names, statistics or other customer data.
const kept=new Map();
function landscape(c,place,upTo=3){
  let layers=kept.get(place);
  if(layers)kept.delete(place);else layers=[];
  kept.set(place,layers);
  while(layers.length<upTo)layers.push(scenicLayer(c,place,layers.length));
  for(const old of [...kept.keys()].slice(0,-2)){for(const cv of kept.get(old))cv.width=0;kept.delete(old)}
  return layers;
}
// Paint one layer of a coming chapter. Returns true once it is ready. The player calls this between pictures.
function prepare(c,key){
  if(!flightPlan[key])return true;
  const place=flightPlan[key][0],have=kept.get(place)?.length||0;
  if(have>=3)return true;
  landscape(c,place,have+1);return have===2;
}
function scene(c,place,y,height,t,u,size,options={}){
  const layers=landscape(c,place),[base,,,soft,, ,lit]=stops[place],w=720,h=620;
  const wide=options.wide||w,left=(w-wide)/2;
  c.save();c.translate(0,y);c.beginPath();c.rect(left,0,wide,height);c.clip();
  // One scale for width and height, so the sun stays round. When a scene is shorter than its picture, the sky, the middle
  // and the foreground each slide up by their own amount, so all three stay in view.
  const hero=!!options.hero,still=!!options.still;
  const k=Math.max(height/h,(wide+190)/920),spare=h*k-height;
  const rise=[spare*.44,spare*.7,spare*(place==='city'?.82:1)];
  const drift=hero ? .5+.42*sin(.3*t) : options.flip ? 1-u : u;
  const layer=(z,speed)=>c.drawImage(layers[z],360-460*k-(drift-.5)*speed,-rise[z],920*k,h*k);
  layer(0,22);
  const wind=seedFor(100);
  if(['dawn','coast','canyon','island','alps','harvest'].includes(place)){
    for(let i=0;i<5;i++){
      const bx=130+40*i+11*t,by=(165+32*sin(i*.7)+6*cos(t+i))*k-rise[0];
      const flap=7*sin(4*t+i*.8);
      c.beginPath();c.moveTo(bx-10,by+flap);c.quadraticCurveTo(bx-5,by-5,bx,by+4);c.quadraticCurveTo(bx+5,by-5,bx+10,by+flap);c.strokeStyle=base+'9c';c.lineWidth=1.6;c.stroke()
    }
  }
  if(place==='aurora'||place==='city'||place==='royal'){
    for(let i=0;i<31;i++){
      const x=left+wind()*wide,a=wind()*h*.51;
      sparkle(c,x,a*k-rise[0],1.2+wind()*5*(.6+.4*cos(t*2+i)),soft)
    }
  }
  layer(1,80);
  if(['coast','island','aurora','alps','sakura'].includes(place)){
    for(let i=0;i<48;i++){
      const a=(place==='coast'||place==='island'?380:436)+wind()*102;
      drop(c,left+wind()*wide+8*sin(t*.6+i),a*k-rise[1],2+11*Math.abs(sin(t*.7+i)),.62,'#fff7da97')
    }
  }
  layer(2,172);
  if(place==='sakura'||place==='garden'||place==='alps'){
    for(let i=0;i<35;i++){
      const x=left+(wind()*850+18*t+14*sin(t*.7+i))%(wide+80)-35;
      const a=(wind()*616+26*t)%616;
      if(place==='sakura'||place==='garden')drop(c,x,a*height/h,2+wind()*5,2.6,'#ffefe5ce',i+t*1.2);
      else drop(c,x,a*height/h,1.9,1.9,'#efffffca');
    }
  }
  for(let i=0;i<32;i++){
    const x=left+wind()*wide+9*sin(t*.7+i),a=height*(.19+wind()*.68)+10*cos(i+t*.7);
    const z=.6+.4*sin(i+1.4*t);
    puff(c,x,a,6+11*z,lit+'55');drop(c,x,a,.6+z,.6+z,'#fff5d3bc');
  }
  const veil=c.createLinearGradient(0,0,0,height);
  const shade=options.bg||base;
  for(const [v,alpha] of [[0,'ff'],[.05,'e2'],[.1,'b0'],[.17,'66'],[.27,'22'],[.4,'00'],[.66,'00'],[.76,'1c'],[.85,'5e'],[.92,'b4'],[.97,'ee'],[1,'ff']])veil.addColorStop(v,shade+alpha);
  if(!options.at){c.fillStyle=veil;c.fillRect(left-1,0,wide+2,height*.4);c.fillRect(left-1,height*.66,wide+2,height*.34+1)}
  c.restore();
  const flip=options.flip?-1:1;
  // Keep the highest wing stroke clear of the last line of the heading.
  const textEdge={dawn:hero?329:68,sakura:431,coast:410,alps:319,woods:129,island:67,city:116,lavender:245,canyon:85,harvest:68,aurora:75,royal:353,orchard:314,balloons:402,garden:211};
  const limit=textEdge[place]+size*181;
  const span=place==='island'||place==='aurora'||place==='canyon'?224:245;
  function path(dt){
    const a=t+dt,q=u+dt*.19;
    // A place set by the page: the bee hovers around it.
    if(options.at)return still?options.at:[options.at[0]+30*sin(a*.9)+8*sin(2.3*a),options.at[1]+13*sin(a*1.7)+5*sin(3.1*a)];
    const x=still?380:hero?367+80*sin(a*1.22-.76)+17*sin(2.54*a):
       360+flip*(span*(2*q-1)+34*sin(TAU*q)+9*sin(a*3));
    const rel=still?.508:hero?.539+.061*sin(a*2.2)+.019*sin(4.1*a):
       .493+.074*sin(2.1*TAU*q+.53)+.037*cos(a*3.1);
    const natural=y+height*rel;
    const safe=(natural+limit+Math.hypot(natural-limit,22))*.5;
    return [x,still?natural:safe];
  }
  const [bx,by]=path(0),[vx,vy]=path(.047);
  const scale=size*(still?1:hero?.95+.049*sin(t*1.72):.83+.20*sin(u*Math.PI));
  const angle=still?-.08:Math.max(-.31,Math.min(.31,(vy-by)*.041))-.075;
  const rng=seedFor(69);
  for(let i=0;i<40;i++){
    const d=i/40,[tx,ty]=path(-d*1.38);
    const dx=tx-flip*(90*scale+78*d+25*d*sin(i*16)),dy=ty+13*scale+d*35*(rng()-.55);
    const rr=(1-d)*(1+1.55*rng())*(.91+.25*sin(t*3+i));
    puff(c,dx,dy,rr*4,'#ffe5656d');
    if(i%7===0)sparkle(c,dx,dy,rr*3.5,'#fff8c6',i+t);
    else drop(c,dx,dy,rr,rr,'#fff7c4');
  }
  flyingBee(c,bx,by,scale,t,angle,flip);
}
// A landscape for a page of the store: w × h in story units (720 wide = one phone), with the bee hovering at (x, y).
function vista(c,place,w,h,t,bee,still=false){
  c.save();c.translate((w-720)/2,0);
  scene(c,place,0,h,t,.5,bee.size||1,{wide:w,at:[bee.x-(w-720)/2,bee.y],still,hero:!still});
  c.restore();
}
function ready(c,place,upTo){return landscape(c,place,upTo).length}
function sparkle(c,x,y,r,color,rotation=0){
  c.save();c.translate(x,y);c.rotate(rotation);c.fillStyle=color;c.beginPath();
  c.moveTo(0,-r);c.quadraticCurveTo(0,0,r,0);c.quadraticCurveTo(0,0,0,r);c.quadraticCurveTo(0,0,-r,0);c.quadraticCurveTo(0,0,0,-r);
  c.fill();c.restore();
}
function bee(c,x,y,w,color){
  c.save();c.translate(x,y);c.scale(w/100,w/100);c.lineWidth=4.3;c.strokeStyle=c.fillStyle=color;c.lineCap='round';
  for(let i=0;i<2;i++){
    c.scale(-1,1);c.beginPath();c.moveTo(5,-9);c.bezierCurveTo(45,-76,77,-5,11,-5);
    c.moveTo(12,-4);c.bezierCurveTo(67,-4,37,36,16,11);c.moveTo(3,-20);c.lineTo(10,-31);c.stroke();
  }
  c.beginPath();c.arc(0,-14,8,0,TAU);c.fill();
  for(const [y0,x0] of [[0,10],[10,11],[20,9]]){c.beginPath();c.moveTo(-x0,y0);c.lineTo(x0,y0);c.lineWidth=6;c.stroke()}
  c.beginPath();c.moveTo(-7,27);c.lineTo(0,36);c.lineTo(7,27);c.fill();c.restore();
}
const SANS='"Helvetica Neue",Arial,sans-serif', SERIF='Georgia,"Times New Roman",serif';
// Font fitting is applied to the canvas on the actual device, including the exported card.
// clock = milliseconds since the page appeared. Each line of text rises into place just after the one above it.
// Without a clock (the saved card, reduced motion) everything is already in place.
const ease=x=>1-Math.pow(1-pct(x),4);
function paint(c,w,h,p,clock=Infinity,see=false){
  let line=0,held=null;
  const come=(delay,time=700)=>ease((clock-delay)/time);
  const still=draw=>{const was=held;held=1;draw();held=was};
  const together=draw=>{const was=held;held=was??come(190+80*line++);draw();held=was};
  // Paint past the 720-wide page, so color and glow reach the edges of any screen shape.
  // In the story the page is see-through: the screen behind it changes color as one piece, with no seams.
  if(see)c.clearRect(-w,-h,w*3,h*3);else{c.fillStyle=p.bg;c.fillRect(-w,-h,w*3,h*3)}
  function txt(val,x,y,size,opt={}){
    const str=String(val),serif=opt.serif,v=held??come(190+80*line++);
    c.save();c.globalAlpha*=v;
    c.fillStyle=opt.color||p.fg;
    c.font=(serif?'italic ':'')+(opt.weight||(serif?400:700))+' '+size+'px '+(serif?SERIF:SANS);
    c.textAlign=opt.align||'center'; c.textBaseline='alphabetic';
    if('letterSpacing' in c)c.letterSpacing=(opt.space??(size>70?-size*.03:0))+'px';
    const max=opt.width||w-74, m=c.measureText(str);
    const factor=Math.min(1,max/Math.max(1,m.width));
    c.translate(x,y+(1-v)*26);c.scale(factor,factor);c.fillText(str,0,0);c.restore();
  }
  const tag=(v,y,color=p.pop)=>txt(v.toUpperCase(),w/2,y,22,{color,weight:700,space:4.2});
  function wrap(v,y,size=36,width=w-100,opt={}){
    c.font=(opt.weight||500)+' '+size+'px '+SANS;
    let a=[],l='';
    for(const word of v.split(' ')){
      let n=l?l+' '+word:word;
      if(l&&c.measureText(n).width>width){a.push(l);l=word}else l=n;
    }
    a.push(l);
    if(a.length>3){a=[a[0],a[1],a.slice(2).join(' ')]}
    // Two lines share the words evenly, so no word is left alone.
    if(a.length===2){
      const words=v.split(' ');let best=Infinity;
      for(let i=1;i<words.length;i++){
        const one=words.slice(0,i).join(' '),two=words.slice(i).join(' '),wide=Math.max(c.measureText(one).width,c.measureText(two).width);
        if(wide<best){best=wide;a=[one,two]}
      }
    }
    a=a.map(v=>v.replace(/ ·$/,''));
    together(()=>a.forEach((v,i)=>txt(v,w/2,y+i*(size*1.16),size,{weight:500,width,...opt})));
    return a.length;
  }
  const rule=(y,x=56,x2=w-56)=>{c.save();c.globalAlpha=.29;c.fillStyle=p.fg;c.fillRect(x,y,x2-x,2);c.restore()};
  const stars=(list,t)=>list.forEach(([x,y,r],i)=>sparkle(c,x,y,r*come(260+i*90,800)*(1+.09*sin(i*2+t*1.1)),i%2===0?p.pop:p.fg,.06*sin(t*.7+i)));
  const aura=(x,y,r)=>{const g=c.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,p.pop+'42');g.addColorStop(1,p.pop+'00');c.fillStyle=g;c.fillRect(-w,-h,w*3,h*3)};
  return {txt,tag,wrap,rule,stars,aura,come,still};
}
function story(c,s,key,t=2,clock=Infinity,high=false,answer=null,phase=null,wide=720){
  const p=visual(s,key),{txt,tag,wrap,rule,come,still}=paint(c,720,1080,p,clock,true);
  const progress=come(140,1100);
  const mid=360,pop=p.pop,sub={color:p.soft,weight:500},it={serif:true,color:pop};
  const big=(str,y,size=140,opts={})=>txt(str,mid,y,size,{weight:opts.serif?400:900,...opts});
  const count=n=>num(Math.round(n*progress));
  const [place,top,height,size]=flightPlan[key];
  const u=phase==null?pct(t/6.1):pct(phase);
  scene(c,place,top,height,t,u,size,{wide,hero:key==='cover',flip:['first','months','favorite','duo','perks','rewards','pick'].includes(key)});
  c.save();
  switch(key){
    case 'cover':
      tag('The  '+s.year+'  edition',58);
      big('Your Year',191,136,{space:-2.5});big('in Glow',314,151,it);
      txt(s.firstName?s.firstName+', this one’s yours.':'This one’s yours.',mid,1011,43,{weight:500,width:636});
      break;
    case 'welcome':
      tag('Glow Lab • '+s.year,59);
      big('Room to',666,125);big('bloom.',796,156,it);
      wrap('No paid Glow orders are linked to this account for '+s.year+' yet. Your community card is ready.',890,34,612,sub);break;
    case 'first':{
      tag(s.orders>1?'Your first order of '+s.year:'Your '+s.year+' debut',72);
      const [m,d]=date(s.first).split(' ');
      big(m,230,148,{serif:true});big(d,420,232,{color:pop});
      txt(s.orders>1?'Last order  •  '+date(s.last):'And so it begins.',mid,1018,38,sub);break;}
    case 'count':
      tag('Your order count',65);
      big(count(s.orders),279,238,{width:566});
      big('orders.',386,126,it);
      txt(plural(s.items,'item')+'  •  '+plural(s.unique,'product'),mid,s.repeatOrders?950:1005,42,sub);
      if(s.repeatOrders)txt(plural(s.repeatOrders,'bag')+' had a returning favorite.',mid,1022,35,it);break;
    case 'months':{
      const highN=Math.max(...s.months),m=peak(s.months);
      tag('Your calendar',59);big(uniquePeak(s.months)?'Peak month':'Your rhythm',166,100);
      big(uniquePeak(s.months)?month[m]:plural(s.activeMonths,'month'),282,134,it);
      const base=865;
      for(let i=0;i<12;i++){
        const n=s.months[i],x=50+i*52,v=come(220+i*45,850),len=Math.max(7,(n/highN)*168*v);
        c.fillStyle=n===highN?'#ffd67a':n?pop:p.fg+'45';
        c.beginPath();c.roundRect(x,base-len,42,len,Math.min(len/2,21));c.fill();
        still(()=>{if(n){c.save();c.globalAlpha=v;txt(num(n),x+21,base-len-14,29,{width:46});c.restore()}
          txt(month[i][0],x+21,base+45,26,sub)});
      }
      rule(947);txt(s.streak>1?'Longest streak  •  '+plural(s.streak,'month'):'Orders in '+plural(s.activeMonths,'month'),mid,1024,40,{weight:600});break;}
    case 'guess':{
      big('Guess your top pick',101,80,{serif:true,color:pop});
      txt('Which appeared in the most orders?',mid,434,34,sub);
      choices(s).forEach((title,i)=>{
        const y=492+148*i,v=come(330+i*110);
        c.save();c.globalAlpha=v;c.translate(0,(1-v)*30);
        c.fillStyle='#133633';c.beginPath();c.roundRect(40,y,640,118,59);c.fill();
        c.strokeStyle='#649f77';c.lineWidth=2;c.stroke();
        still(()=>{txt('ABC'[i],102,y+74,45,it);txt(title,161,y+72,37,{align:'left',width:466,weight:700})});
        c.restore();
      });
      txt('Go with your gut. Or wait for the reveal.',mid,1010,31,sub);break;}
    case 'favorite':{
      const f=s.top[0];
      tag(answer===true?'You called it!':answer===false?'Plot twist!':f.orders===1?'In your bag':'On repeat',57);
      big(f.orders===1?'In the spotlight':'Your top pick',651,90,{serif:true});
      const name=(f.name.length>60?f.name.slice(0,57)+'…':f.name).replace(/ \/ /g,'\u00a0/\u00a0').replace(/(\d) (mL|mg|oz|fl)\b/g,'$1\u00a0$2').replace(/fl oz/g,'fl\u00a0oz');
      wrap(name,763,name.length>38?43:name.length>22?55:66,632,{weight:800,color:pop});
      txt(favoriteFact(s),mid,1000,36,sub);break;}
    case 'list':{
      big('Your top '+s.top.length,90,87,it);
      const n=s.top.length,offset=n<4?100:0;
      s.top.forEach((f,i)=>{
        const y=359+offset+i*120,v=come(260+i*110);
        rule(y);c.save();c.globalAlpha=v;c.translate(0,(1-v)*26);still(()=>{
        txt('0'+(i+1),56,y+80,63,{align:'left',color:pop,serif:true});
        txt(f.name.length>41?f.name.slice(0,38)+'…':f.name,157,y+51,38,{width:505,align:'left'});
        txt(plural(f.orders,'order')+'   /   '+num(f.quantity)+' total',157,y+94,28,{align:'left',...sub})});c.restore();
      });rule(359+offset+n*120);txt('Ranked by orders, then quantity.',mid,1028,29,sub);break;}
    case 'duo':{
      tag('Your double act',70);big('Quite the pair.',216,121,it);
      const short=name=>name.length>33?name.slice(0,30)+'…':name;
      txt(short(s.duo.names[0]),mid,785,49,{weight:700,width:620});
      txt('&',mid,845,55,it);
      txt(short(s.duo.names[1]),mid,913,49,{weight:700,width:620});
      txt('Together '+s.duo.orders+' times. A package deal.',mid,1010,35,sub);break;}
    case 'rhythm':{
      const pat=pattern(s);
      tag(pat.tied?'A favorite time':'Your favorite time',76);
      big(pat.name,737,132,it);txt(pat.line,mid,832,36,sub);
      if(uniquePeak(s.weekdays))txt('Busiest day  •  '+day[pat.d],mid,920,36,{weight:600});
      txt(rhythmFact(s),mid,1012,36,it);break;}
    case 'perks':{
      const disc=s.discounts>0,earn=s.pointsEarned>0;
      tag('The perks',60);
      big(disc?money(Math.round(s.discounts*progress)):count(earn?s.pointsEarned:s.pointsUsed||s.freeShipping),710,162,{width:648});
      big(disc?'in discounts':earn?'points earned':s.pointsUsed?'points used':'shipped free',826,100,it);
      const line=[disc&&s.pointsEarned?num(s.pointsEarned)+' points earned':'',s.freeShipping&&(disc||earn||s.pointsUsed)?plural(s.freeShipping,'order')+' with free shipping':''].filter(Boolean);
      if(line.length)wrap(line.join('  •  '),930,34,600,sub);break;}
    case 'vip':{
      const v=s.vip;
      tag('Your VIP chapter',61);
      big(v.founding?'Day one.':v.days==null?'Welcome':v.days===0?'Day one':num(v.days)+(v.days===1?' day':' days'),215,150,{width:628});
      big(v.founding?'Here from the start':v.days==null?'to the VIP club':'on our VIP list',319,90,it);
      txt(v.founding?'On our VIP list since it began.':v.since?'Recorded '+date(v.since)+', '+v.since.slice(0,4):vipLine(v),mid,872,36,sub);
      rule(906,129,591);
      wrap(v.days===0?'You made it just in time for the party.':'You’re one of the reasons this hive feels like home.',967,36,604,{weight:600});
      break;}
    case 'rewards':{
      const r=s.rewards;
      tag('Glow Rewards  •  Today',59);
      big(r.tier,227,177,it);
      txt(count(r.lifetime)+' lifetime Glow Points',mid,299,41,{weight:600});
      if(r.available!=null)txt(plural(r.available,'point')+' available now',mid,801,44,{weight:700});
      txt(nextLine(r),mid,870,39,{color:pop,weight:700});
      rule(924,65,230);rule(924,490,655);tag('Glow talk',932);
      wrap('Go ahead and use your points. Spending them won’t lower your level.',988,32,618,sub);
      break;}
    case 'rank':{
      const f=rankFact(s.rewards);
      tag('Around the hive',56);
      big(f.head,251,173,{color:pop,width:614});
      wrap(f.detail,331,37,620,{weight:600});
      txt(f.extra,mid,909,35,{weight:600,width:632});
      txt('Among verified Glow Rewards accounts',mid,994,29,sub);
      break;}
    case 'pick':{
      const v=s.pick;
      tag('A little something for you',59);
      big('You might like',188,100,it);
      wrap(v.name,631,v.name.length>23?57:72,627,{weight:800});
      wrap(v.why,806,35,621,sub);
      rule(901,138,582);
      wrap(v.note,955,36,614,{color:pop,weight:600});break;}
    case 'type':{
      const [lead,type,desc]=persona(s);
      tag('Your Glow personality',65);
      big(lead,650,91,{serif:true});big(type,787,149,{color:pop});
      wrap(desc,905,37,605,sub);break;}
  }
  c.restore();
}
// Deliberate allow-list. No name, dates, products, ID, prices or money.
function shapeFor(s){
  return ({'Fresh Start':1,Newcomer:4,Ritualist:0,Loyalist:5,Explorer:3,Timekeeper:2,Curator:1})[persona(s)[1]];
}
function publicCard(s,showCounts=false){
  return {year:s.year,type:persona(s)[1],shape:shapeFor(s),
    ...(showCounts&&s.orders?{orders:s.orders,items:s.items,activeMonths:s.activeMonths}:{})};
}
const hashtag='#my-year-in-glow';
const lines={
  'Fresh Start':'Every good story starts somewhere.',
  Newcomer:'I’m just getting started.',
  Ritualist:'If it’s on my calendar, it’s happening.',
  Loyalist:'When I find a favorite, I stick with it.',
  Explorer:'“Let’s try something new” is my motto.',
  Timekeeper:'My timing is my own.',
  Curator:'I know what makes the cut.'
};
function poster(c,v,theme=0){
  const p=themes[theme],{txt,tag,rule,stars,aura}=paint(c,720,900,p);
  const place=['dawn','lavender','island'][theme];
  scene(c,place,142,452,1.03,.5,.89,{still:true,bg:p.bg});
  bee(c,72,66,60,p.pop);txt('GLOW LAB',118,76,27,{space:4,align:'left'});
  txt(String(v.year),660,76,32,{align:'right',color:p.pop});
  rule(112);tag('My Year in Glow',167);
  txt('The '+v.type,360,664,108,{serif:true,width:650});
  if(!v.orders)txt(lines[v.type],360,753,31,{weight:500,color:p.soft,width:624});
  if(v.orders)txt(plural(v.orders,'order')+'   /   '+plural(v.items,'item')+'   /   '+plural(v.activeMonths,'month'),360,753,32,{weight:600,width:610});
  rule(790);txt(hashtag,360,858,46,{weight:700,color:p.pop});
}
function caption(v){
  const counts=v.orders?' '+plural(v.orders,'order')+', '+plural(v.items,'item')+', '+plural(v.activeMonths,'month')+'.':'';
  return 'My Year in Glow '+v.year+' ✨ I got The '+v.type+'! '+lines[v.type]+counts+' What did you get? '+hashtag;
}
const api={vipLine,nextLine,rankFact,favoriteFact,rhythmFact,choices,hashtag,caption,money,num,month,day,date,peak,uniquePeak,persona,pattern,slides,visual,story,publicCard,poster,bee,themes,prepare,vista,ready,stops};
if(typeof module==='object'&&module.exports)module.exports=api;else root.GlowArt2026=api;
})(typeof window==='undefined'?null:window);
