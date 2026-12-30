'use strict';
const assert=require('node:assert/strict');
const {webcrypto}=require('node:crypto');
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const A=require('./auction-auto-validation.js');
const R=require('./auction-collector-reconciliation.js');
const date='2026-12-30',raw=[
 {date,corp:'서울청과',item:'딸기',variety:'금실',unit:'2kg',grade:'특(1등)',qty:2,price:40000},
 {date,corp:'서울청과',item:'딸기',variety:'금실',unit:'1kg',grade:'상',qty:1,price:15000},
 {date,corp:'중앙청과',item:'딸기',variety:'금실',unit:'1kg',grade:'특',qty:3,price:20000}
];
const copy=x=>JSON.parse(JSON.stringify(x));
const snap=(corp,all,special,day=date)=>({trade_date:day,corp_code:corp,source:'garak',summary:{date:day,corp,source:'garak',status:'ok',auction_only:{all,special}}});
const s=[snap('11000101',{kg:5,amount:95000,rows:2},{kg:4,amount:80000,rows:1}),snap('11000103',{kg:3,amount:60000,rows:1},{kg:3,amount:60000,rows:1})];
(async()=>{
 const empty=new Map(),review=R.reconcileCollector(s,date,empty);
 assert(review.every(r=>r.status==='pending_raw_verification'&&!r.writeAllowed));
 const proposals=await R.prepareVerifiedCollectorImports(s,date,raw,empty);
 assert.equal(proposals.length,2);
 assert.equal(proposals[0].record.special.min,20000);
 assert.equal(proposals[0].record.special.rowCount,1);
 const existing=new Map(proposals.map(p=>[p.key,p.record]));
 const before=JSON.stringify([...existing]);
 assert(R.reconcileCollector(s,date,existing).every(r=>r.status==='aggregate_match_keep_existing'&&!r.writeAllowed));
 const mismatch=copy(s);mismatch[0].summary.auction_only.all.amount+=1000;
 assert.equal(R.reconcileCollector(mismatch,date,existing)[0].status,'aggregate_conflict_keep_existing');
 assert.equal(R.reconcileCollector(mismatch,date,existing)[0].differences.all.amount,1000);
 assert.equal(JSON.stringify([...existing]),before);
 await assert.rejects(R.prepareVerifiedCollectorImports(s,date,raw,existing),/not a complete new date/);
 await assert.rejects(R.prepareVerifiedCollectorImports(mismatch,date,raw,empty),/totals differ/);
 assert.equal(R.reconcileCollector(s.slice(0,1),date,empty)[1].status,'pending_missing_corporation');
 const no=copy(s);no[1].summary.status='no_data';no[1].summary.auction_only={all:{kg:0,amount:0,rows:0},special:{kg:0,amount:0,rows:0}};
 assert.equal(R.reconcileCollector(no,date,empty)[1].status,'pending_no_data');
 await assert.rejects(R.prepareVerifiedCollectorImports(no,date,raw,empty),/not a complete new date/);
 const deleted=new Map([[proposals[0].key,{deleted:true}]]);
 assert.equal(R.reconcileCollector(s,date,deleted)[0].status,'protected_deleted');
 const old=s.map(x=>snap(x.corp_code,x.summary.auction_only.all,x.summary.auction_only.special,'2026-12-29'));
 assert(R.reconcileCollector(old,'2026-12-29',empty).every(r=>r.status==='protected_historical'));
 assert.throws(()=>R.reconcileCollector([s[0],s[0]],date,empty),/duplicate/);
 assert.throws(()=>R.reconcileCollector(s,'2026-12-29',empty),/mixed dates/);
 assert.throws(()=>R.reconcileCollector(s,date,null),/existing ledger/);
 console.log('PASS: aggregate match/conflict, complete raw-row validation, missing/no data, deleted/historical protection, mixed date/duplicate rejection, no mutation');
})().catch(e=>{console.error(e);process.exitCode=1});
