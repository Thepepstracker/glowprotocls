'use strict';
// Level-only staff change (13 Dec 2026): lowers the points that count toward a Glow level, spendable balance unchanged.
const test=require('node:test'),assert=require('node:assert/strict');
const L=require('../../netlify/functions/lib/glow-levels.cjs');
test('level_adjustment counts toward the level by level_points, never by points',()=>{
 const e={kind:'level_adjustment',points:0,level_points:-1278};assert.equal(L.countsToLevel(e),true);assert.equal(L.levelPoints(e),-1278);
 assert.equal(L.levelPoints({kind:'earned',points:50}),50);
 const ledger=[{kind:'earned',points:5306},{kind:'signup_bonus',points:100},{kind:'redeemed',points:-4940},e];
 assert.equal(ledger.filter(L.countsToLevel).reduce((n,x)=>n+L.levelPoints(x),0),4128);assert.equal(L.tierFor(4128).id,'purple');
 assert.equal(ledger.reduce((n,x)=>n+(x.points||0),0),466,'the spendable sum is untouched by the level change');
});
