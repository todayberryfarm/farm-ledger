-- UTC scheduler, KST 10:00/10:05 and retry 14:00/14:05.
-- Run only after test capture+backup and production validate-only checks pass.
select cron.schedule('farm-auction-live-seoul-daily','0 1 * * *',$job$select farm_auction_live.enqueue((now() at time zone 'Asia/Seoul')::date-1,'11000101','collect')$job$);
select cron.schedule('farm-auction-live-central-daily','5 1 * * *',$job$select farm_auction_live.enqueue((now() at time zone 'Asia/Seoul')::date-1,'11000103','collect')$job$);
select cron.schedule('farm-auction-live-seoul-retry','0 5 * * *',$job$select farm_auction_live.enqueue((now() at time zone 'Asia/Seoul')::date-1,'11000101','collect')$job$);
select cron.schedule('farm-auction-live-central-retry','5 5 * * *',$job$select farm_auction_live.enqueue((now() at time zone 'Asia/Seoul')::date-1,'11000103','collect')$job$);
update farm_auction_live.settings set enabled=true where singleton and cutover='2026-12-30';
