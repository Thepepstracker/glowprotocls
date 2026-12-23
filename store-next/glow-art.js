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
function slides(s){
  return ['cover',...(s.orders?['first',...(s.orders>1?['count','months']:[]),...(choices(s).length?['guess']:[]),...(s.top.length?['favorite']:[]),
    ...(s.top.length>1?['list']:[]),...(s.duo?['duo']:[]),...(s.orders>1?['rhythm']:[]),
    ...(s.discounts||s.pointsEarned||s.pointsUsed||s.freeShipping?['perks']:[])]:['welcome']),'type','share'];
}
function visual(s,k){
  const index=({cover:0,first:4,count:0,months:3,guess:0,favorite:2,list:5,duo:0,rhythm:1,perks:3,type:persona(s)[3],welcome:5,share:0})[k];
  return themes[index];
}
// The path is a closed three-dimensional loop. Consecutive elliptical
// cross sections catch moving highlights as the loop turns.
function sculpture(c,x,y,r,metal,t,shape=0,tilt=0,high=false){
  c.save(); c.translate(x,y);c.rotate(tilt);
  const n=high?235:144, phase=.15*t, petals=[3,5,2,4,6,7][shape%6];
  const line=high?2.6:4, angle=.53+.14*sin(phase);
  function point(a){
    const f=1+.145*cos(petals*a+phase)+.044*sin(2*a-phase);
    const z=.36*sin(petals*a+phase)+.18*sin(a*2+phase);
    return [f*cos(a),f*sin(a)*cos(angle)-z*sin(angle),z*cos(angle)+f*sin(a)*sin(angle)];
  }
  const knots=[];
  for(let i=0;i<n;i++){
    const a=i*TAU/n,p=point(a),q=point(a+.01),dx=q[0]-p[0],dy=q[1]-p[1];
    const v=Math.hypot(dx,dy),axis=Math.atan2(dy,dx)+Math.PI/2;
    const b=(.32+.148*sin(3*a+phase+1)+.081*cos(5*a-phase))*(1+.12*p[2]);
    knots.push([p[2],p[0],p[1],axis,b,b*(.27+.73*Math.abs(q[2]-p[2])/Math.hypot(v,q[2]-p[2])),a]);
  }
  knots.sort((a,b)=>a[0]-b[0]);
  c.scale(r,r);
  const g=c.createLinearGradient(-.42,0,.42,0);
  metal.forEach((v,i)=>g.addColorStop(i/(metal.length-1),v));
  for(const [z,u,v,axis,b,h,a] of knots){
    c.save(); c.translate(u,v); c.rotate(axis);
    c.beginPath(); c.ellipse(0,0,b,h,0,0,TAU);
    c.fillStyle=g;c.fill();
    c.strokeStyle='rgba(20,9,5,.54)'; c.lineWidth=line/340; c.stroke();
    if(high){c.lineWidth=line/670; c.strokeStyle=g;c.stroke()}
    c.globalAlpha=.11+.36*(1+sin(4*a-phase*2))/2;
    c.beginPath();c.ellipse(0,0,b*.986,h*.97,0,Math.PI*.85+sin(a+t*.3),Math.PI*1.3+sin(a+t*.3));
    c.strokeStyle='#fffde3';c.lineWidth=line/250;c.stroke();
    c.restore();
  }
  c.restore();
}
// The bee's wing and body never change shape, so each is drawn once and then only moved. That keeps the cover smooth on
// older phones.
const kept=new Map();
function piece(name,w,h,draw){
  let cv=kept.get(name);
  if(!cv){cv=document.createElement('canvas');cv.width=w*2;cv.height=h*2;const g=cv.getContext('2d');g.scale(2,2);g.translate(w/2,h/2);draw(g);kept.set(name,cv)}
  return cv;
}
function jewel(c,x,y,p,t){
  c.save();c.translate(x,y+8*sin(t*.9));c.rotate(-.1+.022*sin(.6*t));c.scale(.94,.94);
  const out=c;
  const material=(a,b,u,v,colors=p.metal)=>{
    const g=c.createLinearGradient(a,b,u,v);colors.forEach((k,i)=>g.addColorStop(i/(colors.length-1),k));return g;
  };
  const wing=piece('wing'+p.pop,700,700,g=>{c=g;c.lineCap='round';
    // Layered engraved wings. Tapering nested contours create the folds.
    for(let wing=0;wing<2;wing++){
      c.save();if(wing){c.translate(31,18);c.rotate(.93);c.scale(.69,.66)}
      const wingGold=material(59,-21,268,-152);
      for(let j=0;j<=35;j++){
        const f=j/35;
        c.beginPath();c.moveTo(31,-19);c.bezierCurveTo(88,-204+72*f,267-44*f,-287+120*f,298-87*f,-165+15*f);
        c.bezierCurveTo(328-99*f,-45-69*f,177-38*f,14-77*f,31,-19);
        c.fillStyle=wingGold;c.fill();
        c.lineWidth= j===0?4:1.2;c.strokeStyle=j===0?p.pop:'rgba(32,12,3,.55)';c.stroke();
        c.lineWidth=.7;c.strokeStyle='#fffbe9a1';c.stroke();
      }
      c.restore();
    }
    c.strokeStyle=material(6,-82,73,-163);c.lineWidth=5;c.beginPath();c.moveTo(13,-76);c.quadraticCurveTo(27,-151,73,-157);c.stroke();
    c.beginPath();c.arc(73,-157,7,0,TAU);c.fillStyle=p.pop;c.fill();
  });
  c=out;
  for(let side=0;side<2;side++){c.save();c.scale(side?1:-1,1);c.rotate(.04*sin(1.8*t));c.drawImage(wing,-350,-350,700,700);c.restore()}
  const sphere=(x,y,r,ry,colors=p.metal)=>{
    c.save();c.translate(x,y);c.scale(1,ry/r);const g=c.createRadialGradient(-.35*r,-.54*r,1,0,0,r);
    colors.forEach((k,i)=>g.addColorStop(i/(colors.length-1),k));
    c.beginPath();c.arc(0,0,r,0,TAU);c.fillStyle=g;c.fill();c.restore();
  };
  const body=piece('body'+p.pop,260,560,g=>{c=g;
  const dark=['#fffce1','#c69e5c','#302114','#0e0c0a','#181410','#090806','#100d05','#704f2a','#ffc659'];
  sphere(0,-73,42,39,dark);
  c.beginPath();c.moveTo(0,228);c.bezierCurveTo(-104,153,-98,20,0,13);c.bezierCurveTo(98,20,104,153,0,228);
  c.fillStyle=material(-74,0,74,0,dark);c.fill();c.strokeStyle=p.pop;c.lineWidth=2;c.stroke();
  for(const [yy,ww,hh] of [[146,58,34],[83,76,39],[26,63,33]]){
    c.beginPath();c.moveTo(-ww,yy);c.quadraticCurveTo(0,yy+30,ww,yy);c.lineTo(ww*.78,yy+hh);c.quadraticCurveTo(0,yy+hh+29,-ww*.78,yy+hh);c.closePath();
    c.fillStyle=material(-ww,yy,ww,yy+6);c.fill();
  }
  sphere(0,-6,65,67,['#ffffea','#fff3a7','#fec343','#b96a07','#602805','#381202','#200d05','#e8a22c','#ffe58b']);
  });
  c=out;c.drawImage(body,-130,-280,260,560);
  sparkle(c,-21,-36,27,'#fffbea');sparkle(c,210,-194,25+3*sin(1.1*t),'#fff9d9');sparkle(c,-178,-40,19+3*cos(1.1*t),'#fffce0');c.restore();
}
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
    together(()=>a.forEach((v,i)=>txt(v,w/2,y+i*(size*1.16),size,{weight:500,width,...opt})));
    return a.length;
  }
  const rule=(y,x=56,x2=w-56)=>{c.save();c.globalAlpha=.29;c.fillStyle=p.fg;c.fillRect(x,y,x2-x,2);c.restore()};
  const stars=(list,t)=>list.forEach(([x,y,r],i)=>sparkle(c,x,y,r*come(260+i*90,800)*(1+.09*sin(i*2+t*1.1)),i%2===0?p.pop:p.fg,.06*sin(t*.7+i)));
  const aura=(x,y,r)=>{const g=c.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,p.pop+'42');g.addColorStop(1,p.pop+'00');c.fillStyle=g;c.fillRect(-w,-h,w*3,h*3)};
  return {txt,tag,wrap,rule,stars,aura,come,still};
}
function story(c,s,key,t=2,clock=Infinity,high=false,answer=null){
  const p=visual(s,key),{txt,tag,wrap,rule,stars,aura,come,still}=paint(c,720,1080,p,clock,true);
  const progress=come(140,1100);
  const mid=360, pop=p.pop, sub={color:p.soft,weight:500}, it={serif:true,color:pop};
  const orb=(x,y,r,shape,tilt=-.35)=>sculpture(c,x,y,r*(.87+.13*progress),p.metal,t,shape,tilt+.03*sin(t*.45)-(1-progress)*.12,high);
  const big=(str,y,size=140,opts={})=>txt(str,mid,y,size,{weight:opts.serif?400:900,...opts});
  const count=n=>num(Math.round(n*progress));
  c.save();
  switch(key){
    case 'cover':
      aura(350,710,476);
      tag('The  '+s.year+'  edition',61);
      big('Your Year',216,145,{space:-2.5});
      big('in Glow',355,166,it);
      jewel(c,mid,668,p,t);
      stars([[94,387,24],[634,378,33],[587,416,11],[71,822,32],[649,698,17],[157,444,11],[559,867,22]],t);
      txt(s.firstName?s.firstName+', this one’s yours.':'This one’s yours.',mid,995,42,{weight:500,width:608});
      break;
    case 'welcome':
      orb(345,274,160,1);
      tag('Glow Lab • '+s.year,585);
      big('Room to',713,126);big('bloom.',838,152,it);
      wrap('No paid Glow orders are linked to this account for '+s.year+' yet. Your community card is ready.',903,32,600,sub);break;
    case 'first':{
      orb(90,82,139,3,.3);orb(716,1034,125,3,.3);
      stars([[552,176,49],[599,99,15],[153,887,23]],t);
      tag(s.orders>1?'Your first order of '+s.year:'Your '+s.year+' debut',365);
      const [m,d]=date(s.first).split(' ');
      big(m,530,155,{serif:true});big(d,765,286,{color:pop});
      if(s.orders>1)txt('Last order  •  '+date(s.last),mid,855,36,sub);
      else txt('And so it begins.',mid,855,37,sub);
      break;}
    case 'count':
      aura(335,503,445);tag('Your order count',83);
      txt('You placed',mid,220,78,{serif:true});
      orb(350,465,158,2,-.4);
      c.save();c.shadowColor='#100e0c';c.shadowBlur=30;
      big(count(s.orders),604,280,{width:438});c.restore();
      stars([[110,411,31],[606,593,38],[70,610,14]],t);
      big('orders.',854,135,it);
      txt(plural(s.items,'item')+'  •  '+plural(s.unique,'product'),mid,985,40,sub);break;
    case 'months':{
      const highN=Math.max(...s.months), m=peak(s.months);
      tag('Your calendar',76);big(uniquePeak(s.months)?'Peak month':'Your rhythm',216,107);
      big(uniquePeak(s.months)?month[m]:plural(s.activeMonths,'month'),360,144,it);
      const base=789;
      for(let i=0;i<12;i++){
        const n=s.months[i],x=50+i*52,v=come(220+i*45,850),len=Math.max(7,(n/highN)*313*v);
        c.fillStyle=n===highN?pop:n?p.fg:p.fg+'45';
        c.beginPath();c.roundRect(x,base-len,42,len,Math.min(len/2,21));c.fill();
        still(()=>{if(n){c.save();c.globalAlpha=v;txt(num(n),x+21,base-len-15,25,{width:46});c.restore()}
          txt(month[i][0],x+21,base+45,25,sub)});
      }
      rule(886);txt(s.streak>1?'Longest streak  •  '+plural(s.streak,'month'):'Orders in '+plural(s.activeMonths,'month'),mid,963,41,{weight:600});
      break;}
    case 'guess':{
      aura(360,246,410);tag('A little pop quiz',69);
      stars([[70,290,24],[646,98,14],[653,331,25]],t);
      big('Guess your',219,108);big('top pick',344,142,it);
      txt('Which appeared in the most orders?',mid,426,33,sub);
      choices(s).forEach((title,i)=>{
        const y=492+148*i,v=come(330+i*110);
        c.save();c.globalAlpha=v;c.translate(0,(1-v)*30);
        c.fillStyle='#29241d';c.beginPath();c.roundRect(40,y,640,118,59);c.fill();
        c.strokeStyle='#897340';c.lineWidth=2;c.stroke();
        still(()=>{txt('ABC'[i],102,y+74,45,it);txt(title,161,y+72,37,{align:'left',width:466,weight:700})});
        c.restore();
      });
      txt('Pick one or wait for the reveal.',mid,1010,31,sub);break;}
    case 'favorite':{
      const f=s.top[0];
      tag(answer===true?'You called it!':answer===false?'Plot twist!':f.orders===1?'In your bag':'On repeat',65);
      aura(mid,327,357);orb(352,308,126,1);
      stars([[553,167,31],[149,398,28],[602,374,13]],t);
      big(f.orders===1?'In the spotlight':'Your top pick',631,88,{serif:true});
      const name=f.name.length>60?f.name.slice(0,57)+'…':f.name;
      wrap(name,742,name.length>38?43:name.length>22?55:66,632,{weight:800,color:pop});
      const fact=f.orders===s.orders&&s.orders>1?'In every single order.':f.orders>1?'In '+num(f.orders)+' of your '+num(s.orders)+' orders.':plural(f.quantity,'item')+' in your bag.';
      txt(fact,mid,990,39,sub);break;}
    case 'list':{
      tag('Your personal chart',80);big('Top '+s.top.length,252,177,{serif:true});
      const n=s.top.length,offset=n<4?150:0;
      s.top.forEach((f,i)=>{
        const y=335+offset+i*126,v=come(260+i*110);
        rule(y);c.save();c.globalAlpha=v;c.translate(0,(1-v)*26);still(()=>{
        txt('0'+(i+1),56,y+85,63,{align:'left',color:pop,serif:true});
        txt(f.name.length>41?f.name.slice(0,38)+'…':f.name,157,y+54,38,{width:505,align:'left'});
        txt(plural(f.orders,'order')+'   /   '+num(f.quantity)+' total',157,y+97,28,{align:'left',...sub})});c.restore();
      });rule(335+offset+n*126);txt('Ranked by orders, then quantity.',mid,1030,29,sub);break;}
    case 'duo':{
      tag('Your double act',74);
      big('Quite the',220,123);big('pair.',344,145,it);
      aura(355,568,385);
      const a=.1*sin(t*.5)+(1-progress)*.25;
      sculpture(c,251,570,109,gold,t,2,a-.65,high);
      sculpture(c,469,562,109,lilac,t,2,.67-a,high);
      stars([[108,448,26],[602,670,23],[342,506,17]],t);
      const short=name=>name.length>33?name.slice(0,30)+'…':name;
      txt(short(s.duo.names[0]),mid,799,46,{weight:700,width:620});
      txt('&',mid,855,55,it);
      txt(short(s.duo.names[1]),mid,919,46,{weight:700,width:620});
      txt('In the same bag '+s.duo.orders+' times.',mid,1010,35,sub);break;}
    case 'rhythm':{
      const pat=pattern(s);
      aura(350,400,420);tag(pat.tied?'A favorite time':'Your favorite time',75);
      for(let i=0;i<48;i++){
        const a=TAU*i/48, x=sin(a), y=-cos(a), v=s.hours[Math.floor(i/2)];
        const length=v?26+64*(v/Math.max(...s.hours))*come(220+i*14,850):13;
        c.lineWidth=8;c.strokeStyle=v?pop:'#675b82';c.lineCap='round';
        c.beginPath();c.moveTo(360+170*x,395+170*y);c.lineTo(360+(170+length)*x,395+(170+length)*y);c.stroke();
      }
      sparkle(c,360,395,115*progress,pop,t*.1);sparkle(c,436,310,31,p.fg);
      big(pat.name,787,128,it);
      txt(pat.line,mid,872,36,sub);
      if(uniquePeak(s.weekdays))txt('Busiest day  •  '+day[pat.d],mid,977,39,{weight:600});
      break;}
    case 'perks':{
      const disc=s.discounts>0,earn=s.pointsEarned>0;
      tag('The perks',72);
      for(let i=0;i<9;i++){const a=i*TAU/9+t*.1;sparkle(c,mid+171*cos(a),310+171*sin(a),((i%2?36:23)+3*sin(i*2+t*1.1))*come(180+i*55,800),i%2?pop:p.fg,a)}bee(c,mid,310,221,pop);
      
      big(disc?money(Math.round(s.discounts*progress)):count(earn?s.pointsEarned:s.pointsUsed||s.freeShipping),706,164,{width:648});
      big(disc?'in discounts':earn?'points earned':s.pointsUsed?'points used':'shipped free',824,100,it);
      const line=[disc&&s.pointsEarned?num(s.pointsEarned)+' points earned':'',s.freeShipping&&(disc||earn||s.pointsUsed)?plural(s.freeShipping,'order')+' with free shipping':''].filter(Boolean);
      if(line.length)wrap(line.join('  •  '),928,34,600,sub);break;}
    case 'type':{
      const [lead,type,desc]=persona(s);
      aura(mid,423,440);tag('Your Glow personality',68);
      orb(356,345,156,shapeFor(s),.12);
      stars([[602,211,34],[109,227,18],[184,552,36],[542,551,15]],t);
      big(lead,675,87,{serif:true});big(type,815,151,{color:pop});
      wrap(desc,920,37,605,sub);break;}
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
  aura(343,416,430);
  bee(c,72,66,60,p.pop);txt('GLOW LAB',118,76,27,{space:4,align:'left'});
  txt(String(v.year),660,76,32,{align:'right',color:p.pop});
  rule(112);tag('My Year in Glow',167);
  sculpture(c,354,380,132,p.metal,1.52,v.shape,-.31,true);
  stars([[151,311,24],[536,224,31],[128,452,38],[591,438,19],[551,491,11]],2);
  txt('The '+v.type,360,683,108,{serif:true,width:650});
  if(!v.orders)txt(lines[v.type],360,753,31,{weight:500,color:p.soft,width:624});
  if(v.orders)txt(plural(v.orders,'order')+'   /   '+plural(v.items,'item')+'   /   '+plural(v.activeMonths,'month'),360,753,32,{weight:600,width:610});
  rule(790);txt(hashtag,360,858,46,{weight:700,color:p.pop});
}
function caption(v){
  const counts=v.orders?' '+plural(v.orders,'order')+', '+plural(v.items,'item')+', '+plural(v.activeMonths,'month')+'.':'';
  return 'My Year in Glow '+v.year+' ✨ I got The '+v.type+'! '+lines[v.type]+counts+' What did you get? '+hashtag;
}
const api={choices,hashtag,caption,money,num,month,day,date,peak,uniquePeak,persona,pattern,slides,visual,story,publicCard,poster,bee,themes,sculpture};
if(typeof module==='object'&&module.exports)module.exports=api;else root.GlowArt2026=api;
})(typeof window==='undefined'?null:window);
