// Isolated DOM and database fixtures. No requests leave this process.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),C=require('./delivery-core.js');
const html=fs.readFileSync('delivery.html','utf8'),els={};
function el(){return {value:'',hidden:false,innerHTML:'',textContent:'',disabled:false,handlers:{},addEventListener(t,cb){this.handlers[t]=cb},setAttribute(){},querySelectorAll(){return []},showModal(){this.open=true},close(){this.open=false;this.handlers.close?.()},querySelector(){return null}}}
for(const m of html.matchAll(/id="([^"]+)"/g))els[m[1]]=el();
els['confirm-dialog'].showModal=undefined;
els['paid-filter'].value='all';els['customer-filter'].value='all';els['compare-customer'].value='all';
function chart(id){
 const svg=el(),sc={...el(),clientWidth:270,scrollLeft:0,querySelector:()=>svg},vis=el(),detail=el();
 els[id].querySelector=s=>({'.graph-scroll':sc,'[data-visible]':vis,'.chart-detail':detail}[s]);
 svg.getBoundingClientRect=()=>({left:0});
 return {svg,detail};
}
const market=chart('market-chart'),compare=chart('compare-chart'),db=new Map();let requests=[],failPost=false;
const row=(corp,price)=>[corp,'딸기','금실','2kg','특(1등)',5,price];
const sample=[['법인','품목','품종','단위','등급','수량','경매가격'],row('서울청과',42000),row('중앙청과',40000)];
const ctx={FarmSalesCore:{...C,xlsxRows:async(buffer)=>{assert.equal(new Uint8Array(buffer)[0],90);return sample}},document:{getElementById:id=>els[id],querySelectorAll:()=>[]},console,Intl,Date,URL,URLSearchParams,crypto:globalThis.crypto,ALLOWED_EMAILS:['test@example.invalid'],sbSession:{email:'test@example.invalid'},SUPABASE_URL:'https://test.invalid',ensureFreshSbSession:async()=>true,headers:()=>({}),notifyDeliveryAppReady(){},signOutOfApp(){},setTimeout,clearTimeout,confirm:()=>true,fetch:async(url,opt={})=>{
 const u=new URL(url),p=u.searchParams,m=opt.method||'GET';requests.push({url,body:opt.body,m});
 const reply=(data,status=200)=>({ok:status<400,status,json:async()=>data});
 if(m==='POST'){if(failPost)return reply([],500);const payload=JSON.parse(opt.body);for(const r of payload){assert(!db.has(r.key));db.set(r.key,r.value);}return reply(payload);}
 if(m==='GET'){const f=p.get('key');return reply([...db].filter(([k])=>f.startsWith('eq.')?k===f.slice(3):k.startsWith(f.slice(5,-1))).map(([key,value])=>({key,value,shared:true})));}
 throw Error('unexpected request');
}};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync('delivery-app.js','utf8')+'\n;globalThis.api={state,priceChart,renderDeliveries,loadCloud,clearAuctionImport};',ctx);
(async()=>{
 const {state,priceChart,renderDeliveries,loadCloud}=ctx.api;
 const data=[{date:'2026-12-01',delivery:17000,market:19000},{date:'2026-12-02',delivery:null,market:null},{date:'2026-12-03',delivery:null,market:20000},{date:'2026-12-04',delivery:22000,market:null},{date:'2026-12-05',delivery:null,market:21000}];
 priceChart('compare-chart',data,[{key:'delivery',label:'납품',color:'#C23B3B'},{key:'market',label:'경매',color:'#4C7A5D'}],'compare');
 const paths=[...compare.svg.innerHTML.matchAll(/<path d="([^"]*)"/g)].map(x=>x[1]);
 assert.equal(paths.length,2);
 assert.deepEqual(paths.map(p=>[...p.matchAll(/[ML]/g)].map(x=>x[0]).join('')),['ML','MLL']);
 assert.equal((compare.svg.innerHTML.match(/<circle /g)||[]).length,5,'only measured points');
 compare.svg.handlers.click({clientX:81});assert.match(compare.detail.textContent,/자료 없음/);
 priceChart('market-chart',data,[{key:'market',label:'경매',color:'#4C7A5D'}],'market');
 assert.match(market.svg.innerHTML,/<path d="M[^ML]+L[^ML]+L[^ML]+"/);
 assert.equal((market.svg.innerHTML.match(/<circle /g)||[]).length,3);
 priceChart('market-chart',[{date:'2026-12-01',market:null}],[{key:'market',label:'경매',color:'#4C7A5D'}],'market');
 assert.equal((market.svg.innerHTML.match(/<circle /g)||[]).length,0);
 assert.match(market.svg.innerHTML,/조회 기간 자료 없음/);
 // Original ledger controls and text remain under compact markup.
 const rec={id:'sample',date:'2026-12-03',customer:'테스트',lines:[{variety:'금실',grade:'특',kg:2,unit:20000}],total:40000,paid:false,memo:''};
 const key='farm-delivery-v1-sample';db.set(key,JSON.stringify(rec));
 await loadCloud();renderDeliveries('2026-12-01','2026-12-05');
 assert.match(els['delivery-list'].innerHTML,/class="entry-footer"[\s\S]*data-check="[\s\S]*입금 확인[\s\S]*class="entry-actions"[\s\S]*data-action="edit"[\s\S]*data-action="remove"/);
 assert.match(els['delivery-list'].innerHTML,/40,000원/);
 // Local XLSX parsing only; server body contains date/company statistics, never original rows/File.
 els['grade-filter'].value='special';
 els['auction-import'].handlers.click();
 els['auction-files'].files=[{name:'synthetic.xlsx',size:3,arrayBuffer:async()=>Uint8Array.of(90,88,76).buffer}];
 els['auction-files'].value='synthetic.xlsx';
 els['auction-files'].handlers.change();
 els['file-items'].querySelector=()=>({value:'2026-12-04'});
 await els['auction-analyze'].handlers.click();
 assert.equal(state.fileDraft.length,1);assert.equal(state.auctionDraft.length,2);assert.equal(requests.filter(r=>r.m==='POST').length,0);
 failPost=true;await els['auction-save'].handlers.click();assert.equal(state.fileDraft.length,1);assert.equal(state.auctionDraft.length,2);
 failPost=false;await loadCloud();
 await els['auction-analyze'].handlers.click();
 await els['auction-save'].handlers.click();
 assert.equal(state.fileDraft.length,0);assert.equal(state.auctionDraft.length,0);assert.equal(els['auction-files'].value,'');assert.equal(els['file-items'].innerHTML,'');assert.equal(els['import-dialog'].open,false);
 const stored=[...db].filter(([k])=>k.startsWith('farm-auction-v1-'));
 assert.equal(stored.length,2);
 for(const [k,v] of stored){const a=JSON.parse(v);assert.ok(C.checkSnapshot(a));assert.ok(!('canonical' in a));assert.ok(!('rows' in a));assert.ok(a.fingerprint.length===64);}
 for(const {body} of requests.filter(r=>r.m==='POST'))assert.ok(!body.includes('canonical')&&!body.includes('base64')&&!body.includes('arrayBuffer'));
 // Closing an import without saving releases only the browser's selections.
 els['auction-import'].handlers.click();els['auction-files'].files=[{name:'sample.xlsx'}];els['auction-files'].handlers.change();
 assert.equal(state.fileDraft.length,1);els['import-dialog'].close();assert.equal(state.fileDraft.length,0);assert.equal(db.size,5);
 console.log('PASS: continuous chart across missing dates, original points only, no zero interpolation, compact existing controls, local-only Excel parsing, failure preserves input, successful/closed import clears file selection.');
 process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
