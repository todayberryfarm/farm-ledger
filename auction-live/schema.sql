-- All collector objects are private. Existing ledger tables/policies are unchanged.
create extension if not exists pg_cron;
create extension if not exists pg_net;
create schema farm_auction_live;
revoke all on schema farm_auction_live from public, anon, authenticated;
create table farm_auction_live.settings (
 singleton boolean primary key default true check(singleton),
 cutover date not null,
 enabled boolean not null default false
);
insert into farm_auction_live.settings(singleton,cutover,enabled) values(true,'__CUTOVER__',__ENABLED__);
create table farm_auction_live.requests (
 token_hash text primary key check(token_hash ~ '^[0-9a-f]{64}$'),
 trade_date date not null,
 corp_code text not null check(corp_code in ('11000101','11000103')),
 mode text not null check(mode in ('validate','collect')),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null,
 consumed_at timestamptz,
 finished_at timestamptz,
 request_id bigint,
 outcome text not null default 'queued' check(outcome in ('queued','running','ok','no_data','error')),
 error_code text,
 result jsonb
);
create index live_request_lookup on farm_auction_live.requests(trade_date,corp_code,mode,created_at desc);
create table farm_auction_live.staged (
 trade_date date not null,
 corp_code text not null check(corp_code in ('11000101','11000103')),
 record jsonb not null check(jsonb_typeof(record)='object'),
 source_count integer not null check(source_count>0),
 collected_at timestamptz not null default now(),
 primary key(trade_date,corp_code)
);
create table farm_auction_live.import_status (
 trade_date date primary key,
 status text not null check(status in ('waiting','imported','protected_existing')),
 checked_at timestamptz not null default now()
);
alter table farm_auction_live.settings enable row level security;
alter table farm_auction_live.requests enable row level security;
alter table farm_auction_live.staged enable row level security;
alter table farm_auction_live.import_status enable row level security;
revoke all on all tables in schema farm_auction_live from public,anon,authenticated;

create function farm_auction_live.valid_record(p_date date,p_corp text,r jsonb)
returns boolean language plpgsql immutable set search_path=pg_catalog as $$
declare g jsonb; k text; actual text;
begin
 actual:=case p_corp when '11000101' then 'seoul' when '11000103' then 'central' end;
 if actual is null or r->>'date' is distinct from p_date::text or r->>'corp' is distinct from actual
 or coalesce(r->>'fingerprint','') !~ '^[a-f0-9]{64}$' or r->>'fileName' is distinct from '가락시장 공식 API (자동)' then return false; end if;
 if jsonb_typeof(r->'updatedAt') is distinct from 'string' then return false; end if;
 foreach k in array array['all','special'] loop
  g:=r->k;
  if jsonb_typeof(g) is distinct from 'object' then return false; end if;
  if exists(select 1 from unnest(array['kg','amount','rowCount','quantity','min','max','median','mode','geometric','outliers']) as x(field) where jsonb_typeof(g->x.field) is distinct from 'number') then return false; end if;
  if (g->>'kg')::numeric<=0 or (g->>'amount')::numeric<=0 or (g->>'rowCount')::numeric<=0 or (g->>'quantity')::numeric<=0
  or (g->>'min')::numeric<=0 or (g->>'max')::numeric<(g->>'min')::numeric
  or (g->>'median')::numeric<(g->>'min')::numeric or (g->>'median')::numeric>(g->>'max')::numeric
  or (g->>'outliers')::numeric<0 or (g->>'outliers')::numeric>(g->>'rowCount')::numeric
  or (g->>'rowCount')::numeric<>trunc((g->>'rowCount')::numeric)
  or (g->>'amount')::numeric<>trunc((g->>'amount')::numeric) then return false; end if;
 end loop;
 return (r->'special'->>'kg')::numeric<=(r->'all'->>'kg')::numeric
 and (r->'special'->>'amount')::numeric<=(r->'all'->>'amount')::numeric
 and (r->'special'->>'rowCount')::numeric<=(r->'all'->>'rowCount')::numeric;
exception when others then return false;
end $$;
alter table farm_auction_live.staged add constraint valid_live_record check(farm_auction_live.valid_record(trade_date,corp_code,record));

create function farm_auction_live.try_import(p_date date)
returns text language plpgsql set search_path=pg_catalog,farm_auction_live as $$
declare cfg farm_auction_live.settings%rowtype; previous_status text; rec record; k text; keys text[];
 bid text; outcome text; n integer;
