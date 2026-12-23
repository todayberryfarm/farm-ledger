// Offline form tests with synthetic customer names and a fake browser storage.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),C=require('./delivery-core.js');
const html=fs.readFileSync('delivery.html','utf8'),els={},local=new Map();
function element(){return {value:'',checked:false,hidden:false,disabled:false,textContent:'',children:[],handlers:{},setAttribute(){},addEventListener(t,f){this.handlers[t]=f},querySelectorAll(){return []},focus(){},showModal(){this.open=true},close(){this.open=false}};}
for(const m of html.matchAll(/id="([^"]+)"/g))els[m[1]]=element();
els['paid-filter'].value='all';els['customer-filter'].value='all';els['compare-customer'].value='all';
const container=els['record-lines'];
Object.defineProperty(container,'innerHTML',{get(){return ''},set(){this.children=[]}});
container.append=e=>container.children.push(e);
container.querySelectorAll=()=>container.children;
function fakeLine(){
 const e=element(),fields={},preview=element();
 Object.defineProperty(e,'innerHTML',{set(markup){
  for(const match of markup.matchAll(/<select data-field="([^"]+)"([^>]*)>([\s\S]*?)<\/select>/g)){
   const options=[...match[3].matchAll(/<option([^>]*)>/g)];
   const picked=options.find(o=>o[1].includes('selected'))||options[0];
   const f=fields[match[1]]=element();
   f.value=picked[1].match(/value="([^"]*)"/)[1];
   f.dataset={field:match[1],previousBasis:match[2].match(/data-previous-basis="([^"]*)"/)?.[1]};
   f.closest=()=>e;
  }
  for(const match of markup.matchAll(/<input data-field="([^"]+)"([^>]*)>/g)){
   const f=fields[match[1]]=element();f.value=match[2].match(/value="([^"]*)"/)[1];f.dataset={field:match[1]};
  }
 }});
 e.querySelector=selector=>selector==='[data-unit-preview]'?preview:fields[selector.match(/data-field="([^"]+)"/)[1]];
 return e;
}
let saved=null,allowConfirm=true;
const ctx={FarmSalesCore:C,document:{getElementById:id=>els[id],createElement:fakeLine,querySelectorAll:()=>[]},localStorage:{getItem:k=>local.get(k)??null,setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k)},console,Intl,Date,URL,URLSearchParams,crypto:globalThis.crypto,ALLOWED_EMAILS:['test@example.com','other@example.com'],sbSession:{email:'test@example.com'},SUPABASE_URL:'https://test.invalid',ensureFreshSbSession:async()=>true,headers:()=>({}),notifyDeliveryAppReady(){},signOutOfApp(){},setTimeout,clearTimeout,confirm:()=>allowConfirm,fetch:()=>{throw Error('Network forbidden')}};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync('delivery-app.js','utf8')+'\n;globalThis.api={state,openRecord,createInputLine,formLines,subtotal,readPinnedCustomer,changeQuoteBasis,loadCloud};globalThis.realWrites=writes;globalThis.realWriteItem=writeItem;writeItem=async(k,r)=>{globalThis.saved=r};writes=async(op)=>{await op();return true;};',ctx);
const {state,openRecord,createInputLine,formLines,subtotal,readPinnedCustomer}=ctx.api;
state.ready=true;state.selectedYear=2026;
const customer=els['record-customer'],pin=els['record-pin-customer'];
const field=(name,i=0)=>container.children[i].querySelector('[data-field="'+name+'"]');
(async()=>{
 assert.equal(C.unitPricePerKg('36000','2'),18000);
 assert.equal(C.unitPricePerKg('36001','2'),18000.5);
 assert.equal(C.unitPricePerKg('18000','1'),18000);
 for(const invalid of ['', ' ', '-1','Infinity','bad','9007199254740992'])assert.equal(C.unitPricePerKg(invalid,'2'),null);
 assert.equal(C.unitPricePerKg('100','3'),null);
 openRecord();assert.equal(customer.value,'');assert.equal(field('basis').value,'2');
 customer.value='테스트 거래처 A';customer.handlers.input();pin.checked=true;pin.handlers.change();
 assert.equal(readPinnedCustomer(),'테스트 거래처 A');assert.equal(pin.checked,true);
 openRecord();assert.equal(customer.value,'테스트 거래처 A');
 customer.value='테스트 거래처 B';customer.handlers.input();assert.equal(pin.checked,false);assert.equal(readPinnedCustomer(),'테스트 거래처 A');
 field('kg').value='10';field('unit').value='36001';subtotal();assert.equal(formLines()[0].unit,18000.5);assert.equal(els['record-total'].textContent,'180,005원');assert.equal(container.children[0].querySelector('[data-unit-preview]').textContent,'18,000.5원');
 field('basis').value='1';container.handlers.change({target:field('basis')});assert.equal(field('unit').value,'18000.5');assert.equal(formLines()[0].unit,18000.5);
 field('basis').value='2';container.handlers.change({target:field('basis')});assert.equal(field('unit').value,'36001');
 els['record-date'].value='2026-12-21';await els['record-form'].handlers.submit({preventDefault(){}});
 assert.equal(ctx.saved.customer,'테스트 거래처 B');assert.equal(ctx.saved.lines[0].unit,18000.5);assert.equal(ctx.saved.total,180005);assert.ok(C.checkRecord(ctx.saved));assert.equal(readPinnedCustomer(),'테스트 거래처 A');
 const old={id:'old',date:'2026-12-20',customer:'기존 거래처',lines:[{variety:'금실',grade:'특',kg:3,unit:18000}],paid:false,total:54000,memo:''};state.items.set('farm-delivery-v1-old',{value:old,raw:JSON.stringify(old)});
 openRecord('farm-delivery-v1-old');assert.equal(customer.value,'기존 거래처');assert.equal(field('unit').value,'36000');assert.equal(formLines()[0].unit,18000);assert.equal(readPinnedCustomer(),'테스트 거래처 A');
 const before=ctx.saved;let submission=els['record-form'].handlers.submit({preventDefault(){}});
 assert.equal(els['confirm-dialog'].open,true);els['confirm-cancel'].handlers.click();await submission;assert.equal(ctx.saved,before);assert.equal(els['record-dialog'].open,true);
 els['record-memo'].value='수정';submission=els['record-form'].handlers.submit({preventDefault(){}});els['confirm-accept'].handlers.click();await submission;assert.equal(ctx.saved.memo,'수정');assert.equal(ctx.saved.total,54000);assert.equal(els['record-dialog'].open,false);
 const unknown={...old,id:'unknown',lines:[{variety:'금실',grade:'특',kg:3,unit:null}],paid:null,total:54000};
 state.items.set('farm-delivery-v1-unknown',{value:unknown,raw:JSON.stringify(unknown)});
 openRecord('farm-delivery-v1-unknown');assert.equal(els['record-total'].textContent,'54,000원 (기존 금액)');
 els['record-memo'].value='기존 합계 보존';submission=els['record-form'].handlers.submit({preventDefault(){}});els['confirm-accept'].handlers.click();await submission;assert.equal(ctx.saved.total,54000);assert.equal(ctx.saved.lines[0].unit,null);assert.equal(ctx.saved.paid,null);
 openRecord('farm-delivery-v1-unknown');field('kg').value='4';await els['record-form'].handlers.submit({preventDefault(){}});assert.match(els['record-error'].textContent,/단가를 모두/);
 openRecord('farm-delivery-v1-old');state.items.set('farm-delivery-v1-old',{value:{...old,memo:'다른 기기'},raw:JSON.stringify({...old,memo:'다른 기기'})});await els['record-form'].handlers.submit({preventDefault(){}});assert.equal(state.recordConflict,true);assert.match(els['record-error'].textContent,/서버 기록이 변경/);
 openRecord();assert.equal(customer.value,'테스트 거래처 A');pin.checked=false;pin.handlers.change();assert.equal(readPinnedCustomer(),'');
 customer.value='테스트 거래처 C';pin.checked=true;pin.handlers.change();
 ctx.sbSession={email:'other@example.com'};openRecord();assert.equal(customer.value,'');assert.equal(readPinnedCustomer(),'');
 // Full form → simulated server → edit → payment, using real write/backup logic and the in-app dialog.
 vm.runInContext('writes=globalThis.realWrites;writeItem=globalThis.realWriteItem;',ctx);
 const db=new Map();let rejectPatch=false;
 ctx.fetch=async(url,opt={})=>{
  const p=new URL(url).searchParams,m=opt.method||'GET',reply=(data,status=200)=>({ok:status<400,status,json:async()=>data});
  if(m==='GET'){const f=p.get('key');if(f.startsWith('eq.')){const key=f.slice(3);return reply(db.has(key)?[{key,value:db.get(key),shared:true}]:[]);}return reply([...db].filter(([key])=>key.startsWith(f.slice(5,-1))).map(([key,value])=>({key,value,shared:true})))}
  if(new URL(url).pathname.endsWith('/rpc/farm_sales_guarded_save_v1')){assert.equal(m,'POST');const {p_key:key,p_expected:expected,p_value:raw}=JSON.parse(opt.body);if(rejectPatch)return reply({code:'42501'},403);if(expected!==db.get(key))return reply({code:'40001'},409);db.set(key,raw);return reply([{key,value:raw}]);}
  if(m==='POST'){const payload=JSON.parse(opt.body);for(const r of payload){assert(!db.has(r.key));db.set(r.key,r.value);}return reply(payload);}
  throw Error(m);
 };
 await ctx.api.loadCloud();openRecord();
 customer.value='테스트 납품처';els['record-date'].value='2026-12-21';field('unit').value='36000';field('kg').value='10';
 await els['record-form'].handlers.submit({preventDefault(){}});
 const k=[...db.keys()].find(k=>k.startsWith('farm-delivery-v1-'));assert(k);assert.equal(JSON.parse(db.get(k)).total,180000);
 openRecord(k);field('kg').value='12';rejectPatch=true;submission=els['record-form'].handlers.submit({preventDefault(){}});els['confirm-accept'].handlers.click();await submission;
 assert.equal(els['record-dialog'].open,true);assert.equal(JSON.parse(db.get(k)).total,180000);assert.match(els['record-error'].textContent,/403/);assert.equal(els['record-reload'].hidden,false);
 rejectPatch=false;await els['record-reload'].handlers.click();assert.equal(field('kg').value,'12');assert.equal(state.ready,true);
 submission=els['record-form'].handlers.submit({preventDefault(){}});els['confirm-accept'].handlers.click();await submission;
 assert.equal(els['record-dialog'].open,false);assert.equal(JSON.parse(db.get(k)).total,216000);
 const checked={dataset:{check:k},checked:true};let payment=els['delivery-list'].handlers.change({target:checked});assert.equal(els['confirm-dialog'].open,true);assert.equal(checked.checked,false);els['confirm-accept'].handlers.click();await payment;
 assert.equal(JSON.parse(db.get(k)).paid,true);assert.equal(state.items.get(k).value.paid,true);assert.equal([...db.keys()].filter(k=>k.startsWith('farm-sales-backup-v1-')).length,3);
 console.log('PASS: complete form/server flow, failed edit retained, in-dialog reload and retry, successful edit and payment, three backup revisions.');
 console.log('PASS: 2kg quote normalization incl odd won, live subtotal, basis switching, form save, existing record edit, cancel confirmation, pin/reuse/one-off/unpin/account isolation.');
 process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
