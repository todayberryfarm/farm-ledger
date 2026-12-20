/* 오늘땄데이딸기농장 - pure calculation and restricted .xlsx reader */
(function(root){
'use strict';
const DAY=86400000, DAY_RE=/^\d{4}-\d{2}-\d{2}$/;
const fmtDate=d=>d.toISOString().slice(0,10);
function validDate(s){if(!DAY_RE.test(s||''))return false;const d=new Date(s+'T00:00:00Z');return Number.isFinite(+d)&&fmtDate(d)===s;}
function dateRange(y){return {start:y+'-10-01',end:(Number(y)+1)+'-05-31'};}
function seasonOf(date){return validDate(date)?Number(date.slice(0,4))-(Number(date.slice(5,7))<10?1:0):null;}
function seasonContains(date){if(!validDate(date))return false;let m=Number(date.slice(5,7));return m>=10||m<=5;}
function shiftYear(date,dy){if(!validDate(date))throw Error('날짜가 올바르지 않습니다.');let [y,m,d]=date.split('-').map(Number);y+=dy;d=Math.min(d,new Date(Date.UTC(y,m,0)).getUTCDate());return fmtDate(new Date(Date.UTC(y,m-1,d)));}
function days(a,b){if(!validDate(a)||!validDate(b)||b<a)return [];const n=(+new Date(b)-+new Date(a))/DAY+1;if(n>367)throw Error('조회 기간을 1년 이내로 설정해 주세요.');return Array.from({length:n},(_,i)=>fmtDate(new Date(+new Date(a)+i*DAY)));}
const number=x=>{if(x==null||String(x).trim()==='')return NaN;return Number(String(x).replace(/[,\s]/g,''));};
const money=x=>Math.round(x);
function unitKg(value){const m=String(value||'').trim().match(/^(\d+(?:\.\d+)?)\s*(kg|㎏|g|그램|킬로그램)$/i);if(!m)return NaN;return Number(m[1])*(/^(g|그램)$/i.test(m[2])?.001:1);}
function corporation(s){s=String(s||'').replace(/\s/g,'');if(s.includes('서울청과'))return 'seoul';if(s.includes('중앙청과'))return 'central';return null;}
const isSpecial=g=>/^특(?:\s|\(|$)/.test(String(g||'').trim());
const isGold=s=>/^금실(?:\(딸기\))?$/.test(String(s||'').replace(/\s/g,''));
function excelDate(v){const s=String(v??'').trim();if(/^\d{4}[-./]\d{1,2}[-./]\d{1,2}$/.test(s)){const [y,m,d]=s.split(/[-./]/);const x=y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0');return validDate(x)?x:null;}if(/^\d+(?:\.\d+)?$/.test(s)){const n=Number(s);if(n>=30000&&n<=80000)return fmtDate(new Date(Date.UTC(1899,11,30)+Math.floor(n)*DAY));}return null;}
function headerMap(row){const names=row.map(x=>String(x??'').replace(/\s/g,'').trim());const idx=(...aliases)=>names.findIndex(x=>aliases.includes(x));return {corp:idx('법인','법인명','도매시장법인'),item:idx('품목','품목명'),variety:idx('품종','품종명'),unit:idx('단위','중량','포장단위'),grade:idx('등급','등급명'),qty:idx('수량','거래량'),price:idx('경매가격','경락가격','거래가격'),date:idx('경매일','경매일자','경락일자','거래일','거래일자'),origin:idx('출하지','산지')};}
function parseAuctionRows(rows,manualDate){
 if(!seasonContains(manualDate))throw Error('경매일을 작기(10월~5월) 안에서 선택해 주세요.');
 let hi=-1,h;
 for(let i=0;i<Math.min(rows.length,20);i++){const m=headerMap(rows[i]);if(['corp','variety','unit','grade','qty','price'].every(k=>m[k]>=0)){hi=i;h=m;break;}}
 if(hi<0)throw Error('가락시장 엑셀의 법인·품종·단위·등급·수량·경매가격 열을 찾을 수 없어요.');
 const groups={},out=[];
 for(let i=hi+1;i<rows.length;i++){const r=rows[i];if(!r.some(v=>v!==''&&v!=null))continue;
  const c=corporation(r[h.corp]);if(!c||!isGold(r[h.variety]))continue;
  if(h.item>=0&&String(r[h.item]||'').trim()!=='딸기')continue;
  if(h.date>=0){const d=excelDate(r[h.date]);if(!d||d!==manualDate)throw Error((i+1)+'행의 경매일이 선택일과 다릅니다. 날짜별 파일로 등록해 주세요.');}
  const kg=unitKg(r[h.unit]),qty=number(r[h.qty]),price=number(r[h.price]),grade=String(r[h.grade]??'').trim();
  if(!(Number.isFinite(kg)&&kg>0&&Number.isFinite(qty)&&qty>0&&Number.isFinite(price)&&price>=0&&grade))throw Error((i+1)+'행 금실 거래의 단위·수량·가격·등급을 확인해 주세요.');
  (groups[c]??=[]).push({kg,qty,price,grade,origin:h.origin>=0?String(r[h.origin]??''):''});
 }
 for(const [corp,items] of Object.entries(groups)){
  const canonical=items.map(x=>JSON.stringify([x.kg,x.qty,x.price,x.grade,x.origin])).sort().join('\n');
  out.push({date:manualDate,corp,all:stats(items),special:stats(items.filter(x=>isSpecial(x.grade))),canonical});
 }
 if(!out.length)throw Error('이 파일에서 서울청과·중앙청과의 금실 거래를 찾지 못했어요.');
 return out;
}
function stats(rows){
 let kg=0,amount=0,quantity=0;const vals=[];
 for(const r of rows){kg+=r.kg*r.qty;amount+=r.price*r.qty;quantity+=r.qty;vals.push(r.price/r.kg);}
 vals.sort((a,b)=>a-b);const n=vals.length,median=n?(vals[Math.floor((n-1)/2)]+vals[Math.ceil((n-1)/2)])/2:null;
 const counts=new Map();for(const x of vals)counts.set(x,(counts.get(x)||0)+1);
 let mode=null,best=0;for(const [x,c] of counts)if(c>best){best=c;mode=x;}
 const gm=n&&vals.every(x=>x>0)?Math.exp(vals.reduce((s,x)=>s+Math.log(x),0)/n):null;
 const q1=n?vals[Math.floor((n-1)*.25)]:0,q3=n?vals[Math.floor((n-1)*.75)]:0,iqr=q3-q1;
 return {kg:+kg.toFixed(6),amount:money(amount),quantity,rowCount:n,min:n?vals[0]:null,max:n?vals[n-1]:null,median,mode:n?mode:null,geometric:gm,outliers:n>=4?vals.filter(x=>x<q1-1.5*iqr||x>q3+1.5*iqr).length:0};
}
const avg=s=>s&&s.kg>0?s.amount/s.kg:null;
function combined(parts){return parts.reduce((a,p)=>({kg:a.kg+(p?.kg||0),amount:a.amount+(p?.amount||0),rowCount:a.rowCount+(p?.rowCount||0)}),{kg:0,amount:0,rowCount:0});}
function deliveryTotals(recs){return recs.reduce((a,r)=>{a.kg+=r.lines.reduce((s,l)=>s+l.kg,0);a.amount+=r.total;a[r.paid===true?'received':r.paid===false?'due':'unknown']+=r.total;return a;},{kg:0,amount:0,received:0,due:0,unknown:0});}
function comparison(deliveries,auctions,a,b,customer='all'){
 let dates=days(a,b);const delBy=new Map(),auBy=new Map();
 for(const rec of deliveries){if(rec.deleted||rec.date<a||rec.date>b||(customer!=='all'&&rec.customer!==customer))continue;
   const g=delBy.get(rec.date)||{kg:0,amount:0,unknownKg:0};
   for(const l of rec.lines){if(l.variety==='금실'&&l.grade==='특'){if(l.unit==null){g.unknownKg+=l.kg;}else{g.kg+=l.kg;g.amount+=l.kg*l.unit;}}}
   delBy.set(rec.date,g);
 }
 for(const s of auctions){if(s.deleted||s.date<a||s.date>b)continue;let g=auBy.get(s.date)||{};g[s.corp]=s;auBy.set(s.date,g);}
 return dates.map(date=>{const g=delBy.get(date),as=auBy.get(date)||{},seoul=avg(as.seoul?.special),central=avg(as.central?.special),market=avg(combined([as.seoul?.special,as.central?.special])),allMarket=avg(combined([as.seoul?.all,as.central?.all]));
  // Do not compare a partial delivery price if any same-day comparable line lacks a confirmed unit.
  const delivery=g?.kg&&!g.unknownKg?g.amount/g.kg:null;
  const complete=seoul!==null&&central!==null;
  const comparable=delivery!==null&&market!==null&&complete;
  return {date,seoul,central,market,allMarket,delivery,complete,kg:g?.kg||0,unknownKg:g?.unknownKg||0,diff:comparable?money((delivery-market)*g.kg):null};
 });
}
// Keep stored prices in won/kg, regardless of the package price received.
function unitPricePerKg(quote,basis){
 if((typeof quote!=='string'&&typeof quote!=='number')||String(quote).trim()===''||!['1','2'].includes(String(basis)))return null;
 const n=Number(quote);return Number.isFinite(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER?n/Number(basis):null;
}
function checkRecord(r){
 return r&&typeof r.id==='string'&&r.id.length<=100&&seasonContains(r.date)&&typeof r.customer==='string'&&r.customer.trim().length>0&&r.customer.length<=100&&Array.isArray(r.lines)&&r.lines.length>0&&r.lines.length<=50&&r.lines.every(l=>l&&typeof l.variety==='string'&&l.variety.length<=30&&typeof l.grade==='string'&&l.grade.length<=30&&Number.isFinite(l.kg)&&l.kg>0&&(l.unit==null||Number.isFinite(l.unit)&&l.unit>=0))&&Number.isSafeInteger(r.total)&&r.total>=0&&(r.paid===true||r.paid===false||r.paid===null)&&typeof(r.memo??'')==='string'&&String(r.memo??'').length<=500&&r.lines.reduce((sum,l)=>sum+l.kg*(l.unit??0),0)<=r.total+0.5&&(r.lines.some(l=>l.unit==null)||Math.round(r.lines.reduce((sum,l)=>sum+l.kg*l.unit,0))===r.total);
}
function checkSnapshot(s){const group=g=>g&&Number.isFinite(g.kg)&&g.kg>=0&&Number.isSafeInteger(g.amount)&&g.amount>=0&&Number.isInteger(g.rowCount)&&g.rowCount>=0;return s&&seasonContains(s.date)&&['seoul','central'].includes(s.corp)&&group(s.all)&&group(s.special)&&s.special.kg<=s.all.kg&&s.special.amount<=s.all.amount&&typeof s.fingerprint==='string'&&s.fingerprint.length<=128;}
/* Controlled XLSX ZIP decoding: only workbook worksheet and shared string XML, no executable macros. */
const decoder=new TextDecoder('utf-8',{fatal:true});
function xmlText(x){return String(x??'').replace(/&(#x[\da-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g,(_,a)=>{if(a==='amp')return '&';if(a==='lt')return '<';if(a==='gt')return '>';if(a==='quot')return '"';if(a==='apos')return "'";let n=a[1]==='x'?parseInt(a.slice(2),16):parseInt(a.slice(1),10);return n>=0&&n<=0x10ffff?String.fromCodePoint(n):'\uFFFD';});}
function textRuns(xml){return [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(x=>xmlText(x[1])).join('');}
function parseWorksheet(xml,shared){if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('지원하지 않는 XML 형식입니다.');const rows=[];for(const r of xml.matchAll(/<row(?:\s[^>]*)?>([\s\S]*?)<\/row>/g)){const row=[];let next=0;for(const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)){const ref=c[1].match(/\br="([A-Z]+)\d+"/),t=c[1].match(/\bt="([^"]+)"/)?.[1]||'';let col=next;if(ref){col=0;for(const char of ref[1])col=26*col+char.charCodeAt(0)-64;col--;}if(col>200)throw Error('가락시장 표보다 열이 너무 많습니다.');const raw=c[2]?.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)?.[1]??'';let v=t==='s'?shared[Number(raw)]:t==='inlineStr'?textRuns(c[2]||''):xmlText(raw);if(t==='s'&&v===undefined)throw Error('엑셀 문자열을 읽지 못했어요.');row[col]=v??'';next=col+1;}rows.push(Array.from(row,v=>v??''));if(rows.length>100000)throw Error('엑셀 행 수가 너무 많습니다.');}return rows;}
async function xlsxRows(buffer){
 const bytes=new Uint8Array(buffer);if(bytes.length>20*1024*1024||bytes.length<22)throw Error('20MB 이하의 .xlsx 파일을 선택해 주세요.');
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);const u16=p=>v.getUint16(p,true),u32=p=>v.getUint32(p,true);
 let e=-1;for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(u32(i)===0x06054b50&&i+22+u16(i+20)===bytes.length){e=i;break;}
 if(e<0||u16(e+4)!==0||u16(e+6)!==0)throw Error('일반 .xlsx 형식이 아닙니다.');
 const count=u16(e+10),offset=u32(e+16);if(count>500||offset>=e)throw Error('엑셀 구조를 읽지 못했어요.');
 let p=offset;const entries=new Map();
 for(let i=0;i<count;i++){if(p+46>e||u32(p)!==0x02014b50)throw Error('엑셀 압축 구조가 손상됐어요.');const flags=u16(p+8),method=u16(p+10),size=u32(p+20),rawSize=u32(p+24),nl=u16(p+28),xl=u16(p+30),cl=u16(p+32),pos=u32(p+42);if(p+46+nl+xl+cl>e)throw Error('엑셀 구조가 손상됐어요.');const name=decoder.decode(bytes.slice(p+46,p+46+nl));p+=46+nl+xl+cl;
  if(name==='xl/sharedStrings.xml'||/^xl\/worksheets\/sheet\d+\.xml$/.test(name)){if(flags&1||rawSize>30*1024*1024||entries.has(name))throw Error('암호화 또는 너무 큰 엑셀은 지원하지 않습니다.');entries.set(name,{method,size,rawSize,pos});}
 }
 async function extract(entry){const {method,size,rawSize,pos}=entry;if(pos+30>bytes.length||u32(pos)!==0x04034b50)throw Error('압축 데이터가 손상됐어요.');const begin=pos+30+u16(pos+26)+u16(pos+28);if(begin+size>bytes.length)throw Error('압축 데이터가 손상됐어요.');const part=bytes.slice(begin,begin+size);if(method===0){if(size!==rawSize)throw Error('압축 데이터 길이가 다릅니다.');return decoder.decode(part);}if(method!==8||typeof DecompressionStream==='undefined')throw Error('이 브라우저에서는 엑셀 압축을 읽을 수 없어요. 최신 Chrome으로 열어 주세요.');const reader=new Blob([part]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();let total=0,chunks=[];try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>rawSize||total>30*1024*1024)throw Error('엑셀 압축 크기 제한을 초과했어요.');chunks.push(value);}}finally{await reader.cancel().catch(()=>{});}if(total!==rawSize)throw Error('압축 데이터 길이가 다릅니다.');return decoder.decode(await new Blob(chunks).arrayBuffer());}
 const sharedEntry=entries.get('xl/sharedStrings.xml');let shared=[];if(sharedEntry){const xml=await extract(sharedEntry);if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('지원하지 않는 XML 형식입니다.');shared=[...xml.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map(m=>textRuns(m[1]));}
 const sheets=[...entries].filter(([k])=>k!=='xl/sharedStrings.xml');if(sheets.length!==1)throw Error('가락시장 단일 시트 엑셀을 사용해 주세요. 여러 시트는 파일별로 분리해야 합니다.');
 return parseWorksheet(await extract(sheets[0][1]),shared);
}
async function fingerprint(s){if(!globalThis.crypto?.subtle)throw Error('보안 연결(HTTPS)에서 엑셀을 등록해 주세요.');const h=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));return [...new Uint8Array(h)].map(x=>x.toString(16).padStart(2,'0')).join('');}
const api={validDate,dateRange,seasonOf,seasonContains,shiftYear,days,unitKg,corporation,parseAuctionRows,xlsxRows,fingerprint,avg,combined,deliveryTotals,comparison,unitPricePerKg,checkRecord,checkSnapshot,isSpecial};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.FarmSalesCore=api;
})(globalThis);
