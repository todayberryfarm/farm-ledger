// Login rendering and fallback test: fake auth credentials, fake browser and network.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {webcrypto}=require('node:crypto');
const html=fs.readFileSync('delivery.html','utf8');
const inline=html.match(/<script>\s*([\s\S]*?)<\/script>/)[1]
  .replace(/const SUPABASE_URL = .*?;/,'const SUPABASE_URL = "https://test.invalid";')
  .replace(/const SUPABASE_KEY = .*?;/,'const SUPABASE_KEY = "test";')
  .replace(/const GOOGLE_CLIENT_ID = .*?;/,'const GOOGLE_CLIENT_ID = "test";')
  .replace(/const ALLOWED_EMAILS = .*?;/,'const ALLOWED_EMAILS = ["test@example.com"];');
assert.match(html, /id="google-direct"[^>]*>Google 계정으로 직접 로그인/);
assert.doesNotMatch(html, /농장지출장부로 돌아가기/);
function mock({url='https://farm.test/farm-ledger/delivery.html?v=20261220d',storage={},session={},google=false,user='test@example.com'}={}) {
  const elements={},scripts=[],requests=[],timers=[];
  for(const id of ['pw-error','pw-gate','google-direct','google-retry','g_id_signin_wrap']){
    elements[id]={textContent:'',disabled:false,events:{},hidden:false,iframe:false,
      classList:{add(){elements[id].hidden=true;}},addEventListener(k,cb){this.events[k]=cb;},
      replaceChildren(){this.iframe=false;},querySelector(){return this.iframe?{}:null;}};
  }
  const memory=data=>({getItem:k=>data[k]||null,setItem(k,v){data[k]=v;},removeItem(k){delete data[k];}});
  const ctx={URL,URLSearchParams,Uint8Array,TextEncoder,btoa,crypto:webcrypto,Date,console,
    document:{getElementById:id=>elements[id],createElement:()=>({remove(){}}),head:{appendChild:s=>scripts.push(s)}},
    window:{},localStorage:memory(storage),sessionStorage:memory(session),
    location:{href:url,assign(u){this.assigned=u;},reload(){}},history:{replaceState(...a){ctx.replaced=a[2];}},
    setTimeout(fn){timers.push(fn);return timers.length;},clearTimeout(){},
    fetch:async(url,opt)=>{requests.push({url,body:JSON.parse(opt.body)});return {ok:true,json:async()=>({access_token:'fake',refresh_token:'fake',expires_in:3600,user:{email:user}})};},
    startApp(){ctx.started=(ctx.started||0)+1;}
  };
  if(google)ctx.window.google={accounts:{id:{initialize(){},renderButton(el){el.iframe=true;}}}};
  vm.createContext(ctx);vm.runInContext(inline+'\n;globalThis.api={initAuthGate,notifyDeliveryAppReady,handleGoogleCredential};',ctx);
  return {ctx,elements,scripts,requests,timers,session,storage};
}
(async()=>{
  let m=mock();
  await m.ctx.api.initAuthGate();
  assert.equal(m.scripts.length,1);
  assert.equal(m.elements['google-direct'].disabled,false);
  m.scripts[0].onerror();
  assert.match(m.elements['pw-error'].textContent,/직접 로그인/);
  assert.equal(m.ctx.started,undefined);
  await m.elements['google-direct'].events.click();
  let u=new URL(m.ctx.location.assigned);
  assert.equal(u.origin,'https://test.invalid');
  assert.equal(u.searchParams.get('provider'),'google');
  assert.equal(u.searchParams.get('redirect_to'),'https://farm.test/farm-ledger/delivery.html?oauth=1');
  assert.equal(u.searchParams.get('code_challenge_method'),'s256');
  assert.equal(u.searchParams.get('code_challenge').length,43);
  assert.equal(Object.values(m.session)[0].length,64);
  let callback=mock({url:'https://farm.test/farm-ledger/delivery.html?oauth=1&code=testcode',session:m.session});
  await callback.ctx.api.initAuthGate();
  assert.equal(callback.ctx.started,undefined);
  assert.equal(callback.requests[0].body.auth_code,'testcode');
  assert.equal(callback.ctx.replaced,'/farm-ledger/delivery.html');
  assert.equal(Object.keys(callback.session).length,0);
  callback.ctx.api.notifyDeliveryAppReady();
  assert.equal(callback.ctx.started,1);
  assert.equal(callback.elements['pw-gate'].hidden,true);
  m=mock({google:true});await m.ctx.api.initAuthGate();assert.equal(m.elements['g_id_signin_wrap'].iframe,true);
  m.ctx.api.notifyDeliveryAppReady();await m.ctx.api.handleGoogleCredential({credential:'fake'});
  assert.equal(m.ctx.started,1);
  m=mock({google:true,user:'unregistered@example.com'});await m.ctx.api.initAuthGate();m.ctx.api.notifyDeliveryAppReady();await m.ctx.api.handleGoogleCredential({credential:'fake'});assert.equal(m.ctx.started,undefined);assert.equal(m.elements['pw-gate'].hidden,false);
  m=mock({storage:{'farm-ledger-sb-session':JSON.stringify({access_token:'fake',refresh_token:'fake',expires_at:Math.floor(Date.now()/1000)+3600,email:'test@example.com'})}});
  await m.ctx.api.initAuthGate();assert.equal(m.scripts.length,0);m.ctx.api.notifyDeliveryAppReady();assert.equal(m.ctx.started,1);
  console.log('PASS: visible independent login fallback; missing Google script; PKCE roundtrip; app readiness guard; Google login; account restriction; existing session.');
})().catch(e=>{console.error(e);process.exit(1);});
