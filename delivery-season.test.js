// Run locally: node delivery-season.test.js. No remote requests or real ledger data.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),C=require('./delivery-core.js');
const html=fs.readFileSync('delivery.html','utf8'),els={};
function el(){return {value:'',hidden:false,innerHTML:'',textContent:'',disabled:false,handlers:{},addEventListener(t,cb){this.handlers[t]=cb},setAttribute(){},querySelectorAll(){return []},showModal(){this.open=true},close(){this.open=false},querySelector(){return null}};}
for(const m of html.matchAll(/id="([^"]+)"/g))els[m[1]]=el();
els['confirm-dialog'].showModal=undefined;
for(const id of ['paid-filter','customer-filter','compare-customer'])els[id].value='all';
els['season-metric'].value='kg';
const tabs=['deliveries','market','compare','season'].map(tab=>({...el(),dataset:{tab}}));
const panels=tabs.map(t=>({...el(),id:'tab-'+t.dataset.tab}));
class Clock extends Date{constructor(...args){super(...(args.length?args:['2026-12-30T00:00:00Z']));}}
let requests=0;
const ctx={FarmSalesCore:C,document:{getElementById:id=>els[id],querySelectorAll:s=>s==='[data-tab]'?tabs:s==='.tab-panel'?panels:[]},console,Intl,Date:Clock,URL,URLSearchParams,crypto:globalThis.crypto,ALLOWED_EMAILS:['test@example.invalid'],sbSession:{email:'test@example.invalid'},SUPABASE_URL:'https://test.invalid',ensureFreshSbSession:async()=>true,headers:()=>({}),notifyDeliveryAppReady(){},signOutOfApp(){},setTimeout,clearTimeout,confirm:()=>true,fetch:async()=>{requests++;throw Error('No network access allowed');}};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync('delivery-app.js','utf8')+'\n;globalThis.api={state,refreshSeasonOptions,render};',ctx);
const {state,refreshSeasonOptions,render}=ctx.api;
const add=(id,date,kg,unit)=>{const value={id,date,customer:'테스트',lines:[{variety:'금실',grade:'특',kg,unit}],total:kg*unit,paid:false,memo:''};state.items.set('farm-delivery-v1-'+id,{value,raw:JSON.stringify(value)});};
add('a','2026-10-12',12,10000);add('b','2026-12-15',5,20000);add('c','2027-01-01',100,10000);
add('d','2022-10-12',4,10000);add('e','2022-12-15',6,15000);add('f','2022-12-31',200,10000);
add('g','2024-02-29',9,21000);add('h','2023-02-28',3,10000);
refreshSeasonOptions();
const sel=els['season-select'],cmp=els['compare-season-select'],body=els['season-body'],chart=els['season-chart'];
assert.equal(sel.value,'2026');assert.equal(cmp.value,'2025');assert.equal(els['season-compare-row'].hidden,true);
tabs[3].handlers.click();
assert.equal(els['season-compare-row'].hidden,false);assert.equal(els['season-filter-label'].textContent,'기준 작기');
assert.match(cmp.innerHTML,/value="2022"/);assert.doesNotMatch(cmp.innerHTML,/value="2026"/);
cmp.value='2022';cmp.handlers.change();
assert.match(els['season-current'].innerHTML,/2026–27/);assert.match(els['season-previous'].innerHTML,/2022–23/);
assert.match(body.innerHTML,/<td>납품량<\/td><td>17kg<\/td><td>10kg<\/td>/);
assert.match(body.innerHTML,/<td>납품금액<\/td><td>220,000원<\/td><td>130,000원<\/td>/);
assert.match(chart.innerHTML,/2026–27/);assert.match(chart.innerHTML,/2022–23/);
assert.match(chart.innerHTML,/<title>2022년 12월 6kg<\/title>/);assert.doesNotMatch(chart.innerHTML,/2022년 12월 206kg/);
els['range-start'].value='2026-12-10';els['range-end'].value='2026-12-20';els['range-end'].handlers.change();
assert.match(els['season-previous'].innerHTML,/12\/10~12\/20/);assert.match(body.innerHTML,/<td>납품량<\/td><td>5kg<\/td><td>6kg<\/td>/);
cmp.value='2025';cmp.handlers.change();assert.equal(els['range-start'].value,'2026-12-10');assert.equal(els['range-end'].value,'2026-12-20');assert.match(body.innerHTML,/<td>납품량<\/td><td>5kg<\/td><td>자료 없음<\/td>/);
assert.equal((chart.innerHTML.match(/<rect /g)||[]).length,1,'missing season must not have zero bars');
// Arbitrary newer comparison and preserved choices after record refresh.
sel.value='2022';sel.handlers.change();cmp.value='2026';cmp.handlers.change();refreshSeasonOptions();render();
assert.equal(cmp.value,'2026');assert.match(body.innerHTML,/<td>납품량<\/td><td>10kg<\/td><td>17kg<\/td>/);
// Both controls cannot select the same season.
sel.value='2026';sel.handlers.change();assert.notEqual(cmp.value,sel.value);assert.doesNotMatch(cmp.innerHTML,/value="2026"/);
// Leap day is clamped to the last valid day in the target year.
sel.value='2023';sel.handlers.change();cmp.value='2022';cmp.handlers.change();
els['range-start'].value='2024-02-29';els['range-end'].value='2024-02-29';els['range-end'].handlers.change();
assert.match(els['season-previous'].innerHTML,/02\/28~02\/28/);assert.match(body.innerHTML,/<td>납품량<\/td><td>9kg<\/td><td>3kg<\/td>/);
els['season-metric'].value='amount';els['season-metric'].handlers.change();assert.match(chart.innerHTML,/<title>2023년 2월 3만원<\/title>/);
tabs[0].handlers.click();assert.equal(els['season-compare-row'].hidden,true);assert.equal(els['season-filter-label'].textContent,'조회 작기');
assert.equal(requests,0);assert.equal(state.items.size,8);
console.log('PASS: selectable nonconsecutive and newer seasons, equal-date custom ranges, correct table and chart labels, missing data, leap dates, tab isolation, zero network writes.');
