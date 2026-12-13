-- Local isolated database only. Never run these fixtures against shared data.
do $$
declare
  c bigint;
  pending_id bigint;
  alice uuid := 'b2f3dd31-11d3-4ad0-8274-271c7d747e07';
begin
  if has_table_privilege('authenticated','public.cdc_courrier_photos','SELECT') or
     has_table_privilege('anon','public.cdc_courrier_photos','SELECT') or
     has_function_privilege('authenticated','public.cdc_read_courrier_photo(bigint, boolean)','EXECUTE') or
     has_function_privilege('authenticated','public.cdc_create_courrier_photo(uuid,text,text,text,text,text)','EXECUTE') or
     has_function_privilege('authenticated','public.cdc_moderate_courrier_photo(bigint,text)','EXECUTE') then
    raise exception 'Direct access must be denied';
  end if;
  set local role service_role;
  select public.cdc_create_courrier_photo(alice,'Alice','Deuil','Tout est fictif','fleur','AQIDBA==') into c;
  if public.cdc_read_courrier_photo(c,false) is not null or public.cdc_read_courrier_photo(c,true) is null then
    raise exception 'Pending must be visible to admin only';
  end if;
  update public.courriers set statut = 'valide', valide = true where id = c;
  if public.cdc_read_courrier_photo(c,false) is not null then
    raise exception 'Text approval must not publish the photo';
  end if;
  perform public.cdc_moderate_courrier_photo(c,'approve');
  if public.cdc_read_courrier_photo(c,false)->>'image' is distinct from 'AQIDBA==' then
    raise exception 'Both approvals must make the photo readable';
  end if;
  perform public.cdc_moderate_courrier_photo(c,'remove');
  if public.cdc_read_courrier_photo(c,false) is not null or not exists(select 1 from public.courriers where id = c) then
    raise exception 'Removing a photo must preserve its letter';
  end if;
  select public.cdc_create_courrier_photo(alice,'Alice','Deuil','Toujours fictif','fleur','AQIDBA==') into pending_id;
  perform public.cdc_moderate_courrier_photo(pending_id,'approve');
  if public.cdc_read_courrier_photo(pending_id,false) is not null then
    raise exception 'Photo approval alone must not publish it';
  end if;
  update public.courriers set statut = 'refuse' where id = pending_id;
  if exists(select 1 from public.cdc_courrier_photos where courrier_id = pending_id) then
    raise exception 'Refusing a letter must purge its attachment';
  end if;
  begin
    perform public.cdc_create_courrier_photo(alice,'Alice','Deuil','Ne doit pas rester','fleur','AQ==');
    raise exception 'Small payload should be rejected';
  exception when check_violation then
    if exists(select 1 from public.courriers where message = 'Ne doit pas rester') then
      raise exception 'Failed photo stores must not create letters';
    end if;
  end;
end;
$$;
