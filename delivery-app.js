'use strict';
const C=FarmSalesCore,$=id=>document.getElementById(id);
const DEL='farm-delivery-v1-',AUC='farm-auction-v1-',BAK='farm-sales-backup-v1-';
const fmt=n=>n==null?'—':Number(n).toLocaleString('ko-KR',{maximumFractionDigits:2});
const won=n=>n==null?'—':Math.round(n).toLocaleString('ko-KR')+'원';
const signed=n=>n==null?'—':(n>0?'+':'')+Math.round(n).toLocaleString('ko-KR')+'원';
const avg=n=>n==null?'—':Math.round(n).toLocaleString('ko-KR');
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const corporation=c=>c==='seoul'?'서울청과':'중앙청과';
function isoToday(){const p=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const g=t=>p.find(x=>x.type===t).value;return g('year')+'-'+g('month')+'-'+g('day');}
const short=d=>d.slice(5).replace('-','/');
const state={items:new Map(),ready:false,busy:false,tab:'deliveries',selectedYear:null,compareYear:null,preset:'elapsed',editing:null,editingRaw:null,recordDraftId:null,recordConflict:false,lastWriteError:'',fileDraft:[],auctionDraft:[],restoreDraft:[],backupWarning:'',backupLimit:30,zoom:{market:39,compare:39}};
let toastTimer,confirmResolver=null;
const confirmDialog=$('confirm-dialog');
function finishConfirmation(answer){
 const resolve=confirmResolver;if(!resolve)return;confirmResolver=null;
 if(confirmDialog?.open)confirmDialog.close();resolve(answer);
}
if(confirmDialog&&typeof confirmDialog.showModal==='function'){
 $('confirm-cancel').addEventListener('click',()=>finishConfirmation(false));
 $('confirm-accept').addEventListener('click',()=>finishConfirmation(true));
 confirmDialog.addEventListener('cancel',e=>{e.preventDefault();finishConfirmation(false);});
 confirmDialog.addEventListener('close',()=>{if(!confirmDialog.open&&confirmResolver)finishConfirmation(false);});
}
function askConfirm(message,title='변경 확인',action='확인'){
 // Older cached pages may not include the in-app dialog.
 if(!confirmDialog||typeof confirmDialog.showModal!=='function')return Promise.resolve(confirm(message));
 if(confirmResolver||confirmDialog.open)return Promise.resolve(false);
 $('confirm-title').textContent=title;$('confirm-message').textContent=message;$('confirm-accept').textContent=action;
 return new Promise(resolve=>{confirmResolver=resolve;try{confirmDialog.showModal();$('confirm-cancel').focus();}catch(e){finishConfirmation(false);}});
}
function showWriteRecovery(message){
 state.lastWriteError=message;
 const banner=$('write-recovery');if(banner){$('write-recovery-message').textContent=message;banner.hidden=false;}
 if($('record-dialog')?.open){$('record-error').textContent=message;if($('record-reload'))$('record-reload').hidden=false;}
}
function clearWriteRecovery(){
 state.lastWriteError='';const banner=$('write-recovery');if(banner)banner.hidden=true;
}

