'use strict';
const path=require('node:path'),fs=require('node:fs');
let queue=Promise.resolve(), pool, hostedDatabase;
function configureHostedDatabase(factory){hostedDatabase=factory;}
function sqliteDb(){
 if(!process.env.STORE_LOCAL)throw Object.assign(new Error('The store database is not connected. Use the local development command or configure STORE_DATABASE_URL.'),{status:503});
 const {DatabaseSync}=require('node:sqlite');const file=process.env.STORE_SQLITE_PATH||path.resolve('.store-data/store.sqlite');fs.mkdirSync(path.dirname(file),{recursive:true});
 const db=new DatabaseSync(file);db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=10000; CREATE TABLE IF NOT EXISTS glow_store_records(kind TEXT NOT NULL, key TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(kind,key));');return db;
}
async function transaction(work){
 if(process.env.STORE_DATABASE_URL || !process.env.STORE_LOCAL){
  if(!pool){
   if(process.env.STORE_DATABASE_URL){const {Pool}=require('pg');pool=new Pool({connectionString:process.env.STORE_DATABASE_URL,max:3,connectionTimeoutMillis:10000,idleTimeoutMillis:10000});}
   else{if(!hostedDatabase)throw Object.assign(new Error('Hosted database adapter is not configured.'),{status:503});pool=hostedDatabase().pool;}
  }
  const c=await pool.connect();
  try{await c.query('BEGIN');await c.query('SET LOCAL statement_timeout=15000');await c.query('SELECT pg_advisory_xact_lock(70619026)');
   const s=remoteStore(c);const result=await work(s);await c.query('COMMIT');return result;
  }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
 }
 const run=queue.then(async()=>{const db=sqliteDb();try{db.exec('BEGIN IMMEDIATE');const result=await work(localStore(db));db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}finally{db.close()}});
 queue=run.catch(()=>{});return run;
}
// Read-only lists for the hot polling paths (Packing Check / Management data, Order Bell).
// Payment screenshots are stored inside each order record (o.receipt, base64), which made every full
// order list tens of MB and pushed the database past its bandwidth quota (locked 26 Oct 2026, 10:14 PM ET).
// listLite leaves the image in the database and sends receipt:true instead, so has_receipt still works.
// Never save a record that came from listLite: it would replace the stored image with `true`.
const LITE_SQL="SELECT CASE WHEN length(payload::jsonb->>'receipt')>0 THEN ((payload::jsonb - 'receipt') || '{\"receipt\":true}'::jsonb)::text ELSE payload END AS payload FROM glow_store_records WHERE kind=$1 ORDER BY key";
function liteRecord(o){if(o&&typeof o==='object'&&o.receipt)o.receipt=true;return o}
function localStore(db){return{
 // Read only the signed-in customer's orders. Never write these projections back.
 recapVerified:async()=>db.prepare("SELECT key AS id FROM glow_store_records WHERE kind='customers' AND json_type(payload,'$.verified')='true' AND key=json_extract(payload,'$.id')").all().map(row=>row.id),
 recapLedger:async id=>db.prepare("SELECT json_extract(payload,'$.customer_id') AS customer_id,json_extract(payload,'$.kind') AS kind,json_extract(payload,'$.points') AS points,json_extract(payload,'$.level_points') AS level_points,json_extract(payload,'$.created') AS created FROM glow_store_records WHERE kind='rewards_ledger' AND (? IS NULL OR json_extract(payload,'$.customer_id')=?)").all(id,id),
 recapOrders:async id=>db.prepare("SELECT json_remove(payload, '$.receipt') AS payload FROM glow_store_records WHERE kind='orders' AND json_extract(payload, '$.customer_id')=?").all(id).map(r=>JSON.parse(r.payload)),
 get:async(kind,key)=>{const r=db.prepare('SELECT payload FROM glow_store_records WHERE kind=? AND key=?').get(kind,String(key));return r?JSON.parse(r.payload):null},
 list:async kind=>db.prepare('SELECT payload FROM glow_store_records WHERE kind=? ORDER BY key').all(kind).map(r=>JSON.parse(r.payload)),
 listLite:async kind=>db.prepare('SELECT payload FROM glow_store_records WHERE kind=? ORDER BY key').all(kind).map(r=>liteRecord(JSON.parse(r.payload))),
 put:async(kind,key,value)=>db.prepare('INSERT INTO glow_store_records(kind,key,payload) VALUES(?,?,?) ON CONFLICT(kind,key) DO UPDATE SET payload=excluded.payload').run(kind,String(key),JSON.stringify(value)),
 remove:async(kind,key)=>db.prepare('DELETE FROM glow_store_records WHERE kind=? AND key=?').run(kind,String(key))
}}
function remoteStore(c){return{
 // Parameterized, account-scoped read. Strip payment images before transport. The plain text check runs first, so only
 // this customer's orders are parsed (parsing every order means unpacking every payment screenshot).
 recapVerified:async()=>(await c.query("SELECT key AS id FROM glow_store_records WHERE kind='customers' AND payload::jsonb->'verified'='true'::jsonb AND key=(payload::jsonb->>'id')")).rows.map(row=>row.id),
 recapLedger:async id=>(await c.query("SELECT payload::jsonb->>'customer_id' AS customer_id,payload::jsonb->>'kind' AS kind,payload::jsonb->'points' AS points,payload::jsonb->'level_points' AS level_points,payload::jsonb->'created' AS created FROM glow_store_records WHERE kind='rewards_ledger' AND ($1::text IS NULL OR payload::jsonb->>'customer_id'=$1)",[id])).rows,
 recapOrders:async id=>(await c.query("SELECT (payload::jsonb - 'receipt')::text AS payload FROM glow_store_records WHERE kind='orders' AND CASE WHEN strpos(payload,$1)>0 THEN payload::jsonb->>'customer_id'=$1 ELSE false END",[id])).rows.map(r=>JSON.parse(r.payload)),
 get:async(kind,key)=>{const r=await c.query('SELECT payload FROM glow_store_records WHERE kind=$1 AND key=$2',[kind,String(key)]);return r.rows.length?JSON.parse(r.rows[0].payload):null},
 list:async kind=>(await c.query('SELECT payload FROM glow_store_records WHERE kind=$1 ORDER BY key',[kind])).rows.map(r=>JSON.parse(r.payload)),
 listLite:async kind=>(await c.query(LITE_SQL,[kind])).rows.map(r=>JSON.parse(r.payload)),
 put:async(kind,key,value)=>c.query('INSERT INTO glow_store_records(kind,key,payload) VALUES($1,$2,$3) ON CONFLICT(kind,key) DO UPDATE SET payload=excluded.payload',[kind,String(key),JSON.stringify(value)]),
 remove:async(kind,key)=>c.query('DELETE FROM glow_store_records WHERE kind=$1 AND key=$2',[kind,String(key)])
}}
module.exports={transaction,configureHostedDatabase};