begin
 select * into strict cfg from farm_auction_live.settings where singleton;
 if not cfg.enabled then return 'disabled'; end if;
 if p_date is null or p_date<cfg.cutover or p_date>=(now() at time zone 'Asia/Seoul')::date or extract(month from p_date) between 6 and 9 then return 'protected_historical_or_future'; end if;
 perform pg_advisory_xact_lock(hashtextextended('farm_auction_live:'||p_date::text,0));
 select status into previous_status from farm_auction_live.import_status where trade_date=p_date;
 if previous_status in ('imported','protected_existing') then return previous_status; end if;
 keys:=array['farm-auction-v1-'||p_date::text||'-seoul','farm-auction-v1-'||p_date::text||'-central'];
 -- Existing primary/tombstone or backup history is never recreated or changed.
 if exists(select 1 from public.app_storage where key=any(keys)) or exists(
  select 1 from public.app_storage where key like 'farm-sales-backup-v1-%' and shared=true
  and case when jsonb_typeof(value)='string' then ((value #>> '{}')::jsonb)->>'targetKey' else value->>'targetKey' end =any(keys)
 ) then outcome:='protected_existing';
 elsif (select count(*) from farm_auction_live.staged where trade_date=p_date)<>2 then outcome:='waiting';
 else
  -- One subtransaction for both new records AND their initial backup records.
  -- A concurrent manual registration on either key rolls back the whole batch.
  begin
   n:=0;
   for rec in select corp_code,record from farm_auction_live.staged where trade_date=p_date order by corp_code loop
    if not farm_auction_live.valid_record(p_date,rec.corp_code,rec.record) then raise exception 'Invalid staged record'; end if;
    k:='farm-auction-v1-'||p_date::text||'-'||(rec.record->>'corp');
    bid:=gen_random_uuid()::text;
    insert into public.app_storage(key,shared,value) values
     (k,true,to_jsonb(rec.record::text)),
     ('farm-sales-backup-v1-'||bid,true,to_jsonb(jsonb_build_object('schema','sales-backup-v1','id',bid,'targetKey',k,'record',rec.record,'backupAt',to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'reason','공식 API 자동 등록')::text));
    n:=n+2;
   end loop;
   if n<>4 then raise exception 'Incomplete insert'; end if;
   outcome:='imported';
  exception when unique_violation then outcome:='protected_existing';
  end;
 end if;
 insert into farm_auction_live.import_status(trade_date,status) values(p_date,outcome)
 on conflict(trade_date) do update set status=excluded.status,checked_at=now();
 return outcome;
end $$;

create function farm_auction_live.enqueue(p_date date,p_corp text,p_mode text default 'collect')
returns bigint language plpgsql set search_path=pg_catalog,farm_auction_live as $$
declare cfg farm_auction_live.settings%rowtype; tok text; h text; req bigint; current_day date;
begin
 select * into strict cfg from farm_auction_live.settings where singleton;
 current_day:=(now() at time zone 'Asia/Seoul')::date;
 if p_date is null or p_date>=current_day or p_corp is null or p_corp not in ('11000101','11000103') or p_mode is null or p_mode not in ('validate','collect') or extract(month from p_date) between 6 and 9 then return 0; end if;
 if p_mode='collect' and (not cfg.enabled or p_date<cfg.cutover or p_date<current_day-7) then return 0; end if;
 perform pg_advisory_xact_lock(hashtextextended('farm_auction_live_enqueue:'||p_date::text||':'||p_corp||':'||p_mode,0));
 if p_mode='collect' and (exists(select 1 from farm_auction_live.import_status where trade_date=p_date and status in ('imported','protected_existing')) or exists(select 1 from farm_auction_live.staged where trade_date=p_date and corp_code=p_corp)) then return 0; end if;
 if exists(select 1 from farm_auction_live.requests where trade_date=p_date and corp_code=p_corp and mode=p_mode and outcome in ('queued','running') and expires_at>now()) then return 0; end if;
 tok:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
 h:=encode(sha256(convert_to(tok,'UTF8')),'hex');
 insert into farm_auction_live.requests(token_hash,trade_date,corp_code,mode,expires_at) values(h,p_date,p_corp,p_mode,now()+interval '10 minutes');
 req:=net.http_post(url:='__FUNCTION_URL__',headers:=jsonb_build_object('Content-Type','application/json','x-farm-live-run-token',tok),body:=jsonb_build_object('date',p_date::text,'corp',p_corp,'mode',p_mode),timeout_milliseconds:=110000);
 update farm_auction_live.requests set request_id=req where token_hash=h;
 return req;
end $$;
revoke all on all functions in schema farm_auction_live from public,anon,authenticated;