function toast(s){$('toast').textContent=s;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,4500);}
function dataRows(prefix){return [...state.items.entries()].filter(([key,item])=>key.startsWith(prefix)&&!item.value.deleted).map(([key,item])=>({...item.value,key}));}
function validKey(key){return typeof key==='string'&&key.length<=160&&/^[A-Za-z0-9_-]+$/.test(key);}
function validatePrimary(key,value){if(!validKey(key))return false;return key.startsWith(DEL)?C.checkRecord(value)&&key===DEL+value.id:key.startsWith(AUC)?C.checkSnapshot(value)&&key===AUC+value.date+'-'+value.corp:false;}
function validate(key,value){
 if(!validKey(key))return false;
 if(key.startsWith(BAK))return !!(value&&value.schema==='sales-backup-v1'&&typeof value.id==='string'&&key===BAK+value.id&&typeof value.backupAt==='string'&&Number.isFinite(Date.parse(value.backupAt))&&typeof value.reason==='string'&&value.reason.length<=80&&validatePrimary(value.targetKey,value.record));
 return validatePrimary(key,value);
}
function primaryItems(){return [...state.items].filter(([key])=>key.startsWith(DEL)||key.startsWith(AUC));}
function backupItems(){return [...state.items].filter(([key])=>key.startsWith(BAK));}
function controls(){document.querySelectorAll('[data-write],[data-check],[data-action],[data-auc-delete],[data-history-restore]').forEach(b=>b.disabled=!(state.ready&&!state.busy));$('auction-save').disabled=!state.ready||state.busy||!state.auctionDraft.some(x=>x.action!=='same');$('restore-save').disabled=!state.ready||state.busy||!state.restoreDraft.length;$('reload').disabled=state.busy;$('backup-export').disabled=!state.ready||state.busy;$('auction-analyze').disabled=state.busy;if($('record-save')&&state.recordConflict)$('record-save').disabled=true;if($('record-reload'))$('record-reload').disabled=state.busy;if($('record-close'))$('record-close').disabled=state.busy;if($('import-close'))$('import-close').disabled=state.busy;if($('write-recovery-reload'))$('write-recovery-reload').disabled=state.busy;}
function status(text){$('sync-status').textContent=text;}
async function request(path,options={},rpc=false){
 if(!sbSession||!ALLOWED_EMAILS.includes(sbSession.email)||!await ensureFreshSbSession())throw Error('로그인이 만료됐어요. 다시 로그인해 주세요.');
 const res=await fetch(SUPABASE_URL+'/rest/v1/'+(rpc?'rpc/farm_sales_guarded_save_v1':'app_storage')+path,{...options,headers:{...headers(),...(options.headers||{})}});
 if(!res.ok){
  let code='';try{const body=await res.json();if(typeof body?.code==='string'&&/^[A-Za-z0-9_-]{1,24}$/.test(body.code))code=' · '+body.code;}catch(e){}
  const message=res.status===409?'다른 기기에서 이미 저장한 자료입니다. 다시 불러오세요.':res.status===401||res.status===403?'로그인 또는 서버 수정 권한을 확인해 주세요.':res.status===400?'서버에서 저장 형식을 확인하지 못했어요.':'서버 요청 실패';
  throw Error(message+' ('+res.status+code+')');
 }
 const data=await res.json();if(!Array.isArray(data))throw Error('서버에서 예상과 다른 응답을 받았어요.');return data;
}
function decode(row){if(typeof row.value!=='string')throw Error('저장된 자료 형식이 올바르지 않습니다.');let obj;try{obj=JSON.parse(row.value);}catch{throw Error('저장된 자료를 읽지 못했어요.');}if(!validate(row.key,obj))throw Error('저장 자료 검증 실패. 기존 자료를 보호하기 위해 저장을 막았습니다.');return {raw:row.value,value:obj};}
async function loadCloud(){
 if(state.busy)return;state.busy=true;state.ready=false;controls();status('서버 장부 확인 중…');
 try{const all=new Map();for(const prefix of [DEL,AUC,BAK]){
   for(let offset=0;offset<50000;offset+=500){const qs='?select=key,value,shared&shared=eq.true&key=like.'+encodeURIComponent(prefix+'*')+'&order=key.asc&limit=500&offset='+offset;const rows=await request(qs);for(const row of rows){if(!row.key.startsWith(prefix)||all.has(row.key))throw Error('서버 자료의 범위를 확인할 수 없어요.');all.set(row.key,decode(row));}if(rows.length<500)break;if(offset===49500)throw Error('자료가 너무 많아 한 번에 불러오지 못했어요.');}
  }
  state.items=all;state.ready=true;state.backupWarning='';clearWriteRecovery();state.auctionDraft=[];state.restoreDraft=[];$('auction-preview').textContent='';$('restore-info').textContent='';status('서버 저장소 연결됨 · 자료 '+primaryItems().filter(([,x])=>!x.value.deleted).length+'건');refreshSeasonOptions();refreshCustomers();render();renderBackupHistory();
 }catch(e){status('서버 확인 실패 · 기존 기록 보호를 위해 저장 중지');showWriteRecovery(e.message+' · 서버를 다시 확인해 주세요.');if(!$('record-dialog')?.open)toast(e.message);render();renderBackupHistory();}
 finally{state.busy=false;controls();}
}
function requireReady(){if(!state.ready||state.busy){toast('서버 자료를 확인한 뒤 이용해 주세요.');return false;}return true;}
function backupRecord(targetKey,record,reason){
 const id=crypto.randomUUID();
 return {key:BAK+id,value:{schema:'sales-backup-v1',id,targetKey,record:JSON.parse(JSON.stringify(record)),backupAt:new Date().toISOString(),reason}};
}
function hasBackup(targetKey,record){const raw=JSON.stringify(record);return backupItems().some(([,x])=>x.value.targetKey===targetKey&&JSON.stringify(x.value.record)===raw);}
async function insertItems(items){
 if(!items.length)return;
 if(new Set(items.map(x=>x.key)).size!==items.length||items.some(x=>!validate(x.key,x.value)))throw Error('저장 또는 백업 자료 검증에 실패했어요.');
 const payload=items.map(x=>({key:x.key,shared:true,value:JSON.stringify(x.value)}));
 const rows=await request('',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(payload)});
 const returned=new Map(rows.map(row=>[row.key,row.value]));
 if(rows.length!==payload.length||payload.some(x=>returned.get(x.key)!==x.value))throw Error('서버 저장/백업 결과를 확인하지 못했어요. 다시 불러오세요.');
 for(const x of payload)state.items.set(x.key,{raw:x.value,value:JSON.parse(x.value)});
}
async function ensureBackup(targetKey,record,reason){
 if(hasBackup(targetKey,record))return;
 await insertItems([backupRecord(targetKey,record,reason)]);
}
async function writeItem(key,record,expected,reason='수정'){
 if(state.backupWarning)throw Error('이전 기록은 저장됐지만 새 버전 백업을 확인하지 못했습니다. 남은 변경을 중단했어요. 다시 불러오세요.');
 if(!validate(key,record))throw Error('기록 형식이 올바르지 않아요.');
 if(key.startsWith(BAK)){
  if(expected!==undefined)throw Error('자동 백업 이력은 덮어쓸 수 없어요.');
  return insertItems([{key,value:record}]);
 }
 if(expected===undefined){
  // 신규 기록과 최초 백업을 한 번의 원자적 INSERT로 저장합니다.
  return insertItems([{key,value:record},backupRecord(key,record,'신규 등록')]);
 }
 const previous=state.items.get(key);
 if(!previous||previous.raw!==expected)throw Error('현재 기록이 변경되었어요. 다시 불러오세요.');
 // 기존 기록과 정확히 동일한 원본이 확인되어야 수정/삭제를 시작합니다.
 try{await ensureBackup(key,previous.value,reason+' 전');}
 catch(e){throw Error('원본 자동 백업 실패로 '+reason+'을 중단했어요. '+e.message);}
 const raw=JSON.stringify(record);
 // Compare the JSONB string in PostgreSQL, not a URL-decoded IN filter.
 let rows=[],patchError=null;
 try{rows=await request('',{method:'POST',body:JSON.stringify({p_key:key,p_expected:expected,p_value:raw})},true);}
 catch(e){patchError=e;}
 // A dropped response must not trigger a blind overwrite or duplicate retry. Verify this single record on the server.
 if(rows.length!==1||rows[0].key!==key||rows[0].value!==raw){
  let current;try{const read=await request('?'+new URLSearchParams({key:'eq.'+key,shared:'eq.true',select:'key,value,shared'}).toString());if(read.length===1&&read[0].key===key)current=read[0].value;}catch(e){throw Error((patchError?.message||'수정 결과를 확인하지 못했어요.')+' 서버에서 기록을 다시 확인해 주세요.');}
  if(current!==raw){
   if(current===expected)throw Error(patchError?.message||'서버가 수정 요청을 반영하지 않았어요. 원본은 그대로 있습니다.');
   throw Error('서버 기록이 다른 기기에서 변경되었거나 확인되지 않아요. 다시 불러온 후 수정해 주세요.');
  }
 }
 state.items.set(key,{raw,value:record});
 if(!record.deleted){
  try{await ensureBackup(key,record,reason+' 후');}
  catch(e){state.backupWarning='변경된 기록은 저장됐고 기존 원본도 안전하게 백업되어 있지만, 새 버전 자동 백업 결과를 확인하지 못했어요. 다시 불러온 뒤 전체 서버 백업을 실행하세요.';}
 }
}
async function writes(operation,success){
 if(!requireReady())return false;state.busy=true;state.backupWarning='';controls();status('서버 저장 및 백업 중…');
 try{await operation();clearWriteRecovery();refreshSeasonOptions();refreshCustomers();render();renderBackupHistory();if(state.backupWarning){state.ready=false;status('저장 완료 · 새 백업 확인 필요');showWriteRecovery(state.backupWarning);toast(state.backupWarning);}else{status('서버 저장·백업 완료 · '+new Date().toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit'}));toast(success);}return true;}
 catch(e){state.ready=false;status('저장 결과 확인 필요 · 다시 불러오기');showWriteRecovery(e.message+' 서버 기록을 다시 확인해 주세요.');if(!$('record-dialog')?.open)toast(e.message);render();renderBackupHistory();return false;}
 finally{state.busy=false;controls();}
}
function yearNow(){return C.seasonOf(isoToday());}
function refreshSeasonOptions(){
 const y=yearNow(),sel=state.selectedYear??y;let years=new Set([sel,sel-1,y,y-1,y-2,y-3,y-4]);
 if(state.compareYear!=null)years.add(state.compareYear);
 for(const {value} of state.items.values())if(C.validDate(value.date))years.add(C.seasonOf(value.date));
 const available=[...years].filter(v=>Number.isInteger(v)&&v>=2000&&v<=2100).sort((a,b)=>b-a);
 const option=v=>'<option value="'+v+'">'+v+'–'+(v+1)+' 작기</option>';
 $('season-select').innerHTML=available.map(option).join('');
 $('season-select').value=String(sel);state.selectedYear=sel;
 // Both seasons use the same choices, except that a season cannot be compared to itself.
 const choices=available.filter(v=>v!==sel),wanted=state.compareYear??sel-1;
 state.compareYear=choices.includes(wanted)?wanted:choices.includes(sel-1)?sel-1:choices[0];
 const compareSelect=$('compare-season-select');
 if(compareSelect){compareSelect.innerHTML=choices.map(option).join('');compareSelect.value=String(state.compareYear);}
}
function refreshSeasonFilterVisibility(){
 const isSeason=state.tab==='season',label=$('season-filter-label'),row=$('season-compare-row');
 if(label)label.textContent=isSeason?'기준 작기':'조회 작기';
 if(row)row.hidden=!isSeason;
 const note=$('season-compare-note');if(note)note.hidden=!isSeason;
}
function refreshCustomers(){
 const vals=[...new Set(dataRows(DEL).map(r=>r.customer))].sort((a,b)=>a.localeCompare(b,'ko'));
 for(const id of ['customer-filter','compare-customer']){const old=$(id).value;$(id).innerHTML='<option value="all">전체 거래처</option>'+vals.map(v=>'<option value="'+escape(v)+'">'+escape(v)+'</option>').join('');$(id).value=vals.includes(old)?old:'all';}
 $('customers').innerHTML=vals.map(v=>'<option value="'+escape(v)+'"></option>').join('');
}
function setSeason(mode){
 state.preset=mode;const y=state.selectedYear,r=C.dateRange(y),d=isoToday(),m=Number(d.slice(5,7));
 let end=r.end;if(mode==='elapsed'&&(m>=10||m<=5)){let shifted=C.shiftYear(d,y-C.seasonOf(d));end=shifted<r.start?r.start:shifted>r.end?r.end:shifted;}
 for(const id of ['range-start','range-end']){$(id).min=r.start;$(id).max=r.end;}
 $('range-start').value=r.start;$('range-end').value=end;$('season-limits').textContent='작기: '+r.start+' ~ '+r.end;updatePresets();render();
}
function updatePresets(){document.querySelectorAll('[data-preset]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.preset===state.preset)));}
function period(){let a=$('range-start').value,b=$('range-end').value,r=C.dateRange(state.selectedYear??yearNow());let valid=C.validDate(a)&&C.validDate(b)&&a<=b&&a>=r.start&&b<=r.end;$('range-error').hidden=valid;return {a,b,valid};}
const within=(r,a,b)=>r.date>=a&&r.date<=b;
const currentRecords=(a,b)=>dataRows(DEL).filter(r=>within(r,a,b));
const currentAuctions=(a,b)=>dataRows(AUC).filter(r=>within(r,a,b));
function metric(label,val,cls=''){return '<div class="panel metric"><span>'+label+'</span><strong class="'+cls+'">'+val+'</strong></div>';}
function render(){
 const {a,b,valid}=period();if(!valid){$('delivery-totals').innerHTML='';const receivable=$('receivable-by-customer');if(receivable){receivable.hidden=true;receivable.innerHTML='';}$('delivery-list').innerHTML='<div class="empty">조회 기간을 확인해 주세요.</div>';$('market-body').innerHTML='';$('auction-list').innerHTML='';$('market-chart').innerHTML='';$('compare-body').innerHTML='';$('compare-totals').innerHTML='';$('compare-chart').innerHTML='';$('diff-detail').innerHTML='';$('season-body').innerHTML='';$('season-chart').innerHTML='';return;}
 if(state.tab==='deliveries')renderDeliveries(a,b);
 if(state.tab==='market')renderMarket(a,b);
 if(state.tab==='compare')renderCompare(a,b);
 if(state.tab==='season')renderSeason(a,b);
}
// Group only the displayed period's records; use the same paid/null rules as the ledger.
function customerReceivables(records){
 const groups=new Map();
 for(const r of records){if(!groups.has(r.customer))groups.set(r.customer,[]);groups.get(r.customer).push(r);}
 return [...groups].map(([customer,items])=>({customer,...C.deliveryTotals(items)}))
   .filter(r=>r.due>0||r.unknown>0).sort((x,y)=>y.due-x.due||y.unknown-x.unknown||x.customer.localeCompare(y.customer,'ko'));
}
function renderCustomerReceivables(records,customer){
 const panel=$('receivable-by-customer');if(!panel)return;
 panel.hidden=customer!=='all'||!records.length;panel.innerHTML='';
 if(panel.hidden)return;
 const rows=customerReceivables(records),unknown=rows.some(r=>r.unknown>0);
 panel.innerHTML='<h3>거래처별 미수금</h3>'+(rows.length?'<table><thead><tr><th scope="col">거래처</th><th scope="col">미수금</th>'+(unknown?'<th scope="col">입금 미확인</th>':'')+'</tr></thead><tbody>'+rows.map(r=>'<tr><td>'+escape(r.customer)+'</td><td class="negative"><strong>'+won(r.due)+'</strong></td>'+(unknown?'<td>'+won(r.unknown)+'</td>':'')+'</tr>').join('')+'</tbody></table>':'<div class="empty">이 기간 미수금이 없어요.</div>');
}
function renderDeliveries(a,b){
 let customer=$('customer-filter').value;const records=currentRecords(a,b).filter(r=>customer==='all'||r.customer===customer),t=C.deliveryTotals(records),has=records.length>0;
 $('delivery-totals').innerHTML='<div class="panel metric receivable-primary"><span>기간 미수금</span><strong class="negative">'+(has?won(t.due):'—')+'</strong></div>'+metric('기간 납품금액',has?won(t.amount):'—')+metric('입금 확인액',has?won(t.received):'—','positive')+metric('기간 납품량',has?fmt(t.kg)+' kg':'—')+(t.unknown?'<div class="panel" style="grid-column:1/-1">입금 미확인 (미수금 합계 제외): <strong>'+won(t.unknown)+'</strong></div>':'');
 renderCustomerReceivables(records,customer);
 const f=$('paid-filter').value,list=records.filter(r=>f==='all'||(f==='paid'?r.paid===true:f==='unpaid'?r.paid===false:r.paid===null)).sort((x,y)=>y.date.localeCompare(x.date)||String(y.updatedAt||'').localeCompare(String(x.updatedAt||'')));
 $('delivery-list').innerHTML=list.length?list.map(r=>{const kg=r.lines.reduce((s,l)=>s+l.kg,0),badge=r.paid===true?'입금완료':r.paid===false?'미입금':'미확인';const cls=r.paid===true?'paid':r.paid===false?'unpaid':'unknown';return '<article class="panel entry"><div class="row"><div><strong>'+escape(r.date)+'</strong><div class="muted">'+escape(r.customer)+'</div></div><div class="money">'+won(r.total)+'<div class="muted">'+fmt(kg)+' kg</div></div></div><details><summary>품종·등급별 내역</summary>'+r.lines.map(l=>'<div class="detail-row"><span>'+escape(l.variety)+' '+escape(l.grade)+'</span><span>'+fmt(l.kg)+'kg · '+(l.unit==null?'단가 미확인':fmt(l.unit)+'원/kg')+'</span></div>').join('')+(r.memo?'<p class="muted">'+escape(r.memo)+'</p>':'')+'</details><div class="entry-footer"><label class="check-label"><input data-check="'+escape(r.key)+'" type="checkbox" '+(r.paid===true?'checked':'')+' '+(!state.ready||state.busy?'disabled':'')+'> 입금 확인 <span class="badge '+cls+'">'+badge+'</span></label><div class="entry-actions"><button data-action="edit" data-key="'+escape(r.key)+'" type="button">수정</button><button data-action="remove" data-key="'+escape(r.key)+'" type="button">삭제</button></div></div></article>';}).join(''):'<div class="panel empty">'+(state.ready?'해당 기간 납품 기록이 없어요.':'서버 자료를 먼저 확인해 주세요.')+'</div>';
}
// The default delivery customer is a per-account, per-browser preference, not a ledger record.
function pinKey(){return 'farm-delivery-pinned-customer-v1:'+String(sbSession?.email||'').toLowerCase();}
function readPinnedCustomer(){
 if(!sbSession?.email)return '';
 try{const value=localStorage.getItem(pinKey());return typeof value==='string'&&value.length<=100?value.trim():'';}catch{return '';}
}
function writePinnedCustomer(value){
 if(!sbSession?.email)return false;
 try{if(value)localStorage.setItem(pinKey(),value);else localStorage.removeItem(pinKey());return true;}catch{return false;}
}
function refreshCustomerPin(){
 if(!$('record-pin-customer')||!$('record-pin-status'))return;
 const pinned=readPinnedCustomer(),current=$('record-customer').value.trim();
 $('record-pin-customer').checked=!!pinned&&current===pinned;
 $('record-pin-status').textContent=pinned?'고정 납품처: '+pinned+' · 다른 납품처도 직접 입력할 수 있어요.':'고정하면 새 기록에 자동 입력됩니다.';
}
$('record-customer').addEventListener('input',refreshCustomerPin);
$('record-pin-customer')?.addEventListener('change',()=>{
 const current=$('record-customer').value.trim(),checked=$('record-pin-customer').checked;
 if(checked&&(!current||current.length>100)){refreshCustomerPin();$('record-pin-status').textContent='먼저 납품처를 선택하거나 입력해 주세요.';return;}
 const ok=writePinnedCustomer(checked?current:'');
 refreshCustomerPin();
 if(!ok)$('record-pin-status').textContent='이 브라우저에 납품처 고정을 저장하지 못했어요.';
});
function createInputLine(l={variety:'금실',grade:'특',kg:'',unit:''}){
 const el=document.createElement('div');el.className='input-line';
 const options=(arr,value)=>[...new Set([...arr,value].filter(Boolean))].map(v=>'<option '+(v===value?'selected ':'')+'value="'+escape(v)+'">'+escape(v)+'</option>').join('');
 // Editing a record with a stored 1kg rate reconstructs the package quote, without changing the saved rate.
 const basis=l.unit!=null&&l.unit!==''&&Number(l.unit)*2>Number.MAX_SAFE_INTEGER?'1':'2';
 const quote=l.unit==null||l.unit===''?'':Number(l.unit)*Number(basis);
 el.innerHTML='<div class="line-header"><strong>품종·등급</strong><button type="button" data-remove-line>삭제</button></div><div class="grid2"><label>품종<select data-field="variety">'+options(['금실','설향','킹스베리','비타킹','기타'],l.variety)+'</select></label><label>등급<select data-field="grade">'+options(['특','상','중','소','기타'],l.grade)+'</select></label><label>수량 (kg)<input data-field="kg" type="number" min=".001" step=".001" inputmode="decimal" value="'+escape(l.kg)+'" required></label><label>단가 기준<select data-field="basis" data-previous-basis="'+basis+'"><option value="2" '+(basis==='2'?'selected':'')+'>2kg당</option><option value="1" '+(basis==='1'?'selected':'')+'>1kg당</option></select></label><label>받은 단가 (원)<input data-field="unit" type="number" min="0" step="any" inputmode="decimal" value="'+escape(quote)+'" '+(l.unit==null?'placeholder="기존 단가 미확인"':'placeholder="예: 36000" required')+'></label><div class="unit-preview"><span>1kg당 환산</span><strong data-unit-preview>—</strong></div></div>';
 $('record-lines').append(el);subtotal();
}
const normalizeQuote=C.unitPricePerKg||((quote,basis)=>{if(String(quote).trim()===''||!['1','2'].includes(String(basis)))return null;const n=Number(quote);return Number.isFinite(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER?n/Number(basis):null;});
function formLines(){return [...$('record-lines').querySelectorAll('.input-line')].map(e=>{let val=k=>e.querySelector('[data-field="'+k+'"]').value;return {variety:val('variety'),grade:val('grade'),kg:Number(val('kg')),unit:normalizeQuote(val('unit'),val('basis'))};});}
function sameQuantityPrices(a,b){return Array.isArray(b)&&a.length===b.length&&a.every((l,i)=>l.kg===b[i].kg&&l.unit===(b[i].unit??null));}
function subtotal(){
 const lines=formLines();[...$('record-lines').querySelectorAll('.input-line')].forEach((e,i)=>{e.querySelector('[data-unit-preview]').textContent=lines[i].unit==null?'—':fmt(lines[i].unit)+'원';});
 const old=state.editing?state.items.get(state.editing)?.value:null;const missing=lines.some(l=>l.unit==null);$('record-total').textContent=missing?(old&&sameQuantityPrices(lines,old.lines)?won(old.total)+' (기존 금액)':'단가 입력 후 계산'):won(lines.reduce((s,l)=>s+l.kg*l.unit,0));
}
function changeQuoteBasis(e){
 const select=e.target;if(select.dataset.field!=='basis')return;
 const input=select.closest('.input-line').querySelector('[data-field="unit"]'),old=select.dataset.previousBasis||'2',newBasis=select.value;
 const unit=normalizeQuote(input.value,old);
 if(unit!==null){const quote=unit*Number(newBasis);if(quote<=Number.MAX_SAFE_INTEGER)input.value=String(quote);else{select.value=old;toast('환산 단가가 너무 커요.');return;}}
 select.dataset.previousBasis=newBasis;
}
function openRecord(key){
 if(!requireReady())return;const rec=key?state.items.get(key)?.value:null;if(key&&!rec)return;
 state.editing=key||null;state.editingRaw=key?state.items.get(key)?.raw:null;state.recordDraftId=key?null:crypto.randomUUID();state.recordConflict=false;if($('record-reload'))$('record-reload').hidden=true;controls();$('record-title').textContent=key?'납품 기록 수정':'납품 기록';$('record-error').textContent='';
 const p=period(),r=C.dateRange(state.selectedYear);$('record-date').min=r.start;$('record-date').max=r.end;$('record-date').value=rec?.date||(isoToday()>=r.start&&isoToday()<=r.end?isoToday():p.b);
 $('record-customer').value=rec?.customer??readPinnedCustomer();refreshCustomerPin();$('record-paid').checked=rec?.paid===true;$('record-memo').value=rec?.memo||'';$('record-lines').innerHTML='';
 (rec?.lines||[undefined]).forEach(l=>createInputLine(l));$('record-dialog').showModal();$('record-date').focus();
}
$('record-lines').addEventListener('input',e=>{if(e.target.dataset.field==='basis')return;subtotal();});$('record-lines').addEventListener('change',e=>{changeQuoteBasis(e);subtotal();});
$('record-lines').addEventListener('click',e=>{const b=e.target.closest('[data-remove-line]');if(b&&$('record-lines').children.length>1){b.closest('.input-line').remove();subtotal();}});
$('record-new').addEventListener('click',()=>openRecord());$('add-line').addEventListener('click',()=>{if($('record-lines').children.length<50)createInputLine();});
$('record-form').addEventListener('submit',async e=>{
 e.preventDefault();if(!requireReady()||state.recordConflict||confirmResolver)return;const lines=formLines(),date=$('record-date').value,customer=$('record-customer').value.trim(),r=C.dateRange(state.selectedYear);
 const old=state.editing?state.items.get(state.editing):null;
 if(state.editing&&(!old||old.raw!==state.editingRaw||old.value.deleted)){state.recordConflict=true;controls();$('record-error').textContent='서버 기록이 변경되었어요. 창을 닫고 최신 기록을 다시 수정해 주세요.';return;}
 if(!C.seasonContains(date)||date<r.start||date>r.end||!customer||lines.some(l=>!Number.isFinite(l.kg)||l.kg<=0||(l.unit!=null&&(!Number.isFinite(l.unit)||l.unit<0)))){$('record-error').textContent='날짜, 납품처, 수량과 단가를 확인하세요.';return;}
 const missing=lines.some(l=>l.unit==null);
 if(missing&&(!old||!sameQuantityPrices(lines,old.value.lines))){$('record-error').textContent='단가를 모두 입력해 주세요. 기존 단가 미확인 기록의 수량이나 단가를 바꿀 때는 정확한 전체 금액이 필요해요.';return;}
 const paid=$('record-paid').checked?true:old?.value.paid===null?null:false;
 const id=old?.value.id||state.recordDraftId||crypto.randomUUID(),key=state.editing||DEL+id,now=new Date().toISOString(),record={id,date,customer,lines,total:missing?old.value.total:Math.round(lines.reduce((s,l)=>s+l.kg*l.unit,0)),paid,paidAt:paid===true?(old?.value.paidAt||now):null,memo:$('record-memo').value.trim(),createdAt:old?.value.createdAt||now,updatedAt:now};
 if(!C.checkRecord(record)){$('record-error').textContent='입력한 내용을 확인하세요.';return;}
 if(old&&!await askConfirm('이 납품 기록을 수정하시겠습니까?\n기존 기록 '+old.value.date+' · '+old.value.customer+' · '+won(old.value.total)+'\n수정 후 '+record.date+' · '+record.customer+' · '+won(record.total)+'\n원본은 자동 백업됩니다.','납품 기록 수정','수정 저장'))return;
 const ok=await writes(()=>writeItem(key,record,old?.raw,'수정'),'납품 기록을 저장했어요.');if(ok){$('record-dialog').close();state.editing=null;state.editingRaw=null;state.recordDraftId=null;state.recordConflict=false;}
});
async function reloadRecordServer(){
 await loadCloud();
 if(!state.ready)return;
 if(state.editing&&state.items.get(state.editing)?.raw!==state.editingRaw){
  state.recordConflict=true;controls();$('record-error').textContent='최신 서버 기록을 확인했어요. 이미 수정되었을 수 있으니 창을 닫고 해당 기록을 다시 열어 주세요.';return;
 }
 if(!state.editing&&state.recordDraftId&&state.items.has(DEL+state.recordDraftId)){
  $('record-dialog').close();state.recordDraftId=null;toast('이 기록은 이미 서버에 저장되어 있어요.');return;
 }
 $('record-error').textContent='서버 확인 완료. 수정 내용을 다시 저장할 수 있어요.';
 if($('record-reload'))$('record-reload').hidden=true;controls();
}
$('record-reload')?.addEventListener('click',reloadRecordServer);
$('record-dialog').addEventListener('cancel',e=>{if(state.busy)e.preventDefault();});
$('write-recovery-reload')?.addEventListener('click',loadCloud);
$('delivery-list').addEventListener('change',async e=>{
 const k=e.target.dataset.check;if(!k)return;const old=state.items.get(k);if(!old)return;
 if(!requireReady()){e.target.checked=old.value.paid===true;return;}
 const checked=e.target.checked;e.target.checked=old.value.paid===true;
 if(!await askConfirm(old.value.date+' '+old.value.customer+' '+won(old.value.total)+'\n입금 상태를 '+(checked?'입금완료':'미입금')+'로 변경하시겠습니까?\n원본은 자동 백업됩니다.','입금 상태 변경','변경하기')){e.target.checked=old.value.paid===true;return;}
 const rec={...old.value,paid:checked,paidAt:checked?new Date().toISOString():null,updatedAt:new Date().toISOString()};
 const ok=await writes(()=>writeItem(k,rec,old.raw,'입금 상태 변경'),'입금 상태를 저장했어요.');if(!ok)render();
});
$('delivery-list').addEventListener('click',async e=>{
 const b=e.target.closest('[data-action]');if(!b||!requireReady())return;const key=b.dataset.key,old=state.items.get(key);if(!old)return;
 if(b.dataset.action==='edit')return openRecord(key);
 if(b.dataset.action==='remove'&&await askConfirm(old.value.date+' '+old.value.customer+' 납품 기록을 삭제하시겠습니까?\n원본은 자동 백업되며 백업 이력에서 복구할 수 있어요.','납품 기록 삭제','삭제하기'))await writes(()=>writeItem(key,{...old.value,deleted:true,updatedAt:new Date().toISOString()},old.raw,'납품 삭제'),'납품 기록을 삭제했어요.');
});
function dateMap(aucs){const map=new Map();for(const r of aucs){let item=map.get(r.date)||{};item[r.corp]=r;map.set(r.date,item);}return map;}
function marketData(a,b,mode){const map=dateMap(currentAuctions(a,b));return C.days(a,b).map(date=>{const r=map.get(date)||{};return {date,seoul:C.avg(r.seoul?.[mode]),central:C.avg(r.central?.[mode]),market:C.avg(C.combined([r.seoul?.[mode],r.central?.[mode]])),complete:!!(r.seoul?.[mode]?.kg&&r.central?.[mode]?.kg)};});}
function renderMarket(a,b){
 const mode=$('grade-filter').value,data=marketData(a,b,mode),present=data.filter(d=>d.market!=null||d.seoul!=null||d.central!=null);
 $('market-body').innerHTML=present.length?present.map(d=>'<tr><td>'+short(d.date)+'</td><td>'+avg(d.seoul)+'</td><td>'+avg(d.central)+'</td><td><strong>'+avg(d.market)+'</strong>'+(d.complete?'':'*')+'</td></tr>').join(''):'<tr><td colspan="4" class="empty">등록된 경매 자료 없음</td></tr>';
 priceChart('market-chart',data,[{key:'seoul',label:'서울청과',color:'#C23B3B'},{key:'central',label:'중앙청과',color:'#B48628'},{key:'market',label:'통합 평균',color:'#4C7A5D'}],'market');
 $('auction-list').innerHTML=currentAuctions(a,b).sort((a,b)=>b.date.localeCompare(a.date)||a.corp.localeCompare(b.corp)).map(r=>{const g=r[mode];return '<div class="panel"><div class="row"><strong>'+escape(r.date)+' '+corporation(r.corp)+'</strong><button data-auc-delete="'+escape(r.key)+'" type="button">삭제</button></div><div class="muted">'+escape(r.fileName||'엑셀')+'</div><div class="detail-row"><span>거래중량 · 등록행</span><span>'+fmt(g.kg)+'kg · '+fmt(g.rowCount)+'행</span></div><div class="detail-row"><span>가중평균</span><strong>'+avg(C.avg(g))+'원/kg</strong></div><details><summary>가격 통계 (거래행 기준)</summary><div class="detail-row"><span>최빈수 / 중위수</span><span>'+avg(g.mode)+' / '+avg(g.median)+'</span></div><div class="detail-row"><span>기하평균</span><span>'+avg(g.geometric)+'</span></div><div class="detail-row"><span>최저 / 최고</span><span>'+avg(g.min)+' / '+avg(g.max)+'</span></div><p class="muted">IQR 이상치 표시: '+fmt(g.outliers||0)+'행 (평균 계산에서 제외하지 않음)</p></details></div>';}).join('')||'<p class="empty">등록 내역 없음</p>';
}
$('auction-list').addEventListener('click',async e=>{const b=e.target.closest('[data-auc-delete]');if(!b||!requireReady())return;const key=b.dataset.aucDelete,old=state.items.get(key);if(old&&await askConfirm(old.value.date+' '+corporation(old.value.corp)+' 경매 자료를 삭제하시겠습니까?\n원본은 자동 백업되어 복구할 수 있어요.'))await writes(()=>writeItem(key,{...old.value,deleted:true,updatedAt:new Date().toISOString()},old.raw,'경매 삭제'),'경매 자료를 삭제했어요.');});
// Files are parsed locally. Release the selected files and previews after a finished/closed import.
function clearAuctionImport(){
 state.fileDraft=[];state.auctionDraft=[];$('auction-files').value='';$('file-items').innerHTML='';$('auction-preview').innerHTML='';controls();
}
$('auction-import').addEventListener('click',()=>{if(!requireReady())return;clearAuctionImport();$('import-dialog').showModal();});
$('import-dialog').addEventListener('cancel',e=>{if(state.busy)e.preventDefault();});
$('import-dialog').addEventListener('close',()=>{if(!state.busy)clearAuctionImport();});
$('auction-files').addEventListener('change',()=>{
 state.auctionDraft=[];state.fileDraft=[...$('auction-files').files].slice(0,30);$('auction-preview').innerHTML='';const p=period(),defaultDate=C.seasonContains(isoToday())&&within({date:isoToday()},p.a,p.b)?isoToday():p.b;
 $('file-items').innerHTML=state.fileDraft.map((f,i)=>'<div class="panel file-item"><strong>'+escape(f.name)+'</strong><label>경매일 (직접 확인)<input data-file-date="'+i+'" type="date" required value="" placeholder="'+escape(defaultDate)+'"></label></div>').join('');
 if($('auction-files').files.length>30)toast('한 번에 30개 파일까지 선택할 수 있어요.');controls();
});
$('file-items').addEventListener('change',()=>{state.auctionDraft=[];$('auction-preview').innerHTML='';controls();});
$('auction-analyze').addEventListener('click',async()=>{
 if(!requireReady()||!state.fileDraft.length){toast('엑셀 파일을 먼저 선택하세요.');return;}
 state.busy=true;state.auctionDraft=[];controls();$('auction-preview').textContent='엑셀 분석 중…';
 try{
  const staged=new Map(),messages=[];
  for(let i=0;i<state.fileDraft.length;i++){
   const f=state.fileDraft[i],date=$('file-items').querySelector('[data-file-date="'+i+'"]').value;
   if(!C.seasonContains(date))throw Error(f.name+'의 경매일을 지정해 주세요.');
   if(!/\.xlsx$/i.test(f.name)||f.size>20*1024*1024)throw Error('20MB 이하 .xlsx 파일만 등록할 수 있어요.');
   const rows=await C.xlsxRows(await f.arrayBuffer()),groups=C.parseAuctionRows(rows,date);
   for(const group of groups){const fingerprint=await C.fingerprint(group.canonical),key=AUC+date+'-'+group.corp;
    const existing=state.items.get(key);const record={date,corp:group.corp,all:group.all,special:group.special,fingerprint,fileName:f.name,updatedAt:new Date().toISOString()};
    if(staged.has(key)){if(staged.get(key).record.fingerprint!==fingerprint)throw Error(date+' '+corporation(group.corp)+' 파일이 두 개 이상이고 내용이 다릅니다. 한 파일씩 확인해 주세요.');continue;}
    const sameOther=[...state.items.values()].some(({value:v})=>!v.deleted&&v.corp===group.corp&&v.date!==date&&v.fingerprint===fingerprint)||[...staged.values()].some(v=>v.record.corp===group.corp&&v.record.date!==date&&v.record.fingerprint===fingerprint);
    if(sameOther)throw Error(f.name+'과 동일한 거래 자료가 다른 날짜에 이미 등록되어 있습니다. 날짜를 확인해 주세요.');
    const action=existing&&!existing.value.deleted?(existing.value.fingerprint===fingerprint?'same':'replace'):existing?'restore':'add';
    staged.set(key,{key,record,expected:existing?.raw,action});messages.push({record,action});
   }
  }
  state.auctionDraft=[...staged.values()];$('auction-preview').innerHTML=messages.map(({record:r,action})=>'<div class="panel"><strong>'+escape(r.date)+' '+corporation(r.corp)+'</strong><p class="muted">'+(action==='same'?'이미 등록됨 · 건너뜀':action==='replace'?'기존 자료와 다름 · 교체 확인 필요':action==='restore'?'삭제된 자료 · 복구 확인 필요':'신규 등록')+'</p><div class="detail-row"><span>금실 전체</span><span>'+fmt(r.all.kg)+'kg · '+avg(C.avg(r.all))+'원/kg</span></div><div class="detail-row"><span>금실 특</span><span>'+fmt(r.special.kg)+'kg · '+avg(C.avg(r.special))+'원/kg</span></div></div>').join('');
 }catch(e){state.auctionDraft=[];$('auction-preview').textContent=e.message;}
 finally{state.busy=false;controls();}
});
$('auction-save').addEventListener('click',async()=>{
 if(!requireReady())return;const list=state.auctionDraft.filter(x=>x.action!=='same');if(!list.length)return;
 const n=list.filter(x=>x.action==='replace'||x.action==='restore').length;
 if(!await askConfirm(list.length+'개 날짜·법인 자료를 등록할까요?'+(n?' 기존 또는 삭제된 자료 '+n+'개를 새 검토 내용으로 교체하며 원본을 자동 백업합니다.':'')))return;
 const ok=await writes(async()=>{for(const x of list)await writeItem(x.key,x.record,x.expected,'경매 자료 교체');},'경매 자료를 서버에 저장했어요.');
 if(ok){clearAuctionImport();$('import-dialog').close();}
});
function comparison(a,b,customer=$('compare-customer').value){return C.comparison(dataRows(DEL),dataRows(AUC),a,b,customer);}
function compTotals(data){const e=data.filter(d=>d.diff!=null),kg=e.reduce((s,d)=>s+d.kg,0),diff=e.reduce((s,d)=>s+d.diff,0);return {kg,diff:e.length?diff:null,days:e.length};}
function renderCompare(a,b){
 const data=comparison(a,b),t=compTotals(data);$('compare-totals').innerHTML=metric('비교 가능 납품량',t.days?fmt(t.kg)+' kg':'—')+metric('기간 누적 차액',signed(t.diff),t.diff<0?'negative':'positive');priceChart('compare-chart',data,[{key:'delivery',label:'실제 납품가',color:'#C23B3B'},{key:'market',label:'경매 통합평균',color:'#4C7A5D'}],'compare');
 const relevant=data.filter(d=>d.delivery!=null||d.market!=null||d.unknownKg>0);
 $('compare-body').innerHTML=relevant.map(d=>'<tr><td>'+short(d.date)+'</td><td>'+avg(d.delivery)+'</td><td>'+avg(d.market)+(d.market!=null&&!d.complete?'*':'')+'</td><td class="'+(d.diff==null?'':d.diff>=0?'positive':'negative')+'">'+(d.diff==null?'—':signed(d.delivery-d.market))+'</td></tr>').join('')||'<tr><td colspan="4" class="empty">비교 자료가 없어요.</td></tr>';
 $('diff-detail').innerHTML=data.filter(d=>d.diff!=null).map(d=>'<div class="detail-row"><span>'+escape(d.date)+' · '+fmt(d.kg)+'kg</span><strong class="'+(d.diff>=0?'positive':'negative')+'">'+signed(d.diff)+'</strong></div>').join('')||'<div class="empty">동일 날짜의 비교 가능한 자료가 없어요.</div>';
}
function seasonSummary(a,b){
 const r=currentRecords(a,b),t=C.deliveryTotals(r),q=compTotals(comparison(a,b,'all')),aucs=currentAuctions(a,b),bothDates=new Set(aucs.filter(x=>x.special.kg>0).map(x=>x.date));
 return {rows:r,kg:r.length?t.kg:null,amount:r.length?t.amount:null,unit:r.length&&t.kg?t.amount/t.kg:null,diff:q.diff,market:aucs.length?C.avg(C.combined(aucs.map(x=>x.special))):null,marketDays:bothDates.size};
}
function renderSeason(a,b){
 const year=state.selectedYear,compareYear=state.compareYear??year-1,offset=compareYear-year;
 const pa=C.shiftYear(a,offset),pb=C.shiftYear(b,offset),first=seasonSummary(a,b),last=seasonSummary(pa,pb);
 $('season-current').innerHTML=year+'–'+String(year+1).slice(2)+'<br>'+short(a)+'~'+short(b);$('season-previous').innerHTML=compareYear+'–'+String(compareYear+1).slice(2)+'<br>'+short(pa)+'~'+short(pb);
 const fields=[['납품량','kg',n=>fmt(n)+'kg'],['납품금액','amount',won],['평균 납품단가','unit',n=>avg(n)+'원/kg'],['금실 특 경매 평균가','market',n=>avg(n)+'원/kg'],['경매 등록 날짜','marketDays',n=>fmt(n)+'일'],['금실 특 납품·경매 차액','diff',signed]];
 $('season-body').innerHTML=fields.map(([label,k,f])=>'<tr><td>'+label+'</td>'+[first,last].map(x=>'<td>'+(x[k]==null||(k==='marketDays'&&!x[k])?'자료 없음':f(x[k]))+'</td>').join('')+'</tr>').join('');
 seasonChart(first.rows,last.rows,year,compareYear,$('season-metric').value);
}
function seasonChart(a,b,yr,compareYr,metric){
 const box=$('season-chart'),months=[10,11,12,1,2,3,4,5],factor=metric==='amount'?10000:1,unit=metric==='amount'?'만원':'kg';
 const sum=(r,m)=>{const x=r.filter(d=>Number(d.date.slice(5,7))===m);return x.length?C.deliveryTotals(x)[metric]/factor:null;};
 const data=months.map(m=>({m,a:sum(a,m),b:sum(b,m)})),max=Math.max(1,...data.flatMap(d=>[d.a,d.b]).filter(n=>n!=null)),step=Math.pow(10,Math.floor(Math.log10(max))),hi=Math.ceil(max/step)*step;
 const w=Math.max(285,box.clientWidth||320),h=220,l=42,top=20,r=6,bottom=27,hh=h-top-bottom,dx=(w-l-r)/8,by=n=>top+hh*(1-n/hi);
 let s='<text x="'+l+'" y="12" font-size="11" fill="#62695e">'+unit+'</text>';
 for(let i=0;i<=4;i++){const v=hi*i/4,y=by(v);s+='<line x1="'+l+'" y1="'+y+'" x2="'+(w-r)+'" y2="'+y+'" stroke="#E3D9C4"/><text x="'+(l-4)+'" y="'+(y+4)+'" font-size="11" fill="#62695e" text-anchor="end">'+fmt(Math.round(v))+'</text>'}
 data.forEach((d,i)=>{let x=l+(i+.5)*dx;s+='<text x="'+x+'" y="'+(h-6)+'" text-anchor="middle" font-size="11" fill="#62695e">'+d.m+'월</text>';[['a','#C23B3B',-1,yr],['b','#4C7A5D',1,compareYr]].forEach(([k,color,side,startYear])=>{if(d[k]==null)return;let bw=Math.min(19,dx*.31);s+='<rect x="'+(x+(side<0?-bw-1:1))+'" y="'+by(d[k])+'" width="'+bw+'" height="'+(hh*d[k]/hi)+'" fill="'+color+'" rx="2"><title>'+(d.m<10?startYear+1:startYear)+'년 '+d.m+'월 '+fmt(d[k])+unit+'</title></rect>';});});
 box.innerHTML='<div class="legend"><span><i style="background:#C23B3B"></i>'+yr+'–'+String(yr+1).slice(2)+'</span><span><i style="background:#4C7A5D"></i>'+compareYr+'–'+String(compareYr+1).slice(2)+'</span></div><svg class="season-graph" viewBox="0 0 '+w+' '+h+'" role="img" aria-label="'+yr+'–'+(yr+1)+' 작기와 '+compareYr+'–'+(compareYr+1)+' 작기의 월별 비교">'+s+'</svg><p class="muted">선택 기간에 등록된 월만 표시합니다. 자료가 없는 월은 막대를 그리지 않습니다.</p>';
}
function priceChart(id,data,series,which){
 const host=$(id);if(!data.length){host.innerHTML='<p class="empty">조회 기간 자료 없음</p>';return;}
 const vals=data.flatMap(d=>series.map(s=>d[s.key])).filter(n=>n!=null&&Number.isFinite(n));
 const max=Math.max(1000,...vals),min=Math.min(max,...vals),delta=Math.max(1000,max-min),step=Math.pow(10,Math.floor(Math.log10(delta)))/2;
 const lo=Math.max(0,Math.floor((min-step*.4)/step)*step),hi=Math.max(lo+step*2,Math.ceil((max+step*.4)/step)*step),hh=188,top=16,h=232;
 const y=n=>top+hh*(hi-n)/(hi-lo);
 let axis='<text x="55" y="10" font-size="10" fill="#62695e" text-anchor="end">원/kg</text>';
 const tstep=Math.max(step,Math.ceil((hi-lo)/step/4)*step);
 for(let v=lo;v<=hi+.0001;v+=tstep)axis+='<text x="55" y="'+(y(v)+4)+'" font-size="11" fill="#62695e" text-anchor="end">'+avg(v)+'</text>';
 host.innerHTML='<div class="chart-head"><span class="muted" data-visible></span><div class="chart-controls"><button type="button" data-zoom="-1" aria-label="축소">−</button><button type="button" data-zoom="1" aria-label="확대">＋</button></div></div><div class="legend">'+series.map(s=>'<span><i style="background:'+s.color+'"></i>'+s.label+'</span>').join('')+'</div><div class="graph-row"><svg class="fixed-axis" width="57" height="'+h+'" aria-hidden="true">'+axis+'</svg><div class="graph-scroll"><svg height="'+h+'" role="img" aria-label="일별 시세 차트, 좌우로 움직여 조회"></svg></div></div><div class="chart-detail" aria-live="polite">점이 있는 날만 실제 시세입니다. 그래프를 눌러 날짜별 금액을 확인하세요.</div>';
 const sc=host.querySelector('.graph-scroll'),svg=sc.querySelector('svg'),vis=host.querySelector('[data-visible]'),detail=host.querySelector('.chart-detail');
 let width=0,pad=14,dx=39,zoom=state.zoom[which]||39,selected=null;
 function indexAt(px){return Math.max(0,Math.min(data.length-1,Math.round((px-pad)/dx)));}
 function updateVisible(){if(!width)return;const a=indexAt(sc.scrollLeft),b=indexAt(sc.scrollLeft+sc.clientWidth);vis.textContent=short(data[a].date)+' ~ '+short(data[b].date);}
 function showPoint(i){selected=i;const d=data[i];let text=d.date+' · '+series.map(s=>s.label+' '+(d[s.key]==null?'자료 없음':avg(d[s.key])+'원/kg')).join(' · ');if(which==='compare'&&d.diff!=null)text+=' · 차액 '+signed(d.delivery-d.market)+'/kg';if(d.market!=null&&!d.complete)text+=' · 한 법인만 등록됨';detail.textContent=text;const guide=svg.querySelector('[data-guide]');if(guide){const x=data.length===1?width/2:pad+i*dx;guide.setAttribute('x1',String(x));guide.setAttribute('x2',String(x));guide.setAttribute('visibility','visible');}}
 function draw(center=null,screenX=null){
  width=Math.max(sc.clientWidth||240,(data.length-1)*zoom+pad*2);dx=data.length>1?(width-pad*2)/(data.length-1):width/2;const x=i=>data.length===1?width/2:pad+i*dx;
  svg.setAttribute('width',String(width));svg.setAttribute('viewBox','0 0 '+width+' '+h);
  let s='';for(let v=lo;v<=hi+.0001;v+=tstep)s+='<line x1="0" x2="'+width+'" y1="'+y(v)+'" y2="'+y(v)+'" stroke="#E3D9C4"/>';
  const tickEvery=Math.max(1,Math.ceil(65/dx));data.forEach((d,i)=>{if(i%tickEvery===0||data.length===1)s+='<text x="'+x(i)+'" y="'+(h-9)+'" fill="#62695e" font-size="11" text-anchor="'+(i===0?'start':'middle')+'">'+short(d.date)+'</text>'});
  for(const se of series){let path='',prev=false;data.forEach((d,i)=>{const v=d[se.key];if(!Number.isFinite(v))return;path+=(prev?'L':'M')+x(i)+' '+y(v)+' ';prev=true;});s+='<path d="'+path+'" fill="none" stroke="'+se.color+'" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>';data.forEach((d,i)=>{const v=d[se.key];if(Number.isFinite(v))s+='<circle cx="'+x(i)+'" cy="'+y(v)+'" r="3.6" fill="'+se.color+'" stroke="#FFFDF8" stroke-width="1"><title>'+d.date+' '+avg(v)+'원/kg</title></circle>';});}
  s+='<line data-guide x1="0" x2="0" y1="'+top+'" y2="'+(top+hh)+'" stroke="#62695e" stroke-dasharray="3 3" visibility="hidden"/>';
  if(!vals.length)s+='<text x="'+Math.min(width/2,(sc.clientWidth||240)/2)+'" y="100" text-anchor="middle" fill="#62695e" font-size="12">조회 기간 자료 없음</text>';
  svg.innerHTML=s;if(center!=null)sc.scrollLeft=Math.max(0,x(center)-(screenX??sc.clientWidth/2));if(selected!=null)showPoint(selected);updateVisible();
 }
 function zoomAt(next,screenX){const i=indexAt(sc.scrollLeft+screenX);zoom=Math.max(14,Math.min(115,next));state.zoom[which]=zoom;draw(i,screenX);}
 host.querySelectorAll('[data-zoom]').forEach(b=>b.addEventListener('click',()=>zoomAt(zoom*(b.dataset.zoom==='1'?1.4:1/1.4),sc.clientWidth/2)));
 sc.addEventListener('scroll',updateVisible,{passive:true});
 let downX=0,downLeft=0,drag=false;sc.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse'){downX=e.clientX;downLeft=sc.scrollLeft;drag=false;}});
 sc.addEventListener('pointermove',e=>{if(e.pointerType==='mouse'&&e.buttons===1){let diff=e.clientX-downX;if(Math.abs(diff)>5)drag=true;if(drag){sc.scrollLeft=downLeft-diff;e.preventDefault();}}});
 svg.addEventListener('click',e=>{if(drag){drag=false;return;}const rect=svg.getBoundingClientRect();showPoint(indexAt(e.clientX-rect.left));});
 let pinch=null;sc.addEventListener('touchstart',e=>{if(e.touches.length===2){const [a,b]=e.touches;pinch={distance:Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)||1,zoom,mid:(a.clientX+b.clientX)/2-sc.getBoundingClientRect().left};}},{passive:true});
 sc.addEventListener('touchmove',e=>{if(pinch&&e.touches.length===2){if(e.cancelable)e.preventDefault();const [a,b]=e.touches,dist=Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);zoomAt(pinch.zoom*dist/pinch.distance,pinch.mid);}},{passive:false});
 sc.addEventListener('touchend',()=>pinch=null,{passive:true});sc.addEventListener('touchcancel',()=>pinch=null,{passive:true});
 draw();if(vals.length){let latest=data.map((d,i)=>series.some(s=>d[s.key]!=null)?i:-1).reduce((m,i)=>Math.max(m,i),-1);if(latest>=0){sc.scrollLeft=Math.max(0,pad+latest*dx-sc.clientWidth*.8);updateVisible();}}
}
function describeRecord(key,r){
 if(key.startsWith(DEL)){const kg=r.lines.reduce((n,l)=>n+l.kg,0);return r.date+' · '+r.customer+' · '+fmt(kg)+'kg · '+won(r.total)+' · '+(r.paid===true?'입금완료':r.paid===false?'미입금':'입금 미확인');}
 return r.date+' · '+corporation(r.corp)+' · 금실 '+fmt(r.all.kg)+'kg · 특 '+avg(C.avg(r.special))+'원/kg';
}
function renderBackupHistory(){
 const list=backupItems().sort((a,b)=>b[1].value.backupAt.localeCompare(a[1].value.backupAt)),latest=list[0]?.[1].value.backupAt;
 $('backup-history-status').textContent=state.ready||list.length?'서버 자동 백업 '+list.length+'건'+(latest?' · 마지막 '+new Date(latest).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):''):'로그인 후 백업 이력을 확인할 수 있어요.';
 $('backup-history-list').innerHTML=list.slice(0,state.backupLimit).map(([key,x])=>{const b=x.value,current=state.items.get(b.targetKey)?.value,same=current&&JSON.stringify(current)===JSON.stringify(b.record)&&!current.deleted;return '<article class="panel entry"><div class="row"><strong>'+escape(b.reason)+'</strong><span class="muted">'+escape(new Date(b.backupAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}))+'</span></div><div>'+escape(describeRecord(b.targetKey,b.record))+'</div><div class="row"><span class="muted">'+(b.record.deleted?'삭제 상태의 보관본':same?'현재 기록과 동일':'복구 가능한 보관본')+'</span>'+(same?'':'<button type="button" class="outline" data-history-restore="'+escape(key)+'" '+(!state.ready||state.busy?'disabled':'')+'>이 기록 복구</button>')+'</div></article>';}).join('')||'<p class="empty">아직 자동 백업 이력이 없어요.</p>';
 $('backup-history-more').hidden=list.length<=state.backupLimit;
}
$('backup-history-more').addEventListener('click',()=>{state.backupLimit+=30;renderBackupHistory();controls();});
$('backup-now-server').addEventListener('click',async()=>{
 if(!requireReady())return;const pending=primaryItems().filter(([key,item])=>!hasBackup(key,item.value));if(!pending.length){toast('모든 현재 기록의 서버 백업이 이미 있어요.');return;}
 if(!await askConfirm('현재 장부의 미백업 기록 '+pending.length+'건을 별도 서버 백업으로 보관하시겠습니까? 기존 기록은 변경되지 않습니다.'))return;
 await writes(async()=>{for(let i=0;i<pending.length;i+=50){await insertItems(pending.slice(i,i+50).map(([key,item])=>backupRecord(key,item.value,'전체 백업')));}},'현재 장부의 원본 서버 백업을 완료했어요.');
});
$('backup-history-list').addEventListener('click',async e=>{
 const btn=e.target.closest('[data-history-restore]');if(!btn||!requireReady())return;
 const b=state.items.get(btn.dataset.historyRestore)?.value;if(!b||!validate(btn.dataset.historyRestore,b))return;
 const current=state.items.get(b.targetKey);
 if(current&&!current.value.deleted&&JSON.stringify(current.value)===JSON.stringify(b.record)){toast('이미 같은 기록입니다.');return;}
 const currentText=current?describeRecord(b.targetKey,current.value)+(current.value.deleted?' (삭제 상태)':''):'현재 기록 없음';
 if(!await askConfirm('이 보관본으로 복구하시겠습니까?\n현재: '+currentText+'\n복구: '+describeRecord(b.targetKey,b.record)+'\n현재 기록이 있으면 자동 백업한 뒤 이 기록만 복구합니다.'))return;
 await writes(()=>writeItem(b.targetKey,{...b.record,deleted:false,updatedAt:new Date().toISOString()},current?.raw,'백업 복구'),'선택한 기록을 복구했어요.');
});
$('backup-export').addEventListener('click',()=>{
 if(!state.ready){toast('서버에서 자료를 불러온 뒤 백업하세요.');return;}
 const payload={format:'todayberryfarm-delivery-backup-v1',createdAt:new Date().toISOString(),records:[...state.items].map(([key,item])=>({key,value:item.value}))};
 const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='납품경매장부_백업_'+isoToday()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
$('backup-restore').addEventListener('click',()=>{if(!requireReady())return;$('restore-file').value='';$('restore-info').textContent='';state.restoreDraft=[];controls();$('restore-dialog').showModal();});
$('restore-file').addEventListener('change',async()=>{state.restoreDraft=[];try{const f=$('restore-file').files[0];if(!f||f.size>20*1024*1024)throw Error('20MB 이하 백업 JSON을 선택해 주세요.');const data=JSON.parse(await f.text());if(data.format!=='todayberryfarm-delivery-backup-v1'||!Array.isArray(data.records)||data.records.length>50000)throw Error('납품·경매 장부 백업이 아닙니다.');const unique=new Map();for(const r of data.records){if(!validate(r.key,r.value)||unique.has(r.key))throw Error('백업 기록을 확인할 수 없습니다.');unique.set(r.key,r.value);}state.restoreDraft=[...unique].filter(([key])=>!state.items.has(key));$('restore-info').textContent='새 자료 '+state.restoreDraft.length+'건 · 기존 자료 '+(unique.size-state.restoreDraft.length)+'건은 유지';}catch(e){$('restore-info').textContent=e.message;}controls();});
$('restore-save').addEventListener('click',async()=>{if(!requireReady()||!state.restoreDraft.length||!await askConfirm('기존 장부를 유지하고 새 자료만 추가할까요?'))return;const ok=await writes(async()=>{for(const [key,value] of state.restoreDraft)await writeItem(key,value);},'백업에서 새 자료를 추가했어요.');if(ok){state.restoreDraft=[];$('restore-dialog').close();controls();}});
document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>{if(b.dataset.close==='import-dialog'&&state.busy)return;$(b.dataset.close).close();}));
document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>{state.tab=b.dataset.tab;document.querySelectorAll('[data-tab]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));document.querySelectorAll('.tab-panel').forEach(x=>x.hidden=x.id!=='tab-'+state.tab);refreshSeasonFilterVisibility();render();controls();}));
$('season-select').addEventListener('change',()=>{state.selectedYear=Number($('season-select').value);refreshSeasonOptions();setSeason('elapsed');});
$('compare-season-select')?.addEventListener('change',()=>{state.compareYear=Number($('compare-season-select').value);refreshSeasonOptions();render();});
document.querySelectorAll('[data-preset]').forEach(b=>b.addEventListener('click',()=>setSeason(b.dataset.preset)));
['range-start','range-end'].forEach(id=>$(id).addEventListener('change',()=>{state.preset='custom';updatePresets();render();}));
['paid-filter','customer-filter','grade-filter','compare-customer','season-metric'].forEach(id=>$(id).addEventListener('change',render));
$('reload').addEventListener('click',loadCloud);$('logout').addEventListener('click',async()=>{if(await askConfirm('로그아웃할까요?'))signOutOfApp();});
function startApp(){$('account-status').textContent=sbSession?.email?'로그인 계정: '+sbSession.email:'로그인 필요';loadCloud();}
refreshSeasonOptions();refreshSeasonFilterVisibility();setSeason('elapsed');renderBackupHistory();controls();notifyDeliveryAppReady();
