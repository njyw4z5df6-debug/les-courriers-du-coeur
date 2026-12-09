begin;
insert into auth.users(id) values ('bcbcbcbc-0000-4000-8000-000000000001'),('bcbcbcbc-0000-4000-8000-000000000002');
set local role authenticated;
select set_config('request.jwt.claim.sub','bcbcbcbc-0000-4000-8000-000000000001',true);
do $$ declare a jsonb; b jsonb; begin
 a:=public.christmas_daily_card(null); if a->>'wordIndex' is not null then raise exception 'unexpected draw'; end if;
 a:=public.christmas_daily_card(0::smallint); b:=public.christmas_daily_card(2::smallint);
 if a is distinct from b or a->>'wordIndex' is null then raise exception 'repeat failed: %, %',a,b; end if;
 begin update public.christmas_daily_draws set word_index=0; raise exception 'update allowed'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','bcbcbcbc-0000-4000-8000-000000000002',true);
do $$ begin if exists(select 1 from public.christmas_daily_draws) then raise exception 'cross-account read'; end if;
 if public.christmas_daily_card(null)->>'wordIndex' is not null then raise exception 'cross-account rpc'; end if;
 perform public.christmas_daily_card(1::smallint);
end $$;
reset role;
select count(*)=2 as two_independent_draws from public.christmas_daily_draws where member_id in ('bcbcbcbc-0000-4000-8000-000000000001','bcbcbcbc-0000-4000-8000-000000000002');
rollback;