'use strict';
// Mixing questions (Jonah, 31 Dec 2026, after the FDA letters to Void Research and Amino Club): neither bot, nor any guide page, sends
// anyone to a mixing guide or a community for mixing help any more. They still give no amounts or steps.
const {test}=require('node:test'),assert=require('node:assert/strict'),{execSync}=require('node:child_process'),path=require('node:path'),fs=require('node:fs');
process.env.STORE_LOCAL='1';
const cb=require('../../netlify/functions/lib/chatbot.cjs'),inbox=require('../../netlify/functions/lib/inbox-replies.cjs'),root=path.resolve(__dirname,'../..');
test('both bots say no to mixing questions and name no guide',()=>{
 const f=cb.facts({shipping_cents:1500,free_shipping_cents:25000,payment_links:{zelle:'x'}},Math.floor(Date.now()/1000));
 for(const t of [f,cb.RULES,inbox.VOICE])assert.doesNotMatch(t,/pepguide/i);
 assert.match(f,/we can't help with mixing, amounts or use/);assert.match(f,/https:\/\/www\.skool\.com\/glow-lab-inner-circle-2611/,'the community itself is still there to join');
 for(const t of [cb.RULES,inbox.VOICE]){assert.match(t,/we can't help with mixing, amounts or use/);assert.match(t,/Do NOT send them to any guide, website, calculator, video or community/);assert.match(t,/question for their doctor/)}
 assert.match(cb.RULES,/Never give dosing, amounts to take or inject/)});
test('the final check on each email takes such a pointer out',()=>assert.match(inbox.REVIEW,/Remove any link or pointer to a mixing, reconstitution or dosing guide/));
test('no page or script of the store links to the guide',()=>{
 const hits=execSync("grep -rlI 'pepguide' --include=*.html --include=*.js --include=*.cjs --include=*.mjs --include=*.txt . --exclude-dir=node_modules --exclude-dir=tests --exclude-dir=.git || true",{cwd:root}).toString().trim().split('\n').filter(Boolean).map(x=>x.replace('./',''));
 assert.deepEqual(hits,['netlify/functions/lib/inbox-replies.cjs'],'only the check that removes it may name it')});
