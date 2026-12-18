'use strict';
// Tapping a vial keeps the screen where it is (Jonah, 18 Dec 2026: "the screen goes back up or pulls up when clicking a
// peptide" in the packing area). Only scans/keys jump to the next vial; a tap moves at most to bring it up from the bottom.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const html=fs.readFileSync(__dirname+'/../../store-next/packing.html','utf8');
test('a tap is remembered and markTarget only follows scans, not taps',()=>{
 assert.ok(html.includes("freezeNow();lastTap={o:o.id,at:Date.now()};"),'the vial tap records itself');
 assert.ok(html.includes("if(!tapped)b.scrollIntoView({behavior:'smooth',block:'center'});"),'centering only without a tap');
 assert.ok(html.includes("block:'nearest'"),'after a tap: nearest, same box only');
});
