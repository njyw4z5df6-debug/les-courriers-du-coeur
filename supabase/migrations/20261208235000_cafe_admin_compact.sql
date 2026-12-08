begin;
alter table cafe_private.members add column suspended_until timestamptz;
create table cafe_private.moderation_history (
  id bigint generated always as identity primary key,
  action text not null,
  target_id bigint,
  author_id uuid,
  created_at timestamptz not null default now()
);
alter table cafe_private.moderation_history enable row level security;
revoke all on cafe_private.moderation_history from public, anon, authenticated, service_role;
insert into cafe_private.moderation_history(action,target_id,created_at)
select 'reject',id,decided_at from cafe_private.submissions where decided_at is not null and published_id is null order by decided_at;
create or replace function cafe_private.member(action text, data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  account auth.users;
  me cafe_private.members;
  result jsonb;
  target bigint;
  other uuid;
  message text;
  nickname text;
  name_key text;
  request_key uuid;
  parent bigint;
  pivot bigint;
  first_unread bigint;
  more_older boolean;
  more_newer boolean;
  submission cafe_private.submissions;
  pending_count bigint;
  recent_count bigint;
  submitted_at timestamptz;
  duplicate_message boolean;
begin
  select * into account from auth.users where id = auth.uid() and not is_anonymous;
  nickname := btrim(coalesce(account.raw_user_meta_data->>'pseudo', ''));
  if account.id is null or jsonb_typeof(account.raw_user_meta_data->'pseudo') <> 'string'
      or char_length(nickname) not between 2 and 40 or nickname ~ '[[:cntrl:]<>@]' then
    raise exception 'Un compte avec pseudonyme est nécessaire.' using errcode = '42501';
  end if;

  select * into me from cafe_private.members where user_id = account.id;
  if not found then
    insert into cafe_private.members(user_id) values (account.id) on conflict do nothing;
    select * into strict me from cafe_private.members where user_id = account.id;
  end if;

  case action
  when 'status' then
    select count(*) into target from (
      select 1 from cafe_private.messages m
      where m.id > me.last_read and m.hidden_at is null and m.author_id is distinct from me.public_id
      and not exists (select 1 from cafe_private.blocks b where b.blocker = me.public_id and b.blocked = m.author_id)
      limit 100
    ) unread;
    select count(*) into pending_count from cafe_private.submissions
    where author_id = me.public_id and decided_at is null;
    return jsonb_build_object('unread', target, 'last_read', me.last_read, 'suspended', (me.suspended and (me.suspended_until is null or me.suspended_until > now())),
      'internal', me.internal_alerts, 'push', me.push_since is not null, 'pending', pending_count);
  when 'settings' then
    update cafe_private.members set
      internal_alerts = coalesce((data->>'internal')::boolean, internal_alerts),
      push_since = case when (data->>'push')::boolean is true then coalesce(push_since, now())
                        when (data->>'push')::boolean is false then null else push_since end
    where user_id = account.id;
    return '{}'::jsonb;
  when 'history' then
    if data ? 'before' and data ? 'after' then
      raise exception 'Pagination invalide.' using errcode = '22023';
    end if;
    select min(m.id) into first_unread from cafe_private.messages m
      where m.id > me.last_read and m.hidden_at is null and m.author_id is distinct from me.public_id
      and not exists (select 1 from cafe_private.blocks b where b.blocker = me.public_id and b.blocked = m.author_id);
    pivot := coalesce((data->>'after')::bigint, first_unread - 1);
    with visible as not materialized (
      select m.* from cafe_private.messages m
      where m.hidden_at is null and not exists (
        select 1 from cafe_private.blocks b where b.blocker = me.public_id and b.blocked = m.author_id
      )
    ), older as (
      select * from visible
      where not (data ? 'after') and id < coalesce((data->>'before')::bigint, first_unread, 9223372036854775807)
      order by id desc limit 40
    ), newer as (
      select * from visible
      where not (data ? 'before') and pivot is not null and id > pivot and (not (data ? 'through') or id <= (data->>'through')::bigint)
      order by id limit (case when data ? 'through' then 160 else 40 end)
    ), page as (
      select * from older union all select * from newer
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', m.id, 'author', m.author_id, 'mine', coalesce(m.author_id = me.public_id, false),
      'pseudo', m.pseudo, 'avatar', m.avatar, 'body', m.body, 'sent_at', m.sent_at,
      'reply_to', case when r.id is not null then jsonb_build_object('pseudo', r.pseudo, 'body', left(r.body, 130)) end
    ) order by m.id), '[]'::jsonb),
    exists(select 1 from visible where id < (select min(id) from page)),
    exists(select 1 from visible where id > coalesce((select max(id) from page), pivot, 9223372036854775807))
    into result, more_older, more_newer
    from page m left join visible r on r.id = m.reply_to;
    return jsonb_build_object('messages', result, 'older', more_older, 'newer', more_newer, 'first_unread', first_unread);
  when 'read' then
    target := (data->>'id')::bigint;
    if exists (select 1 from cafe_private.messages m where m.id = target and m.hidden_at is null
      and not exists (select 1 from cafe_private.blocks b where b.blocker = me.public_id and b.blocked = m.author_id)) then
      update cafe_private.members set last_read = greatest(last_read, target) where user_id = account.id and last_read < target;
    end if;
    return '{}'::jsonb;
  when 'blocked' then
    return coalesce((select jsonb_agg(jsonb_build_object('author', b.blocked, 'pseudo', m.pseudo) order by m.pseudo)
      from cafe_private.blocks b
      cross join lateral (select pseudo from cafe_private.messages where author_id = b.blocked order by id desc limit 1) m
      where b.blocker = me.public_id), '[]'::jsonb);
  when 'block', 'unblock' then
    other := (data->>'author')::uuid;
    if action = 'block' and other <> me.public_id
        and exists (select 1 from cafe_private.messages where author_id = other and hidden_at is null) then
      insert into cafe_private.blocks values (me.public_id, other) on conflict do nothing;
    elsif action = 'unblock' then
      delete from cafe_private.blocks where blocker = me.public_id and blocked = other;
    end if;
    return '{}'::jsonb;
  when 'report' then
    target := (data->>'id')::bigint;
    perform pg_advisory_xact_lock(hashtextextended(me.public_id::text, 734));
    if exists (select 1 from cafe_private.reports where reporter = me.public_id and message_id = target) then
      return '{}'::jsonb;
    end if;
    if (select count(*) from cafe_private.reports where reporter = me.public_id and created_at > now() - interval '1 hour') >= 12 then
      raise exception 'Trop de signalements récents. Réessayez plus tard.' using errcode = '22023';
    end if;
    insert into cafe_private.reports (reporter, message_id, reason)
      select me.public_id, id, data->>'reason' from cafe_private.messages
      where id = target and hidden_at is null and author_id is distinct from me.public_id
        and not exists (select 1 from cafe_private.blocks b where b.blocker = me.public_id and b.blocked = messages.author_id)
      on conflict (reporter, message_id) do nothing;
    return '{}'::jsonb;
  when 'send' then
    -- Keep idempotency, rate limits and suspension checks consistent with moderation.
    perform pg_advisory_xact_lock(678203410);
    request_key := (data->>'request_id')::uuid;
    select * into submission from cafe_private.submissions where author_id = me.public_id and request_id = request_key;
    if found then
      return jsonb_build_object('id', coalesce(submission.published_id, submission.id), 'status', case
        when submission.published_id is not null then 'published'
        when submission.decided_at is not null then 'rejected' else 'pending' end);
    end if;
    select id into target from cafe_private.messages where author_id = me.public_id and request_id = request_key;
    if found then return jsonb_build_object('id', target, 'status', 'published'); end if;
    if (select suspended and (suspended_until is null or suspended_until > now()) from cafe_private.members where user_id = account.id) then
      raise exception 'Les publications sont suspendues pour votre compte.' using errcode = '42501';
    end if;
    message := regexp_replace(coalesce(data->>'body', ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
    if char_length(message) not between 1 and 1500 or request_key is null then
      raise exception 'Votre message doit contenir de 1 à 1 500 caractères.' using errcode = '22023';
    end if;
    submitted_at := clock_timestamp();
    -- Count each submission once, including rejected posts and recent legacy messages.
    select count(*), coalesce(bool_or(recent.body = message or recent.received_at > submitted_at - interval '3 seconds'), false)
    into recent_count, duplicate_message
    from (
      select s.body, s.received_at from cafe_private.submissions s
      where s.author_id = me.public_id and s.received_at > submitted_at - interval '1 minute'
      union all
      select m.body, m.sent_at from cafe_private.messages m
      where m.author_id = me.public_id and m.sent_at > submitted_at - interval '1 minute'
        and not exists (select 1 from cafe_private.submissions s where s.published_id = m.id)
    ) recent;
    if recent_count >= 8 or duplicate_message then
      raise exception 'Patientez avant d’envoyer votre prochain message.' using errcode = '22023';
    end if;
    name_key := cafe_private.canonical(nickname);
    if name_key = '' or name_key in ('lescourriersducœur', 'lescourriersducoeur', 'administrateur', 'administratrice', 'moderation', 'modération', 'admin') then
      raise exception 'Ce pseudonyme est réservé. Contactez le site pour en choisir un autre.' using errcode = '22023';
    end if;
    insert into cafe_private.pseudonyms values (name_key, me.public_id) on conflict do nothing;
    if exists (select 1 from cafe_private.pseudonyms where canonical = name_key and owner_id is distinct from me.public_id) then
      raise exception 'Ce pseudonyme est déjà utilisé. Contactez le site pour en choisir un autre.' using errcode = '22023';
    end if;
    parent := (data->>'reply_to')::bigint;
    if parent is not null and not exists (select 1 from cafe_private.messages m where m.id = parent and m.hidden_at is null
      and not exists (select 1 from cafe_private.blocks b where b.blocker = me.public_id and b.blocked = m.author_id)) then
      raise exception 'Ce message est devenu indisponible.' using errcode = '22023';
    end if;
    insert into cafe_private.submissions (author_id, pseudo, avatar, body, reply_to, request_id)
    values (me.public_id, nickname, case when account.raw_user_meta_data->>'avatar' in
      ('fleur','soleil','lune','plume','coeur','olivier','papillon','lettre','etoile','marguerite','branche','constellation')
      then account.raw_user_meta_data->>'avatar' end, message, parent, request_key)
    returning id into target;
    return jsonb_build_object('id', target, 'status', 'pending');
  else
    raise exception 'Action inconnue.' using errcode = '22023';
  end case;
end $$;

create or replace function cafe_private.admin(action text, data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  result jsonb;
  target bigint;
  submission cafe_private.submissions;
  published bigint;
  affected integer;
  duration integer;
  author uuid;
  reply_body text;
begin
  if action = 'counts' then
    return jsonb_build_object(
      'pending', (select count(*) from cafe_private.submissions where decided_at is null),
      'reports', (select count(distinct message_id) from cafe_private.reports where resolved_at is null),
      'published', (select count(*) from cafe_private.messages),
      'suspended', (select count(*) from cafe_private.members where suspended and (suspended_until is null or suspended_until > now())),
      'history', (select count(*) from cafe_private.moderation_history));
  end if;
  if action = 'list_suspended' then
    return coalesce((select jsonb_agg(to_jsonb(s) order by s.pseudo) from (
      select m.public_id as author, coalesce(u.raw_user_meta_data->>'pseudo','Membre') as pseudo, m.suspended_until
      from cafe_private.members m join auth.users u on u.id=m.user_id
      where m.suspended and (m.suspended_until is null or m.suspended_until > now())
    ) s), '[]'::jsonb);
  end if;
  if action = 'list_history' then
    return coalesce((select jsonb_agg(to_jsonb(h) order by h.id desc) from (
      select h.id, h.action, h.target_id, h.created_at, s.pseudo, s.body from cafe_private.moderation_history h left join cafe_private.submissions s on h.action = 'reject' and s.id = h.target_id
      where h.id < coalesce((data->>'before')::bigint, 9223372036854775807)
      order by h.id desc limit 30
    ) h), '[]'::jsonb);
  end if;
  if action = 'list_pending' then
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'pseudo', pseudo, 'body', body,
      'sent_at', received_at) order by id desc), '[]'::jsonb)
    into result from (
      select s.id, s.pseudo, s.body, s.received_at
      from cafe_private.submissions s
      where s.decided_at is null and s.id < coalesce((data->>'before')::bigint, 9223372036854775807)
      order by s.id desc limit 30
    ) pending;
    return result;
  end if;
  if action = 'list' then
    with page as (
      select m.*, (p.suspended and (p.suspended_until is null or p.suspended_until > now())) as suspended, p.suspended_until,
        (select count(*) from cafe_private.reports r where r.message_id = m.id and r.resolved_at is null) as reports,
        (select string_agg(distinct r.reason, ', ') from cafe_private.reports r where r.message_id = m.id and r.resolved_at is null) as reasons
      from cafe_private.messages m left join cafe_private.members p on p.public_id = m.author_id
      where m.id < coalesce((data->>'before')::bigint, 9223372036854775807)
      order by m.id desc
    ), filtered as (
      select * from page where not coalesce((data->>'reported')::boolean, true) or reports > 0 limit 30
    )
    select coalesce(jsonb_agg(jsonb_build_object('id',id,'pseudo',pseudo,'body',body,'sent_at',sent_at,
      'hidden',hidden_at is not null,'suspended',suspended,'suspended_until',suspended_until,'author',author_id,'reports',reports,'reasons',reasons) order by id desc), '[]'::jsonb)
    into result from filtered;
    return result;
  end if;
  target := (data->>'id')::bigint;
  case action
  when 'approve', 'reject' then
    perform pg_advisory_xact_lock(678203410);
    select * into submission from cafe_private.submissions where id = target;
    if not found then
      raise exception 'Message introuvable. Actualisez la file d’attente.' using errcode = '22023';
    end if;
    if submission.decided_at is not null then
      if (action = 'approve') = (submission.published_id is not null) then return '{}'::jsonb; end if;
      raise exception 'Ce message a déjà été traité. Actualisez la file d’attente.' using errcode = '22023';
    end if;
    if action = 'approve' then
      -- Allocate a conversation ID only at publication so unread cursors and push include late approvals.
      if not exists (select 1 from cafe_private.members where public_id = submission.author_id and not (suspended and (suspended_until is null or suspended_until > now()))) then
        raise exception 'Le compte de l’auteur est suspendu ou indisponible.' using errcode = '22023';
      end if;
      insert into cafe_private.messages (author_id, pseudo, avatar, body, reply_to, request_id)
      values (submission.author_id, submission.pseudo, submission.avatar, submission.body, submission.reply_to, submission.request_id)
      returning id into published;
      update public.cafe_revision set version = version + 1 where id = 1;
    end if;
    update cafe_private.submissions set decided_at = clock_timestamp(), published_id = published where id = target;
  when 'hide', 'restore' then
    perform pg_advisory_xact_lock(678203410);
    update cafe_private.messages set hidden_at = case when action = 'hide' then now() end where id = target;
    get diagnostics affected = row_count;
    if affected <> 1 then raise exception 'Message introuvable.' using errcode = '22023'; end if;
    update public.cafe_revision set version = version + 1 where id = 1;
  when 'suspend', 'resume' then
    perform pg_advisory_xact_lock(678203410);
    duration := (data->>'duration')::integer;
    if action = 'suspend' and (duration is null or duration not in (0, 1, 7, 30)) then
      raise exception 'Durée invalide.' using errcode = '22023';
    end if;
    author := coalesce((data->>'author')::uuid, (select author_id from cafe_private.messages where id = target));
    update cafe_private.members set suspended = action = 'suspend',
      suspended_until = case when action = 'suspend' and duration > 0 then now() + duration * interval '24 hours' end
    where public_id = author;
    get diagnostics affected = row_count;
    if affected <> 1 then raise exception 'Membre introuvable.' using errcode = '22023'; end if;
    update public.cafe_revision set version = version + 1 where id = 1;
  when 'resolve' then
    update cafe_private.reports set resolved_at = now() where message_id = target and resolved_at is null;
    get diagnostics affected = row_count;
    if affected = 0 then raise exception 'Signalement déjà traité ou introuvable.' using errcode = '22023'; end if;
  when 'reply' then
    perform pg_advisory_xact_lock(678203410);
    reply_body := btrim(coalesce(data->>'body',''));
    if char_length(reply_body) not between 1 and 1500 or not exists
      (select 1 from cafe_private.messages where id=target and hidden_at is null) then
      raise exception 'Réponse ou message invalide.' using errcode = '22023';
    end if;
    insert into cafe_private.messages (pseudo, body, reply_to, request_id)
    values ('Les Courriers du Cœur', reply_body, target, gen_random_uuid());
    update public.cafe_revision set version = version + 1 where id = 1;
  else
    raise exception 'Action inconnue.' using errcode = '22023';
  end case;
  insert into cafe_private.moderation_history(action,target_id,author_id)
  values (action,target,author);
  return '{}'::jsonb;
end $$;


commit;
