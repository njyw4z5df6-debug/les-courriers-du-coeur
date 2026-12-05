begin;

-- A private delivery row per subscribed device; no message, author or email.
create table cafe_private.admin_push_queue (
  id bigint generated always as identity primary key,
  endpoint text not null references public.admin_push_subscriptions(endpoint) on delete cascade,
  source text not null,
  source_id bigint not null,
  created_at timestamptz not null default now(),
  next_attempt timestamptz not null default now(),
  attempts integer not null default 0,
  done boolean not null default false,
  unique (endpoint, source, source_id)
);
alter table cafe_private.admin_push_queue enable row level security;
revoke all on cafe_private.admin_push_queue from public, anon, authenticated;
create index admin_push_due on cafe_private.admin_push_queue(next_attempt) where not done;

create function cafe_private.enqueue_admin_contribution() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into cafe_private.admin_push_queue(endpoint, source, source_id)
    select endpoint, tg_table_name, new.id from public.admin_push_subscriptions
    on conflict do nothing;
  return new;
end $$;
revoke all on function cafe_private.enqueue_admin_contribution() from public, anon, authenticated;

create trigger notify_admin_reply after insert on public.reponses for each row
  when (new.statut = 'en_attente' and new.est_admin is not true)
  execute function cafe_private.enqueue_admin_contribution();
create trigger notify_admin_plume_comment after insert on public.plume_commentaires for each row
  when (new.statut = 'en_attente') execute function cafe_private.enqueue_admin_contribution();
create trigger notify_admin_cafe after insert on cafe_private.submissions for each row
  when (new.decided_at is null) execute function cafe_private.enqueue_admin_contribution();

create function public.admin_claim_contribution_push() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare batch jsonb;
begin
  delete from cafe_private.admin_push_queue where created_at < now() - interval '1 day';
  with due as (
    select q.id from cafe_private.admin_push_queue q
    where not done and next_attempt <= now() order by id limit 25 for update skip locked
  ), claimed as (
    update cafe_private.admin_push_queue q set attempts=attempts+1,
      next_attempt=now()+least(60,2*(attempts+1))*interval '1 minute'
    from due where q.id=due.id returning q.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'source',c.source,'source_id',c.source_id,
    'subscription',jsonb_build_object('endpoint',s.endpoint,'keys',jsonb_build_object('auth',s.auth,'p256dh',s.p256dh)))),'[]'::jsonb)
    into batch from claimed c join public.admin_push_subscriptions s using(endpoint)
    where (c.source='reponses' and exists(select from public.reponses where id=c.source_id and statut='en_attente'))
       or (c.source='plume_commentaires' and exists(select from public.plume_commentaires where id=c.source_id and statut='en_attente'))
       or (c.source='submissions' and exists(select from cafe_private.submissions where id=c.source_id and decided_at is null));
  return batch;
end $$;

create function public.admin_finish_contribution_push(delivery_id bigint) returns void
language sql security definer set search_path = '' as $$
  update cafe_private.admin_push_queue set done=true where id=delivery_id;
$$;
revoke all on function public.admin_claim_contribution_push(),public.admin_finish_contribution_push(bigint) from public,anon,authenticated;
grant execute on function public.admin_claim_contribution_push(),public.admin_finish_contribution_push(bigint) to service_role;
commit;
