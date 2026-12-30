CREATE OR REPLACE FUNCTION public.sch_save(p_token text, p_doc jsonb)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
declare
  sid text; old jsonb; cfg jsonb; ap jsonb; td date := sch_today(); nowms bigint := (extract(epoch from now()) * 1000)::bigint;
  ro jsonb; ro_ok boolean; items jsonb := '[]'; ot jsonb := '[]'; o jsonb; n jsonb; k text; d date; h numeric; e jsonb; srv bigint;
  seen text[] := '{}'; nnew int := 0; fresh text[] := '{}'; mxv int; cnt int; fk text;
begin
  sid := sch_staff_of(p_token);
  if sid is null then return json_build_object('ok', false, 'error', 'no_device'); end if;
  if sch_is_pt(sid) then return json_build_object('ok', false, 'error', 'pt'); end if;
  if p_doc is null or jsonb_typeof(p_doc) <> 'object' or length(p_doc::text) > 150000 then
    return json_build_object('ok', false, 'error', 'too_big'); end if;
  select data into old from sch_docs where path = 'reqs/' || sid; old := coalesce(old, '{}');
  select data into cfg from sch_docs where path = 'config/main';
  select data->'st' into ap from sch_docs where path = 'appr/' || sid; ap := coalesce(ap, '{}');
  ro := cfg->'reqOpen';
  ro_ok := ro is not null and jsonb_typeof(ro) = 'object' and (ro->>'ym') >= to_char(td, 'YYYY-MM')
           and (coalesce(ro->>'until', '') = '' or td <= (ro->>'until')::date);

  for o in select * from jsonb_array_elements(case when jsonb_typeof(old->'items') = 'array' then old->'items' else '[]' end) loop
    k := (o->>'ym') || '_' || (o->>'day');
    if ap->k->>'s' in ('ok', 'no') and ap->k->>'k' = o->>'k' and not (k = any(seen)) then
      items := items || jsonb_build_array(o); seen := seen || k; end if;
  end loop;
  for n in select * from jsonb_array_elements(case when jsonb_typeof(p_doc->'items') = 'array' then p_doc->'items' else '[]' end) loop
    if jsonb_array_length(items) >= 300 then exit; end if;
    if coalesce(n->>'ym', '') !~ '^[0-9]{4}-[0-9]{2}$' or coalesce(n->>'day', '') !~ '^[0-9]{1,2}$'
       or (n->>'day')::int not between 1 and 31 or coalesce(n->>'k', '') not in ('O','Y','M','V','K','P','X','H') then continue; end if;
    k := (n->>'ym') || '_' || (n->>'day');
    if k = any(seen) then continue; end if;
    if exists (select 1 from jsonb_array_elements(case when jsonb_typeof(old->'items') = 'array' then old->'items' else '[]' end) x
               where x->>'ym' = n->>'ym' and x->>'day' = n->>'day' and x->>'k' = n->>'k')
       or (ro_ok and n->>'ym' = ro->>'ym') then
      if not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(old->'items') = 'array' then old->'items' else '[]' end) x
               where x->>'ym' = n->>'ym' and x->>'day' = n->>'day' and x->>'k' = n->>'k') then fresh := fresh || k; end if;
      items := items || jsonb_build_array(jsonb_build_object('ym', n->>'ym', 'day', (n->>'day')::int, 'k', n->>'k',
        'at', coalesce((select (x->>'at')::bigint from jsonb_array_elements(case when jsonb_typeof(old->'items') = 'array' then old->'items' else '[]' end) x
          where x->>'ym' = n->>'ym' and x->>'day' = n->>'day' and x->>'k' = n->>'k' limit 1), nowms)));
      seen := seen || k;
    end if;
  end loop;

  -- 관리자가 정한 1인당 신청 개수를 넘는 새 신청은 받지 않아요 (반려된 건 개수에서 빼요)
  foreach fk in array fresh loop
    mxv := case when coalesce(cfg->'reqMax'->>split_part(fk, '_', 1), '') ~ '^[0-9]+$' then (cfg->'reqMax'->>split_part(fk, '_', 1))::int else 0 end;
    if mxv > 0 then
      select count(*) into cnt from jsonb_array_elements(items) x
        where x->>'ym' = split_part(fk, '_', 1) and coalesce(ap->((x->>'ym') || '_' || (x->>'day'))->>'s', '') <> 'no';
      if cnt > mxv then
        items := (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(items) x where (x->>'ym') || '_' || (x->>'day') <> fk);
      end if;
    end if;
  end loop;

  seen := '{}';
  for o in select * from jsonb_array_elements(case when jsonb_typeof(old->'ot') = 'array' then old->'ot' else '[]' end) loop
    select x into n from jsonb_array_elements(case when jsonb_typeof(p_doc->'ot') = 'array' then p_doc->'ot' else '[]' end) x where x->>'id' = o->>'id' limit 1;
    srv := coalesce((o->>'srv')::bigint, 0);
    if nowms - srv > 20000 then
      e := o - 'chg';
      if n is not null and jsonb_typeof(n->'chg') = 'object' then
        h := case when coalesce(n->'chg'->>'h', '') ~ '^[0-9]+(\.[0-9]+)?$' then (n->'chg'->>'h')::numeric else -1 end;
        if h between 0 and 16 and h * 2 = round(h * 2) then
          e := e || jsonb_build_object('chg', jsonb_build_object('h', h, 'why', left(coalesce(n->'chg'->>'why', ''), 60), 'at', nowms));
        end if;
      end if;
      ot := ot || jsonb_build_array(e); seen := seen || (o->>'id');
    elsif n is not null then
      begin
        d := (n->>'date')::date; h := (n->>'h')::numeric;
        if (n->>'k') in ('add', 'use') and h > 0 and h <= 16 and h * 2 = round(h * 2) then
          ot := ot || jsonb_build_array(jsonb_build_object('id', o->>'id', 'date', d::text, 'k', n->>'k', 'h', h,
            'note', left(coalesce(n->>'note', ''), 80), 'at', srv, 'srv', srv) || case when d < td - 1 or d > td then '{"late":true}'::jsonb else '{}' end);
          seen := seen || (o->>'id');
        end if;
      exception when others then null; end;
    end if;
  end loop;
  for n in select * from jsonb_array_elements(case when jsonb_typeof(p_doc->'ot') = 'array' then p_doc->'ot' else '[]' end) loop
    if (n->>'id') = any(seen) or coalesce(n->>'id', '') !~ '^[a-z0-9]{1,30}$' then continue; end if;
    if exists (select 1 from jsonb_array_elements(case when jsonb_typeof(old->'ot') = 'array' then old->'ot' else '[]' end) x where x->>'id' = n->>'id') then continue; end if;
    if nnew >= 5 or jsonb_array_length(ot) >= 3000 then exit; end if;
    begin
      d := (n->>'date')::date; h := (n->>'h')::numeric;
      if (n->>'k') in ('add', 'use') and h > 0 and h <= 16 and h * 2 = round(h * 2) and d > td - 400 then
        ot := ot || jsonb_build_array(jsonb_build_object('id', n->>'id', 'date', d::text, 'k', n->>'k', 'h', h,
          'note', left(coalesce(n->>'note', ''), 80), 'at', nowms, 'srv', nowms) || case when d < td - 1 or d > td then '{"late":true}'::jsonb else '{}' end);
        seen := seen || (n->>'id'); nnew := nnew + 1;
      end if;
    exception when others then null; end;
  end loop;

  insert into sch_docs(path, data) values ('reqs/' || sid, jsonb_build_object('staffId', sid, 'items', items, 'ot', ot))
    on conflict (path) do update set data = excluded.data;
  return json_build_object('ok', true, 'req', jsonb_build_object('staffId', sid, 'items', items, 'ot', ot));
end $fn$;
