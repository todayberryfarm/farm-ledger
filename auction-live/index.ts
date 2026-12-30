import postgres from "npm:postgres@3.4.7";
import {corps,validDate,fetchGarak} from "./core.mjs";
const sql=postgres(Deno.env.get("SUPABASE_DB_URL")!,{prepare:false,max:1,idle_timeout:5,connect_timeout:8});
const sha=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)))).map(x=>x.toString(16).padStart(2,"0")).join("");
const allowed=/^(?:invalid_(?:integer|unit|request|response|items)|unexpected_row|missing_grade|overflow|deadline|network_error|response_too_large|http_[0-9]{3}|short_page_continued|page_limit|missing_credentials)$/;
Deno.serve(async(req)=>{
 if(req.method!=="POST")return Response.json({error:"method"},{status:405});
 const tok=req.headers.get("x-farm-live-run-token")??"";
 if(!/^[0-9a-f]{64}$/.test(tok))return Response.json({error:"unauthorized"},{status:401});
 let hash="",claimed=false;
 try{
  const input=await req.json(),date=input?.date,corp=String(input?.corp??""),mode=input?.mode;
  if(!validDate(date)||!Object.hasOwn(corps,corp)||!["collect","validate"].includes(mode))return Response.json({error:"invalid_input"},{status:400});
  hash=await sha(tok);
  const claim=await sql`UPDATE farm_auction_live.requests SET consumed_at=now(),outcome='running' WHERE token_hash=${hash} AND trade_date=${date}::date AND corp_code=${corp} AND mode=${mode} AND consumed_at IS NULL AND expires_at>now() RETURNING token_hash`;
  if(claim.length!==1)return Response.json({error:"unauthorized"},{status:401}); claimed=true;
  const rows=await sql`SELECT name,decrypted_secret FROM vault.decrypted_secrets WHERE name IN ('GARAK_API_ID','GARAK_API_PASSWORD')`;
  const s=Object.fromEntries(rows.map(x=>[String(x.name),String(x.decrypted_secret).trim()]));
  const result=await fetchGarak(corp,date,{id:s.GARAK_API_ID,password:s.GARAK_API_PASSWORD});
  const outcome=result.record?"ok":"no_data";
  const status=await sql.begin(async tx=>{
   await tx`UPDATE farm_auction_live.requests SET finished_at=now(),outcome=${outcome},result=${tx.json(result)} WHERE token_hash=${hash}`;
   if(mode!=="collect"||!result.record)return outcome;
   await tx`INSERT INTO farm_auction_live.staged (trade_date,corp_code,record,source_count) VALUES(${date}::date,${corp},${tx.json(result.record)},${result.sourceCount}) ON CONFLICT DO NOTHING`;
   const r=await tx`SELECT farm_auction_live.try_import(${date}::date) AS status`;
   return String(r[0].status);
  });
  return Response.json({ok:true,outcome,status,date,corp});
 }catch(e){
  const raw=e instanceof Error?e.message:"";const code=allowed.test(raw)?raw:"runtime_error";
  if(claimed)try{await sql`UPDATE farm_auction_live.requests SET finished_at=now(),outcome='error',error_code=${code} WHERE token_hash=${hash}`;}catch{/* no secret or raw error in logs */}
  return Response.json({ok:false,code},{status:502});
 }
});
