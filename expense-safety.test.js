const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{randomUUID}=require('node:crypto');
const html=fs.readFileSync(__dirname+'/index.html','utf8'),els={};
const el=id=>els[id]??=( {value:'',hidden:false,disabled:false,textContent:'',style:{},handlers:{},addEventListener(t,f){this.handlers[t]=f;},classList:{contains(){return false},remove(){}}} );
let db=new Map([['ledger-entries',JSON.stringify([{id:'fake',date:'2026-12-21',category:'테스트',amount:1000,memo:'가상 자료'}])]]),allow=true,backupFail=false,casFail=false;
const ctx={FarmRecordSafety:require('./farm-record-safety.js'),crypto:{randomUUID},console,confirm:()=>allow,showToast:()=>{},render:()=>{},renderStats:()=>{},updateBackupReminder:()=>{},requireLedgerReady:()=>true,updateLedgerSafetyBanner:()=>{},fmtWon:n=>String(n),$:el,window:{storage:{get:async k=>db.has(k)?{key:k,shared:true,value:db.get(k)}:null}},ALLOWED_EMAILS:['test@example.com'],sbSession:{email:'test@example.com'},ensureFreshSbSession:async()=>true,headers:()=>({}),SUPABASE_URL:'https://test.invalid',fetch:async(url,opt)=>{
 let data=[],status=200;
 if(url.includes('/rpc/')){const {p_key,p_value,p_expected}=JSON.parse(opt.body);if(casFail||db.get(p_key)!==p_expected)status=409;else{db.set(p_key,p_value);data=[{key:p_key,value:p_value}];}}
 else if(opt.method==='POST'){const rows=JSON.parse(opt.body);if(backupFail)status=403;else{rows.forEach(r=>db.set(r.key,r.value));data=rows;}}
 return {ok:status===200,status,json:async()=>data};
}};
vm.createContext(ctx);
const a=html.indexOf('const recordHistoryPrefix'),b=html.indexOf('// ---------- 검색/필터',a);
const c=html.indexOf("$('c-save').addEventListener('click', async () => {"),d=html.indexOf('// ---------- 백업/복원',c);
vm.runInContext("let entries=[],ledgerEntriesLoadOk=false,editingId='fake';const STORAGE_KEY='ledger-entries';\n"+html.slice(a,b)+'\n'+html.slice(c,d)+'\n;globalThis.api={loadEntries,saveEntries,deleteEntry,get entries(){return entries;}};',ctx);
(async()=>{
 await ctx.api.loadEntries();assert.equal(ctx.api.entries.length,1);
 el('c-date').value='2026-12-21';el('c-amount').value='2000';el('c-category').value='테스트';
 allow=false;await el('c-save').handlers.click();assert.equal(JSON.parse(db.get('ledger-entries'))[0].amount,1000);
 allow=true;await el('c-save').handlers.click();assert.equal(JSON.parse(db.get('ledger-entries'))[0].amount,2000);
 assert.equal([...db.keys()].filter(k=>k.includes('history')).length,1);
 await ctx.api.deleteEntry('fake');assert.equal(JSON.parse(db.get('ledger-entries')).length,0);
 assert.equal([...db.keys()].filter(k=>k.includes('history')).length,2);
 // test stale update on a fresh record without changing any real database
 db.set('ledger-entries',JSON.stringify([{id:'fake',date:'2026-12-21',category:'테스트',amount:3000}]));await ctx.api.loadEntries();
 backupFail=true;await ctx.api.deleteEntry('fake');assert.equal(JSON.parse(db.get('ledger-entries')).length,1);
 backupFail=false;await ctx.api.loadEntries();casFail=true;await ctx.api.deleteEntry('fake');assert.equal(JSON.parse(db.get('ledger-entries')).length,1);
 console.log('PASS expense actual form/guard handlers: cancel, update, prior history, delete, failed backup/conditional write blocks deletion.');
})().catch(e=>{console.error(e);process.exit(1);});
