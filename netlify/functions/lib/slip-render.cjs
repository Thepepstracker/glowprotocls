'use strict';
// The packing slip, made on the server (Jonah, 6 Dec 2026: "more dependability … so that we dont miss orders"). Packing
// Check makes the 4x6 slip in the browser; the Mac helper now prints new labels and their slips straight from the print
// feed, with no page open, so the server makes the very same slip from the very same code: the slip functions are read
// out of store-next/packing.html and run here. One design, one place to change it.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const PAGE=path.join(__dirname,'..','..','..','store-next','packing.html'),QR=path.join(__dirname,'..','..','..','store-next','vendor','qrcode-generator.js');
const FUNCS=['esc','inside','vials','insideText','heldQ','packV','units','carrierName','qrSvg','boxed','giveawayLine','slipPrizes','slipHTML'];
const VARS=['var BUNDLE_RECIPES=','var SLIP_ICON=','var GIFT_ROW=','var GIFT_CARD=','var SN_LEAD='];
let cache=null;
function grab(html,name){const i=html.indexOf('function '+name+'(');if(i<0)throw new Error('slip code: '+name+' not found');
 let d=0;for(let k=html.indexOf('{',i);k<html.length;k++){const c=html[k];if(c==='{')d++;else if(c==='}'){d--;if(!d)return html.slice(i,k+1)}}throw new Error('slip code: '+name+' is cut short')}
// A var statement can run over several lines: read until the statement's own ";" at depth 0.
function grabVar(html,start){const i=html.indexOf(start);if(i<0)throw new Error('slip code: '+start+' not found');
 let d=0,q='';for(let k=i+start.length;k<html.length;k++){const c=html[k];if(q){if(c==='\\'){k++;continue}if(c===q)q='';continue}
  if(c==='"'||c==="'")q=c;else if(c==='{'||c==='('||c==='[')d++;else if(c==='}'||c===')'||c===']')d--;else if(c===';'&&d===0)return html.slice(i,k+1)}throw new Error('slip code: '+start+' is cut short')}
function load(){const st=fs.statSync(PAGE);if(cache&&cache.mtime===st.mtimeMs)return cache;
 const html=fs.readFileSync(PAGE,'utf8');
 const ctx=vm.createContext({console:{log(){},warn(){},error(){}}});
 vm.runInContext(fs.readFileSync(QR,'utf8'),ctx,{filename:'qrcode-generator.js'});
 // Dates on the slip read in Eastern time, like the computers in the packing room.
 vm.runInContext("(function(){var f=Date.prototype.toLocaleDateString,g=Date.prototype.toLocaleString;Date.prototype.toLocaleDateString=function(l,o){return f.call(this,l,Object.assign({timeZone:'America/New_York'},o||{}))};Date.prototype.toLocaleString=function(l,o){return g.call(this,l,Object.assign({timeZone:'America/New_York'},o||{}))}})();var byId={},zaderLive=false;",ctx);
 vm.runInContext([...VARS.map(v=>grabVar(html,v)),...FUNCS.map(n=>grab(html,n))].join('\n'),ctx,{filename:'packing.html (slip)'});
 cache={mtime:st.mtimeMs,ctx};return cache}
// order: a store order as /admin/data has it; products: the store's products (for kits and bundles).
// boxOrders: the orders that go in this order's box (one box, one slip): their products are listed on this slip.
function render(order,{products=[],zaderLive=false,boxOrders=[],livePrizes=[]}={}){const {ctx}=load();
 // Live giveaway prizes (13 Dec 2026) that were never added to the order: listed on the slip as their own free line.
 if(order&&livePrizes.length)order=withLivePrizes(order,livePrizes);
 if(order&&boxOrders.length)order={...order,box_items:boxOrders.flatMap(b=>b.items||[]),box_gp:boxOrders.flatMap(b=>b.giveaway_prizes||[]),box_ids:[order.id,...boxOrders.map(b=>b.id)]};
 // The print feed hands over the order as stored, without the mystery gift code that /admin/data adds, so auto-printed
 // slips lost the OPEN YOUR MYSTERY GIFT ticket (Jonah, 8 Dec 2026). Add the order's own code here.
 if(order&&!order.unbox_key){const k=require('./unbox.cjs').key(order);if(k)order={...order,unbox_key:k}}
 ctx.__o=order;ctx.__p=products;ctx.__z=!!zaderLive;
 return vm.runInContext('byId={};__p.forEach(function(p){byId[p.id]=p});zaderLive=__z;slipHTML([__o])',ctx,{timeout:2000})}
function withLivePrizes(o,wins){const have=new Set([...(o.giveaway_prizes||[]),...(o.box_gp||[])].map(g=>String(g.name||'').toLowerCase()));const add=wins.filter(w=>!w.credit&&w.name&&!have.has(w.name.toLowerCase()));if(!add.length)return o;
 const lines=add.map(w=>({id:-Number(w.n||1),name:w.name,quantity:1,price:0,amount:0,live_prize:true}));return{...o,items:[...(o.items||[]),...lines],giveaway_prizes:[...(o.giveaway_prizes||[]),...lines.map(l=>({id:l.id,name:l.name,quantity:1,live:true}))]}}
module.exports={render,withLivePrizes,_load:load};
