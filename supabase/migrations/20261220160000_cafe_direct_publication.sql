-- Publication directe : conservation des protections et de la modération a posteriori.
-- Les anciennes soumissions restent inchangées.
CREATE OR REPLACE FUNCTION cafe_private.member(action text, data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    -- Keep idempotency, rate limits and suspension checks.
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
    -- Count each submission once, including rejected posts and directly published messages.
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
    insert into cafe_private.messages (author_id, pseudo, avatar, body, reply_to, request_id)
    values (me.public_id, nickname, case when account.raw_user_meta_data->>'avatar' in
      ('fleur','soleil','lune','plume','coeur','olivier','papillon','lettre','etoile','marguerite','branche','constellation')
      then account.raw_user_meta_data->>'avatar' end, message, parent, request_key)
    returning id into target;
    update public.cafe_revision set version = version + 1 where id = 1;
    return jsonb_build_object('id', target, 'status', 'published');
  else
    raise exception 'Action inconnue.' using errcode = '22023';
  end case;
end $function$
;

