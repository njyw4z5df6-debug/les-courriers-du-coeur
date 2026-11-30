begin;

create function cafe_private.claim_push() returns jsonb
language sql security definer set search_path = '' as $$
  with candidates as materialized (
    select s.id, s.subscription, pending.id as message_id
    from cafe_private.members p
    join auth.users u on u.id = p.user_id and not u.is_anonymous
      and char_length(btrim(coalesce(u.raw_user_meta_data->>'pseudo', ''))) between 2 and 40
    join public.member_push_subscriptions s on s.user_id = p.user_id
    left join cafe_private.push_progress d on d.subscription_id = s.id
    cross join lateral (
      select m.id
      from cafe_private.messages m
      where m.id > greatest(p.last_read, coalesce(d.last_message, 0))
        and m.hidden_at is null and m.author_id is distinct from p.public_id
        and m.sent_at > greatest(p.push_since, s.created_at, now() - interval '15 minutes')
        and m.sent_at < now() - interval '15 seconds'
        and not exists (select 1 from cafe_private.blocks b where b.blocker = p.public_id and b.blocked = m.author_id)
      order by m.id desc limit 1
    ) pending
    where p.push_since is not null
      and not exists (select 1 from public.member_push_subscriptions newer where newer.endpoint = s.endpoint and newer.id > s.id)
      and (d.next_attempt is null or d.next_attempt <= now())
    order by d.next_attempt nulls first, s.id
    limit 40
  ), claimed as (
    insert into cafe_private.push_progress (subscription_id, next_attempt)
    select id, now() + interval '2 minutes' from candidates order by id
    on conflict (subscription_id) do update set next_attempt = excluded.next_attempt
      where cafe_private.push_progress.next_attempt <= now()
    returning subscription_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'subscription', c.subscription, 'message_id', c.message_id)),
    '[]'::jsonb) from candidates c join claimed d on d.subscription_id = c.id
$$;

create function cafe_private.finish_push(id bigint, message_id bigint) returns void
language sql security definer set search_path = '' as $$
  update cafe_private.push_progress set last_message = greatest(last_message, finish_push.message_id)
  where subscription_id = finish_push.id
$$;

create function public.cafe_claim_push() returns jsonb
language sql security invoker set search_path = '' as $$ select cafe_private.claim_push() $$;
create function public.cafe_finish_push(id bigint, message_id bigint) returns void
language sql security invoker set search_path = '' as $$ select cafe_private.finish_push(id, message_id) $$;

revoke execute on function cafe_private.claim_push(), cafe_private.finish_push(bigint,bigint),
  public.cafe_claim_push(), public.cafe_finish_push(bigint,bigint) from public, anon, authenticated, service_role;
grant execute on function cafe_private.claim_push(), cafe_private.finish_push(bigint,bigint),
  public.cafe_claim_push(), public.cafe_finish_push(bigint,bigint) to service_role;

-- Start this job only after the deployment checks pass.
select cron.schedule('cafe-du-coeur-push', '* * * * *', $job$
  select net.http_post(
    url := 'https://dkzeikvswshnzihlezqq.supabase.co/functions/v1/cafe-push',
    headers := jsonb_build_object('content-type', 'application/json', 'x-notification-job-secret', webhook_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  ) from public.push_server_config where id = 1 and webhook_secret is not null
$job$);
select cron.alter_job(job_id := jobid, active := false) from cron.job where jobname = 'cafe-du-coeur-push';

commit;
