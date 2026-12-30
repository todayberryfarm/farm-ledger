import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {normalizeRow,makeRecord,fetchGarak} from './core.mjs';
const require=createRequire(import.meta.url),C=require('../delivery-core.js');
const date='2026-12-29',corp='11000101';
const row=(i,grade='특(1등)',unit='2kg',qty='2',price='40000',variety='금실')=>({ROWNO:String(i),ADJ_DT:'20261229',CORP_NM:'서울청과',PUMMOK:'딸기',PUMJONG:variety,DDD:grade,UUN:unit,QTY:qty,PPRICE:price});
test('exactly matches original ledger statistical calculations',async()=>{
 const input=[row(1),row(2,'특','1kg','1','25000'),row(3,'상','.5kg','3','8000'),row(4,'특','1kg','2','20000'),row(5,'특','2kg','4','100000'),row(6,'특','2kg','2','40000'),row(7,'특','2kg','100','1','설향')];
 const normalized=input.map((x,i)=>normalizeRow(x,corp,date,i+1)).filter(Boolean),actual=await makeRecord(normalized,corp,date);
 const original=C.parseAuctionRows([['법인','품목','품종','단위','등급','수량','경매가격','경매일'],...input.map(x=>[x.CORP_NM,x.PUMMOK,x.PUMJONG,x.UUN.startsWith('.')?'0'+x.UUN:x.UUN,x.DDD,x.QTY,x.PPRICE,date])],date)[0];
 assert.deepEqual(actual.all,original.all);assert.deepEqual(actual.special,original.special);assert(C.checkSnapshot(actual));
 assert.equal((await makeRecord([...normalized].reverse(),corp,date)).fingerprint,actual.fingerprint);
});
test('strict dates, corporation, sequence, prices and units',()=>{
 for(const delta of [{ROWNO:'2'},{ADJ_DT:'20261230'},{CORP_NM:'중앙청과'},{PPRICE:'0'},{UUN:'상자'},{QTY:'-1'}])assert.throws(()=>normalizeRow({...row(1),...delta},corp,date,1));
});
test('pagination ends and no-data does not produce a record',async()=>{
 const creds={id:'dummy',password:'dummy'},pages=[[row(1),row(2,'상')],[]];let calls=0;
 const good=await fetchGarak(corp,date,creds,Date.now()+5000,async()=>JSON.stringify({resultData:pages[calls++]}));assert.equal(good.sourceCount,2);assert.equal(good.record.special.rowCount,1);assert.equal(calls,2);
 assert.equal((await fetchGarak(corp,date,creds,Date.now()+5000,async()=>JSON.stringify({resultData:[]}))).record,null);
 let n=0;await assert.rejects(fetchGarak(corp,date,creds,Date.now()+5000,async()=>JSON.stringify({resultData:[row(++n)]})),/short_page_continued/);
});
