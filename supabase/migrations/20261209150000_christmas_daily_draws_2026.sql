create table public.christmas_daily_draws (
 member_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 draw_day date not null default ((now() at time zone 'Europe/Paris')::date),
 slot smallint not null check (slot between 0 and 2),
 word_index smallint not null default floor(random()*24)::smallint check (word_index between 0 and 23),
 primary key(member_id,draw_day)
);
alter table public.christmas_daily_draws enable row level security;
revoke all on public.christmas_daily_draws from public, anon, authenticated;
grant select on public.christmas_daily_draws to authenticated;
grant insert (slot) on public.christmas_daily_draws to authenticated;
create policy christmas_read_own on public.christmas_daily_draws for select to authenticated using ((select auth.uid())=member_id);
create policy christmas_insert_own_today on public.christmas_daily_draws for insert to authenticated with check ((select auth.uid())=member_id and draw_day=(now() at time zone 'Europe/Paris')::date and draw_day between date '2026-12-09' and date '2026-12-31');
create function public.christmas_daily_card(p_slot smallint default null) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare d date := (now() at time zone 'Europe/Paris')::date; idx smallint; chosen smallint;
begin
 if auth.uid() is null then raise exception 'authentication required' using errcode='42501'; end if;
 if d not between date '2026-12-09' and date '2026-12-31' then return jsonb_build_object('day',d,'active',false,'wordIndex',null); end if;
 if p_slot is not null then
  if p_slot not between 0 and 2 then raise exception 'invalid slot' using errcode='22023'; end if;
  insert into public.christmas_daily_draws(slot) values(p_slot) on conflict(member_id,draw_day) do nothing;
 end if;
 select word_index,slot into idx,chosen from public.christmas_daily_draws where member_id=auth.uid() and draw_day=d;
 return jsonb_build_object('day',d,'active',true,'wordIndex',idx,'slot',chosen);
end $$;
revoke all on function public.christmas_daily_card(smallint) from public, anon, authenticated;
grant execute on function public.christmas_daily_card(smallint) to authenticated;
