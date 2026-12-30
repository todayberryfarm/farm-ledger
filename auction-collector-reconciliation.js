/* Read-only reconciliation between the test collector and legacy auction ledger.
 * No network or storage writes. A matching aggregate is not proof of row identity. */
'use strict';
const C=require('./delivery-core.js');
const A=require('./auction-auto-validation.js');
const CORPS={seoul:'11000101',central:'11000103'};
const groups=['all','special'];
function grams(kg){
 const g=Math.round(kg*1000);
 if(typeof kg!=='number'||!Number.isFinite(kg)||kg<0||!Number.isSafeInteger(g)||Math.abs(kg*1000-g)>1e-5)throw Error('invalid kg');
 return g;
}
function metric(v,rowField){
 if(!v||!Number.isSafeInteger(v.amount)||v.amount<0||!Number.isSafeInteger(v[rowField])||v[rowField]<0)throw Error('invalid trade totals');
 const g=grams(v.kg),rows=v[rowField];
 if((rows===0)!==(g===0)||(!rows&&v.amount!==0))throw Error('inconsistent trade totals');
 return {grams:g,amount:v.amount,rows};
}
function pair(v,rowField){
 const all=metric(v?.all,rowField),special=metric(v?.special,rowField);
 if(special.grams>all.grams||special.amount>all.amount||special.rows>all.rows)throw Error('invalid grade totals');
 return {all,special};
}
function diff(current,reference){
 return {kg:(current.grams-reference.grams)/1000,amount:current.amount-reference.amount,rows:current.rows-reference.rows};
}
const equal=d=>d.kg===0&&d.amount===0&&d.rows===0;
function collectorByCorp(snapshots,date){
 if(!C.seasonContains(date)||!Array.isArray(snapshots))throw Error('invalid date or snapshots');
 const found=new Map();
 for(const s of snapshots){
  if(s?.source!=='garak'||s.trade_date!==date||s.summary?.date!==date||s.summary?.source!=='garak'||s.summary?.corp!==s.corp_code)throw Error('mixed dates or source');
  const corp=Object.keys(CORPS).find(k=>CORPS[k]===s.corp_code);
  if(!corp||found.has(corp))throw Error('unknown or duplicate corporation');
  if(!['ok','no_data'].includes(s.summary.status))throw Error('unconfirmed source status');
  const counts=pair(s.summary.auction_only,'rows');
  if((s.summary.status==='ok')!==(counts.all.rows>0))throw Error('inconsistent source status');
  found.set(corp,{counts,status:s.summary.status});
 }
 return found;
}
function reconcileCollector(snapshots,date,existing){
 if(!(existing instanceof Map))throw Error('existing ledger is required');
 const byCorp=collectorByCorp(snapshots,date);
 return Object.keys(CORPS).map(corp=>{
  const key='farm-auction-v1-'+date+'-'+corp;
  const prev=existing.get(key),current=byCorp.get(corp);
  const base={key,date,corp,writeAllowed:false};
  if(prev?.deleted)return {...base,status:'protected_deleted'};
  if(!current)return {...base,status:'pending_missing_corporation'};
  if(current.status==='no_data')return {...base,status:'pending_no_data'};
  if(!current.counts.special.rows)return {...base,status:'pending_no_special'};
  if(!prev)return {...base,status:date<A.CUTOVER?'protected_historical':'pending_raw_verification'};
  if(prev.date!==date||prev.corp!==corp||!C.checkSnapshot(prev))throw Error('invalid existing ledger record');
  const ref=pair(prev,'rowCount');
  const differences=Object.fromEntries(groups.map(g=>[g,diff(current.counts[g],ref[g])]));
  return {...base,status:Object.values(differences).every(equal)?'aggregate_match_keep_existing':'aggregate_conflict_keep_existing',differences};
 });
}
// A new date is only a candidate after full transaction-row stats agree exactly
// with the collector totals for both corporations. Caller must still use an atomic
// insert-only transaction and recheck that neither key exists. This function writes nothing.
async function prepareVerifiedCollectorImports(snapshots,date,rawRows,existing){
 const audit=reconcileCollector(snapshots,date,existing);
 if(audit.some(r=>r.status!=='pending_raw_verification'))throw Error('not a complete new date; keep all existing records');
 const totals=collectorByCorp(snapshots,date);
 const proposed=await A.prepareImports(rawRows,date,existing);
 for(const p of proposed){
  const calc=pair(p.record,'rowCount'),observed=totals.get(p.record.corp).counts;
  if(p.action!=='new'||!groups.every(g=>equal(diff(calc[g],observed[g]))))throw Error('collector and transaction-row totals differ');
 }
 return proposed;
}
module.exports={reconcileCollector,prepareVerifiedCollectorImports};
