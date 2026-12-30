/* node auction-auto-validation.test.js */
'use strict';
const assert=require('node:assert/strict');
const {webcrypto}=require('node:crypto');
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const A=require('./auction-auto-validation.js');
const date='2026-12-30';
const rows=[
 {date,corp:'서울청과',item:'딸기',variety:'금실',unit:'2kg',grade:'특',qty:2,price:40000},
 {date,corp:'서울청과',item:'딸기',variety:'금실',unit:'1kg',grade:'특',qty:1,price:25000},
 {date,corp:'중앙청과',item:'딸기',variety:'금실',unit:'2kg',grade:'특',qty:3,price:38000},
 {date,corp:'중앙청과',item:'딸기',variety:'금실',unit:'1kg',grade:'상',qty:1,price:18000},
 {date,corp:'서울청과',item:'딸기',variety:'설향',unit:'1kg',grade:'특',qty:10,price:20000}
];
(async()=>{
 const p=await A.prepareImports(rows,date,new Map());
 assert.equal(p.length,2);assert.equal(p[0].action,'new');assert.equal(p[1].action,'new');
 assert.equal(p[0].record.all.kg,5);assert.equal(p[0].record.all.amount,105000);
 assert.equal(p[0].record.special.kg,5);
 assert.equal(p[1].record.all.kg,7);assert.equal(p[1].record.all.amount,132000);
 assert.equal(p[1].record.special.kg,6);
 const existing=new Map(p.map(x=>[x.key,x.record]));
 assert((await A.prepareImports(rows,date,existing)).every(x=>x.action==='unchanged'));
 existing.get(p[0].key).fingerprint='different';
 assert((await A.prepareImports(rows,date,existing)).some(x=>x.action==='blocked_conflict'));
 existing.get(p[0].key).deleted=true;
 assert((await A.prepareImports(rows,date,existing)).some(x=>x.action==='blocked_deleted'));
 await assert.rejects(()=>A.prepareImports(rows,'2026-12-29'),/2026-12-29 이전/);
 await assert.rejects(()=>A.prepareImports(rows.slice(0,2),date),/모두 확인되지/);
 await assert.rejects(()=>A.prepareImports([{...rows[0],date:'2026-12-29'},...rows.slice(1)],date),/다른 경매일/);
 await assert.rejects(()=>A.prepareImports([{...rows[0],qty:-2},...rows.slice(1)],date),/수량/);
 await assert.rejects(()=>A.prepareImports([{...rows[0],price:null},...rows.slice(1)],date),/필수/);
 console.log('PASS | 신규 2건, 금실 가중평균, 중복 건너뜀, 충돌 차단, 삭제 복구 금지, 과거일자 보호, 필드 검증');
})().catch(e=>{console.error(e);process.exitCode=1});
