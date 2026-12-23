/* Local storage-flow test: no network and no production credentials. */
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),C=require('./delivery-core.js');
const html=fs.readFileSync('delivery.html','utf8'),els={};
for(const m of html.matchAll(/id="([^"]+)"/g))els[m[1]]={value:'',hidden:false,innerHTML:'',textContent:'',disabled:false,handlers:{},addEventListener(t,cb){this.handlers[t]=cb},setAttribute(){},querySelectorAll(){return []}};
els['paid-filter'].value='all';els['customer-filter'].value='all';els['compare-customer'].value='all';
const db=new Map([['ledger-entries','[{"id":"existing"}]'],['harvest-entries','[{"id":"existing"}]'],['farm-journal-entries','[{"id":"existing"}]']]);
const BAK='farm-sales-backup-v1-';let accessed=[],failRead=false,failBackup=false,allowConfirm=true,failPatch=false,dropPatchResponse=false;
const ok=(arr,status=200)=>({ok:status>=200&&status<300,status,json:async()=>arr});
const ctx={FarmSalesCore:C,document:{getElementById:id=>els[id],querySelectorAll:()=>[]},console,Intl,Date,URL,URLSearchParams,crypto:globalThis.crypto,ALLOWED_EMAILS:['test@example.com'],sbSession:{email:'test@example.com'},SUPABASE_URL:'https://test.invalid',ensureFreshSbSession:async()=>true,headers:()=>({}),notifyDeliveryAppReady(){},signOutOfApp(){},setTimeout,clearTimeout,confirm:()=>allowConfirm,
fetch:async(url,opt={})=>{const u=new URL(url),p=u.searchParams;const method=opt.method||'GET';const rpc=u.pathname.endsWith('/rpc/farm_sales_guarded_save_v1');accessed.push({method:rpc?'RPC':method,filter:p.get('key')});if(rpc){assert.equal(method,'POST');const {p_key:key,p_expected:expected,p_value:raw}=JSON.parse(opt.body);assert.equal(typeof expected,'string');assert.equal(typeof raw,'string');if(failPatch)return ok({code:'42501'},403);if(db.get(key)!==expected)return ok({code:'40001'},409);db.set(key,raw);if(dropPatchResponse)throw Error('response lost');return ok([{key,value:raw}]);}if(failRead&&method==='GET')return ok([],500);if(method==='GET'){const filter=p.get('key');if(filter.startsWith('eq.')){const key=filter.slice(3);return ok(db.has(key)?[{key,value:db.get(key),shared:true}]:[]);}const prefix=filter.slice(5,-1),rows=[...db].filter(([k])=>k.startsWith(prefix)).sort().map(([key,value])=>({key,value,shared:true}));return ok(rows.slice(Number(p.get('offset')),Number(p.get('offset'))+500));}if(method==='POST'){const records=JSON.parse(opt.body);if(records.some(r=>db.has(r.key)))return ok([],409);if(failBackup&&records.some(r=>r.key.startsWith(BAK)))return ok([],500);for(const r of records)db.set(r.key,r.value);return ok(records);}throw Error('Unexpected method');}};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync('delivery-app.js','utf8')+'\n;globalThis.api={state,loadCloud,writeItem,writes,period,backupItems,hasBackup};',ctx);
(async()=>{
 const {state,loadCloud,writeItem,writes,backupItems,hasBackup}=ctx.api;
 await loadCloud();assert.equal(state.ready,true);assert.equal(state.items.size,0);
 const record={id:'test-1',date:'2026-12-20',customer:'테스트 거래처',lines:[{variety:'금실',grade:'특',kg:2,unit:18000}],total:36000,paid:false,memo:''},key='farm-delivery-v1-test-1';
 failBackup=true;await assert.rejects(()=>writeItem(key,record));assert.equal(db.has(key),false);
 failBackup=false;await writeItem(key,record);assert.equal(state.items.size,2);assert.equal(backupItems().length,1);assert.equal(hasBackup(key,record),true);
 let raw=state.items.get(key).raw;
 // A canceled payment checkbox must neither change storage nor create a backup.
 allowConfirm=false;const checkbox={dataset:{check:key},checked:true};
 await els['delivery-list'].handlers.change({target:checkbox});assert.equal(checkbox.checked,false);assert.equal(JSON.parse(db.get(key)).paid,false);assert.equal(backupItems().length,1);
 allowConfirm=true;
 await writeItem(key,{...record,paid:true},raw,'입금 상태 변경');assert.equal(JSON.parse(db.get(key)).paid,true);assert.equal(backupItems().length,2);assert.equal(hasBackup(key,record),true);
 await assert.rejects(()=>writeItem(key,record,raw));await assert.rejects(()=>writeItem('ledger-entries',record));await assert.rejects(()=>writeItem(key,record));
 let paid=state.items.get(key);await writeItem(key,{...paid.value,deleted:true},paid.raw,'납품 삭제');assert.equal(JSON.parse(db.get(key)).deleted,true);assert.equal(backupItems().length,2);
 // Restore the previous paid record; original deletion tombstone is also backed up.
 let deleted=state.items.get(key);await writeItem(key,{...paid.value,deleted:false},deleted.raw,'백업 복구');assert.equal(JSON.parse(db.get(key)).deleted,false);assert.equal(JSON.parse(db.get(key)).paid,true);
 // Legacy current record with no backup: if backup fails, PATCH must never run.
 let legacy={...record,id:'test-2'},legacyKey='farm-delivery-v1-test-2';db.set(legacyKey,JSON.stringify(legacy));await loadCloud();
 assert.equal(hasBackup(legacyKey,legacy),false);failBackup=true;const count=accessed.filter(x=>x.method==='RPC').length;await assert.rejects(()=>writeItem(legacyKey,{...legacy,paid:true},state.items.get(legacyKey).raw,'수정'));assert.equal(accessed.filter(x=>x.method==='RPC').length,count);assert.equal(JSON.parse(db.get(legacyKey)).paid,false);
 // If a post-change snapshot fails, the original version is still retained, the confirmed primary write is not retried.
 assert.equal(await writes(()=>writeItem(key,{...state.items.get(key).value,memo:'수정'},state.items.get(key).raw,'수정'),'saved'),true);assert.equal(state.ready,false);assert.ok(state.backupWarning);assert.equal(JSON.parse(db.get(key)).memo,'수정');
 failBackup=false;await loadCloud();assert.equal(state.ready,true);assert.equal(state.items.get(key).value.memo,'수정');
 // Real payment-change handler, then special-character update and server-reported permission error.
 const sample={...record,id:'test-special',customer:'테스트 "납품처", (A)',memo:'메모: 괄호 (1), 역슬래시 '+String.fromCharCode(92)+' / 줄바꿈\n끝'};
 const sampleKey='farm-delivery-v1-test-special';await writeItem(sampleKey,sample);
 let target={dataset:{check:sampleKey},checked:true};
 await els['delivery-list'].handlers.change({target});
 assert.equal(JSON.parse(db.get(sampleKey)).paid,true);assert.equal(state.items.get(sampleKey).value.paid,true);
 const backupBefore=backupItems().length;
 let current=state.items.get(sampleKey);failPatch=true;
 assert.equal(await writes(()=>writeItem(sampleKey,{...current.value,memo:'수정 실패 확인'},current.raw),'saved'),false);
 assert.equal(db.get(sampleKey),current.raw);assert.equal(state.ready,false);assert.match(els['write-recovery-message'].textContent,/403/);
 assert.equal(backupItems().length,backupBefore);
 failPatch=false;await loadCloud();
 current=state.items.get(sampleKey);dropPatchResponse=true;
 assert.equal(await writes(()=>writeItem(sampleKey,{...current.value,memo:'응답 유실 확인'},current.raw),'saved'),true);
 assert.equal(JSON.parse(db.get(sampleKey)).memo,'응답 유실 확인');assert.equal(state.ready,true);dropPatchResponse=false;
 // A concurrently changed row may never be overwritten even after readback.
 current=state.items.get(sampleKey);const concurrent={...current.value,memo:'다른 기기가 수정'};db.set(sampleKey,JSON.stringify(concurrent));
 assert.equal(await writes(()=>writeItem(sampleKey,{...current.value,memo:'내 수정'},current.raw),'saved'),false);
 assert.equal(JSON.parse(db.get(sampleKey)).memo,'다른 기기가 수정');
 await loadCloud();assert.equal(state.ready,true);assert.equal(state.items.get(sampleKey).value.memo,'다른 기기가 수정');
 failRead=true;await loadCloud();assert.equal(state.ready,false);assert.equal(await writes(()=>{throw Error('must not run')},'bad'),false);
 for(const name of ['ledger-entries','harvest-entries','farm-journal-entries'])assert.equal(db.get(name),'[{"id":"existing"}]');
 assert.ok(accessed.every(x=>!x.filter||x.filter.includes('farm-delivery-v1-')||x.filter.includes('farm-auction-v1-')||x.filter.includes(BAK)));
 console.log('PASS: atomic new record+backup; confirmation cancel; pre-change backup; edit/delete/restore; backup failure prevents modification; saved result handled safely; existing keys untouched.');
 process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
