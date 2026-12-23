'use strict';
// 23 Dec 2026: a note typed onto the end of a line swallowed the statements after it, so
// `soCount` was never declared, `renderAdmin()` threw, and `loadAdmin()`'s catch sent Jonah
// back to the sign-in page with the right password. The store looked like it would not let
// him in. Same mistake as supply-sites.cjs the day before, so it is a test now.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const dir=path.join(__dirname,'../../store-next');
const files=fs.readdirSync(dir).filter(f=>f.endsWith('.js'));

test('no note on the end of a line hides code behind it',()=>{
 const bad=[];
 for(const f of files){
  fs.readFileSync(path.join(dir,f),'utf8').split('\n').forEach((line,i)=>{
   // Only plain line comments: skip anything that looks like a URL, a regex or a string.
   const m=line.match(/(^|[;}\s])\/\/(?!\/)([^\n]*)$/);if(!m)return;
   const before=line.slice(0,m.index);
   if((before.match(/'/g)||[]).length%2 || (before.match(/"/g)||[]).length%2 || (before.match(/`/g)||[]).length%2)return;
   if(/\b(let|const|var|function|class)\s+[A-Za-z_$][\w$]*\s*(=|\(|\{|,|;)/.test(m[2]))bad.push(f+':'+(i+1)+' → '+m[2].trim().slice(0,90));
  });
 }
 assert.deepEqual(bad,[],'a declaration is sitting inside a // note:\n'+bad.join('\n'));
});

test('the supplier-orders button still has its counter declared',()=>{
 const app=fs.readFileSync(path.join(dir,'app.js'),'utf8');
 for(const name of ['soCount','soData','soSite'])
  assert.match(app,new RegExp('(^|\\n)\\s*(let|var|const)[^\\n/]*\\b'+name+'\\b'),name+' must be declared on a line of its own');
});
