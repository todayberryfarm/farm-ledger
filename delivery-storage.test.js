/* Local storage-flow test: no network and no production credentials. */
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),C=require('./delivery-core.js');
const html=fs.readFileSync('delivery.html','utf8'),els={};
for(const m of html.matchAll(/id="([^"]+)"/g))els[m[1]]={value:'',hidden:false,innerHTML:'',textContent:'',disabled:false,addEventListener(){},setAttribute(){},querySelectorAll(){return []}};
els['paid-filter'].value='all';els['customer-filter'].value='all';els['compare-customer'].value='all';
const db=new Map([['ledger-entries','[{"id":"existing"}]'],['harvest-entries','[{"id":"existing"}]'],['farm-journal-entries','[{"id":"existing"}]']]);
let accessed=[],failRead=false;
const ok=(arr,status=200)=>({ok:status>=200&&status<300,status,json:async()=>arr});
const ctx={FarmSalesCore:C,document:{getElementById:id=>els[id],querySelectorAll:()=>[]},console,Intl,Date,URL,URLSearchParams,crypto:globalThis.crypto,ALLOWED_EMAILS:['test@example.com'],sbSession:{email:'test@example.com'},SUPABASE_URL:'https://test.invalid',ensureFreshSbSession:async()=>true,headers:()=>({}),initAuthGate(){},signOutOfApp(){},setTimeout,clearTimeout,confirm:()=>true,
fetch:async(url,opt={})=>{const u=new URL(url),p=u.searchParams;const method=opt.method||'GET';accessed.push({method,filter:p.get('key')});if(failRead&&method==='GET')return ok([],500);if(method==='GET'){const prefix=p.get('key').slice(5,-1),rows=[...db].filter(([k])=>k.startsWith(prefix)).sort().map(([key,value])=>({key,value,shared:true}));return ok(rows.slice(Number(p.get('offset')),Number(p.get('offset'))+500));}if(method==='POST'){const r=JSON.parse(opt.body)[0];if(db.has(r.key))return ok([],409);db.set(r.key,r.value);return ok([r]);}if(method==='PATCH'){const key=p.get('key').slice(3),expected=p.get('value').slice(3),raw=JSON.parse(opt.body).value;if(db.get(key)!==expected)return ok([]);db.set(key,raw);return ok([{key,value:raw,shared:true}]);}throw Error('Unexpected method');}};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync('delivery-app.js','utf8')+'\n;globalThis.api={state,loadCloud,writeItem,writes,period};',ctx);
(async()=>{
 const {state,loadCloud,writeItem,writes}=ctx.api;
 await loadCloud();assert.equal(state.ready,true);assert.equal(state.items.size,0);
 const record={id:'test-1',date:'2026-12-20',customer:'테스트 거래처',lines:[{variety:'금실',grade:'특',kg:2,unit:18000}],total:36000,paid:false,memo:''},key='farm-delivery-v1-test-1';
 await writeItem(key,record);assert.equal(state.items.size,1);let raw=state.items.get(key).raw;
 await writeItem(key,{...record,paid:true},raw);assert.equal(JSON.parse(db.get(key)).paid,true);
 await assert.rejects(()=>writeItem(key,record,raw));
 await assert.rejects(()=>writeItem('ledger-entries',record));
 await assert.rejects(()=>writeItem(key,record));
 await loadCloud();assert.equal(state.items.size,1);assert.equal(state.items.get(key).value.paid,true);
 failRead=true;await loadCloud();assert.equal(state.ready,false);assert.equal(await writes(()=>{throw Error('must not run')},'bad'),false);
 for(const name of ['ledger-entries','harvest-entries','farm-journal-entries'])assert.equal(db.get(name),'[{"id":"existing"}]');
 assert.ok(accessed.every(x=>!x.filter||x.filter.includes('farm-delivery-v1-')||x.filter.includes('farm-auction-v1-')));
 console.log('PASS: authenticated mock read/insert/check/edit, conflict rejection, failure guard, existing data untouched');
 process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
