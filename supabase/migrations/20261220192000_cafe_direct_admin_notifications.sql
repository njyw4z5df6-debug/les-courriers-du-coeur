-- Notify subscribed administrators of newly published Café messages, without moderation.
create trigger notify_admin_cafe_published after insert on cafe_private.messages for each row
  when (new.hidden_at is null) execute function cafe_private.enqueue_admin_contribution();

CREATE OR REPLACE FUNCTION public.admin_claim_contribution_push()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
       or (c.source='submissions' and exists(select from cafe_private.submissions where id=c.source_id and decided_at is null))
       or (c.source='messages' and exists(select from cafe_private.messages where id=c.source_id and hidden_at is null));
  return batch;
end $function$;
