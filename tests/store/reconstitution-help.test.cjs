'use strict';
// Reconstitution help (Jonah, 10 Dec 2026: "if they need reconstitution help they can go to pepguide.me or join the Skool
// community"). Both customer bots (website chat and the buyer email replies) point there and still give no amounts or steps.
const {test}=require('node:test'),assert=require('node:assert/strict');
process.env.STORE_LOCAL='1';
const cb=require('../../netlify/functions/lib/chatbot.cjs'),inbox=require('../../netlify/functions/lib/inbox-replies.cjs');
test('the store facts both bots read carry the guide link and the Skool link',()=>{
 const f=cb.facts({shipping_cents:1500,free_shipping_cents:25000,payment_links:{zelle:'x'}},Math.floor(Date.now()/1000));
 assert.match(f,/Reconstitution help[^\n]*https:\/\/pepguide\.me\/reconstitution/);assert.match(f,/we don't give amounts or steps ourselves/);assert.match(f,/https:\/\/www\.skool\.com\/glow-lab-inner-circle-2611/)});
test('website chat: points to pepguide.me and Skool, keeps the no-amounts rule, and knows pepguide.me is ours',()=>{
 assert.match(cb.RULES,/Reconstitution help[\s\S]*pepguide\.me\/reconstitution[\s\S]*Skool community/);assert.match(cb.RULES,/don't give amounts or steps yourself/);assert.match(cb.RULES,/our own free reference \(sponsored by Glow Lab\), not another brand/);
 assert.match(cb.RULES,/Never give dosing, amounts to take or inject/,'the research-use rule is unchanged')});
test('email replies: same pointer, answered fully (no hand-off), and the final check keeps it',()=>{
 assert.match(inbox.VOICE,/RECONSTITUTION HELP[\s\S]*pepguide\.me\/reconstitution[\s\S]*Skool community/);assert.match(inbox.VOICE,/This is a full answer: no needs_jonah for it/);assert.match(inbox.VOICE,/reconstitution help \(pepguide\.me\/reconstitution or our Skool community/);
 assert.match(inbox.REVIEW,/Pointing someone who asks about reconstitution to pepguide\.me\/reconstitution[\s\S]*is allowed and correct/);assert.match(inbox.REVIEW,/as long as the draft itself gives no amounts or steps/)});
