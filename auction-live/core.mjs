// Original farm-ledger statistics; this module never writes to the database.
export const corps={'11000101':'서울청과','11000103':'중앙청과'};
const posInt=(v)=>{const s=String(v??'').trim().replace(/,/g,'');if(!/^\d+$/.test(s))throw Error('invalid_integer');const n=Number(s);if(!Number.isSafeInteger(n)||n<=0)throw Error('invalid_integer');return n};
const unit=(v)=>{const m=String(v??'').trim().match(/^((?:\d+(?:\.\d+)?|\.\d+))\s*(kg|㎏|g|그램|킬로그램)$/i);if(!m)throw Error('invalid_unit');const g=Number(m[1])*(/^(g|그램)$/i.test(m[2])?1:1000),n=Math.round(g);if(!Number.isSafeInteger(n)||n<=0||Math.abs(g-n)>1e-6)throw Error('invalid_unit');return n};
const isGold=s=>/^금실(?:\(딸기\))?$/.test(String(s??'').replace(/\s/g,''));
const isSpecial=s=>/^특(?:\s|\(|$)/.test(String(s??'').trim());
export const validDate=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(+new Date(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
export function normalizeRow(x,corp,date,expectedRow){
 if(posInt(x.ROWNO)!==expectedRow||String(x.ADJ_DT)!==date.replaceAll('-','')||x.CORP_NM!==corps[corp]||x.PUMMOK!=='딸기')throw Error('unexpected_row');
 if(!isGold(x.PUMJONG))return null;
 const grade=String(x.DDD??'').trim();if(!grade)throw Error('missing_grade');
 const grams=unit(x.UUN),qty=posInt(x.QTY),price=posInt(x.PPRICE);
 if(!Number.isSafeInteger(grams*qty)||!Number.isSafeInteger(price*qty))throw Error('overflow');
 // Origin is not required for statistics. This API fingerprint is independent of Excel's origin-aware fingerprint.
 return {grams,qty,price,grade};
}
export function stats(rows){
 let grams=0,amount=0,quantity=0;const vals=[];
 for(const r of rows){grams+=r.grams*r.qty;amount+=r.price*r.qty;quantity+=r.qty;vals.push(r.price/(r.grams/1000));}
 if(![grams,amount,quantity].every(Number.isSafeInteger))throw Error('overflow');
 vals.sort((a,b)=>a-b);
 const n=vals.length,median=n?(vals[Math.floor((n-1)/2)]+vals[Math.ceil((n-1)/2)])/2:null;
 const counts=new Map();for(const x of vals)counts.set(x,(counts.get(x)||0)+1);
 let mode=null,best=0;for(const [x,c] of counts)if(c>best){best=c;mode=x;}
 const geometric=n&&vals.every(x=>x>0)?Math.exp(vals.reduce((s,x)=>s+Math.log(x),0)/n):null;
 const q1=n?vals[Math.floor((n-1)*.25)]:0,q3=n?vals[Math.floor((n-1)*.75)]:0,iqr=q3-q1;
 return {kg:grams/1000,amount,quantity,rowCount:n,min:n?vals[0]:null,max:n?vals[n-1]:null,median,mode:n?mode:null,geometric,outliers:n>=4?vals.filter(x=>x<q1-1.5*iqr||x>q3+1.5*iqr).length:0};
}
export async function makeRecord(rows,corp,date,now=new Date()){
 if(!Object.hasOwn(corps,corp)||!validDate(date))throw Error('invalid_request');
 const all=stats(rows),special=stats(rows.filter(r=>isSpecial(r.grade)));
 if(!all.rowCount||!special.rowCount)return null;
 const canonical=rows.map(x=>JSON.stringify([x.grams,x.qty,x.price,x.grade])).sort().join('\n');
 const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical)))).map(n=>n.toString(16).padStart(2,'0')).join('');
 return {date,corp:corp==='11000101'?'seoul':'central',all,special,fingerprint,fileName:'가락시장 공식 API (자동)',updatedAt:now.toISOString()};
}
const noData=/(데이터가 없|데이터가 존재하지|조회된 정보가 없|조회 결과가 없|no data|no result|검색 결과가 없)/i;
async function load(url,deadline){
 for(let i=0;i<3;i++){
  const remaining=deadline-Date.now();if(remaining<=0)throw Error('deadline');
  let r;try{r=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(Math.min(14000,remaining)),headers:{Accept:'application/json'}});}
  catch{if(i===2||deadline-Date.now()<2000)throw Error('network_error');await new Promise(r=>setTimeout(r,500+i*1000));continue;}
  if(!r.ok){if((r.status===429||r.status>=500)&&i<2&&deadline-Date.now()>2000){await r.body?.cancel();await new Promise(r=>setTimeout(r,500+i*1000));continue;}throw Error('http_'+r.status);}
  const s=await r.text();if(s.length>3000000)throw Error('response_too_large');return s;
 }
 throw Error('network_error');
}
export async function fetchGarak(corp,date,credentials,deadline=Date.now()+90000,loader=load){
 if(!Object.hasOwn(corps,corp)||!validDate(date))throw Error('invalid_request');
 if(!credentials.id||!credentials.password)throw Error('missing_credentials');
 const rows=[];let seen=0,ended=false,short=false;
 for(let page=1;page<=25;page++){
  const u=new URL('https://www.garak.co.kr/homepage/publicdata/dataJsonOpen.do');
  for(const [k,v] of Object.entries({id:credentials.id,passwd:credentials.password,dataid:'data12',pagesize:'500',pageidx:String(page),'portal.templet':'false',s_date:date.replaceAll('-',''),s_bubin:corp,s_pummok:'딸기',s_sangi:''}))u.searchParams.set(k,v);
  const t=await loader(u,deadline);let j;
  try{j=JSON.parse(t)}catch{if(noData.test(t)&&t.length<500){ended=true;break;}throw Error('invalid_response');}
  const a=j?.resultData;if(!Array.isArray(a)||a.length>500)throw Error('invalid_items');
  if(!a.length){ended=true;break;}if(short)throw Error('short_page_continued');
  for(const [i,x] of a.entries()){const r=normalizeRow(x,corp,date,seen+i+1);if(r)rows.push(r);}
  seen+=a.length;short=a.length<500;
 }
 if(!ended)throw Error('page_limit');
 return {sourceCount:seen,goldCount:rows.length,record:await makeRecord(rows,corp,date)};
}
