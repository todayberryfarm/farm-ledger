/* 오늘땄데이딸기농장 | 가락시장 금실 경매 자동화 사전검증
 * 실제 API 승인·응답 필드 검증 전까지 원장에 쓰지 않습니다.
 * 기존 delivery-core.js의 수량가중 평균/등급 해석 재사용.
 */
(function(root){
'use strict';
const C=typeof module!=='undefined'&&module.exports?require('./delivery-core.js'):root.FarmSalesCore;
const CUTOVER='2026-12-30';
const REQUIRED=['date','corp','item','variety','unit','grade','qty','price'];
const CORPS=['seoul','central'];
function validateApiRows(rows,date){
 if(!Array.isArray(rows)||!rows.length)throw Error('경매 API 결과가 비었어요. 자료 없음과 요청 실패를 구분해 주세요.');
 if(!C.validDate(date)||!C.seasonContains(date)||date<CUTOVER)throw Error('2026-12-29 이전 기존 경매 자료는 자동 등록하지 않습니다.');
 const table=[['법인','품목','품종','단위','등급','수량','경매가격','경매일']];
 for(let n=0;n<rows.length;n++){
  const v=rows[n];
  if(!v||typeof v!=='object'||REQUIRED.some(k=>v[k]===undefined||v[k]===null||String(v[k]).trim()===''))throw Error((n+1)+'번째 경매 행에 필수 항목이 누락됐어요. 자동 등록을 중단합니다.');
  if(v.date!==date)throw Error('다른 경매일 자료가 섞였어요. 자동 등록을 중단합니다.');
  if(typeof v.corp!=='string'||typeof v.variety!=='string'||typeof v.grade!=='string')throw Error('경매 행 문자열 필드 검증 실패');
  if(!Number.isFinite(Number(v.qty))||Number(v.qty)<=0||!Number.isFinite(Number(v.price))||Number(v.price)<0)throw Error('수량 또는 경락가격 형식 오류');
  table.push([v.corp,v.item,v.variety,v.unit,v.grade,v.qty,v.price,v.date]);
 }
 const groups=C.parseAuctionRows(table,date);
 if(groups.length!==2||CORPS.some(c=>!groups.some(g=>g.corp===c&&g.all.kg>0&&g.special.kg>0)))
  throw Error('서울청과·중앙청과 금실 특등급 자료가 모두 확인되지 않아 자동 저장을 보류합니다.');
 return groups;
}
async function prepareImports(rows,date,existing=new Map()){
 if(!(existing instanceof Map))throw Error('기존 경매원장 확인이 필요합니다.');
 const groups=validateApiRows(rows,date),proposals=[];
 for(const group of groups){
  const key='farm-auction-v1-'+date+'-'+group.corp;
  const fingerprint=await C.fingerprint(group.canonical);
  const record={date,corp:group.corp,all:group.all,special:group.special,fingerprint,fileName:'공식 API 자동수집 (검증 대기)',updatedAt:new Date().toISOString()};
  if(!C.checkSnapshot(record))throw Error('경매원장에 맞지 않는 집계값입니다.');
  const old=existing.get(key);
  const action=!old?'new':old.deleted?'blocked_deleted':old.fingerprint===fingerprint?'unchanged':'blocked_conflict';
  proposals.push({key,action,record});
 }
 return proposals;
}
const api={CUTOVER,REQUIRED,validateApiRows,prepareImports};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.FarmAuctionAutoValidation=api;
})(globalThis);
