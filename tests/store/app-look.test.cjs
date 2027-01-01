"use strict";
// The Glow Lab app's look (Jonah, 25 Dec 2026: ChatGPT's design over the store's own systems).
const {test} = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const root = path.join(__dirname, '../..'), app = fs.readFileSync(path.join(root, 'store-next/app.js'), 'utf8'), css = fs.readFileSync(path.join(root, 'store-next/styles.css'), 'utf8');
const look = css.slice(css.indexOf("/* ===== The Glow Lab app's look"));
test('only the Glow Lab app gets it: never the website, never the Zader app', () => {
  assert.ok(app.includes('const AG=STORE_APP&&!ZADER_SITE;')); assert.ok(look.length > 5000);
  // Every rule is scoped: it starts at html.ag / .ag, or uses an ag- class that only the app's screens print.
  const body = look.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@keyframes \w+\{(?:[^{}]*\{[^{}]*\})*\}/g, '').replace(/@media \(display-mode:standalone\)\{@view-transition\{navigation:auto\}\}/, '');
  for (const m of body.matchAll(/([^{}]+)\{[^{}]*\}/g)) for (const s of m[1].replace(/^[\s\S]*@(?:media|container)[^{]*$/, '').split(/,(?![^(]*\))/)) { const q = s.trim(); if (q && !q.startsWith('@') && !q.startsWith('::view-transition')) assert.match(q, /ag\b|\.ag|ag-/, q); }
});
test('nothing from the sample came along: no practice orders, sample customer or preview switches', () => {
  assert.doesNotMatch(app, /practice order|Preview settings|Play delivery|glow-lab-daylight|Pedido de prueba sin/i);
  for (const f of ['header.webp', 'mark.webp']) assert.ok(fs.existsSync(path.join(root, 'img/app', f)), f);
});
test('the app keeps the store’s own doors: bag math, reorder, order page, gift card, sign out', () => {
  for (const s of ['async function agPut(id,qty)', 'await calculateForCart()', 'data-action="buy-again"', 'data-action="acct-reorder"', 'data-action="account-order"', 'id="gift-redeem"', "'customer-logout'", 'id="subscriptions"', 'id="glow-card"', 'id="sk-member"', 'id="acct-orders"']) assert.ok(app.includes(s), s);
});

test('Year in Glow closed at midnight Eastern going into 2027: the card, the invitation and the story are behind the date',()=>{
 const y=require('node:fs').readFileSync(require('node:path').join(__dirname,'../../store-next/year-in-glow.js'),'utf8'),gate=y.indexOf("if(Date.now()>=Date.parse('2027-01-01T00:00:00-05:00')){");
 require('node:assert/strict').ok(gate>0);for(const f of ['async function start(','function door(','function premiere(','function refresh('])require('node:assert/strict').ok(y.indexOf(f)>gate,f)});

test('The app paints plain buttons ink without touching buttons that have their own design',()=>{
 const c=require('node:fs').readFileSync(require('node:path').join(__dirname,'../../store-next/styles.css'),'utf8');
 require('node:assert/strict').ok(c.includes('button:where(.ag main button:not('));require('node:assert/strict').ok(!/(^|,)\.ag main button:not\(/m.test(c))});

test('The app opens in the same room as the website: the boutique and the gold bee, on the home and the welcome screen',()=>{
 const fs=require('node:fs'),path=require('node:path'),A=require('node:assert/strict'),rd=f=>fs.readFileSync(path.join(__dirname,'../../',f),'utf8'),c=rd('store-next/styles.css'),j=rd('store-next/app.js');
 A.match(c,/\.ag-hero\{[^}]*glow-boutique\.webp/);A.match(c,/\.ag \.op\{[^}]*glow-boutique\.webp/);A.equal(j.split('ag-hero">${agBee}').length,3);
 for(const f of ['img/glow-boutique.webp','img/glow-bee.webp'])A.ok(fs.existsSync(path.join(__dirname,'../../',f)),f)});
