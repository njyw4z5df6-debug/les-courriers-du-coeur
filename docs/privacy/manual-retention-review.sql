create or replace function cdc_privacy.retention_review()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
begin
 if not cdc_privacy.is_moderator() then raise exception 'Accès réservé à la modération' using errcode='42501';end if;
 return jsonb_build_object('checked_at',now(),
 'inactive_accounts',(select count(*) from auth.users where coalesce(last_sign_in_at,created_at)<now()-interval '24 months'),
 'unpublished_letters',(select count(*) from public.courriers where statut<>'valide' and created_at<now()-interval '6 months'),
 'cafe_messages',(select count(*) from cafe_private.messages where sent_at<now()-interval '90 days'),
 'chat_messages',(select count(*) from heart_chat_private.messages where sent_at<now()-interval '12 months'));
end;$$;
revoke all on function cdc_privacy.retention_review() from public,anon,authenticated;
grant execute on function cdc_privacy.retention_review() to authenticated;
create or replace function public.cdc_retention_review()
returns jsonb language sql stable security invoker set search_path=pg_catalog as $$ select cdc_privacy.retention_review(); $$;
revoke all on function public.cdc_retention_review() from public,anon,authenticated;
grant execute on function public.cdc_retention_review() to authenticated;