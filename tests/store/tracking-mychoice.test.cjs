'use strict';
// A UPS My Choice request before UPS has the box is not a scan (Maria Coronado, 13 Dec 2026).
const test=require('node:test'),assert=require('node:assert/strict');
const shippo=require('../../netlify/functions/lib/shippo.cjs');
test('"Hold at UPS Access Point Requested" (TRANSIT) with no real scan reads as label created, no first scan',async()=>{
 const body={tracking_status:{status:'TRANSIT',substatus:{code:'delivery_rescheduled'},status_details:'Hold at UPS Access Point™ Requested',status_date:'2026-12-13T18:15:12Z'},
  tracking_history:[{status:'PRE_TRANSIT',status_details:'Shipper created a label, UPS has not received the package yet.',status_date:'2026-12-13T17:25:00Z'},{status:'TRANSIT',status_details:'Hold at UPS Access Point™ Requested',status_date:'2026-12-13T18:15:12Z'}]};
 const old=global.fetch;process.env.SHIPPO_API_TOKEN=process.env.SHIPPO_API_TOKEN||'shippo_test_x';global.fetch=async()=>({ok:true,status:200,json:async()=>body,text:async()=>JSON.stringify(body)});
 try{const t=await shippo.track('ups','1Z3G52C30224663810');assert.equal(t.state,'pre_transit');assert.equal(t.first_scan_at,null);
  body.tracking_history.push({status:'TRANSIT',status_details:'Origin Scan',status_date:'2026-12-14T01:00:00Z'});const u=await shippo.track('ups','1Z3G52C30224663810');assert.equal(u.state,'in_transit');assert.ok(u.first_scan_at>0)}
 finally{global.fetch=old}});
