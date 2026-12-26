-- 근무 스케줄: 알바(PT) 지원. 표는 새로 만들지 않고 함수만 추가·변경
-- 알바 명단은 config/main 의 pt 목록에 있고, 출퇴근 프로그램 직원(att_staff)과 attId 로 연결

create or replace function public.sch_is_pt(p_sid text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from sch_docs c, jsonb_array_elements(coalesce(c.data->'pt', '[]')) p
                 where c.path = 'config/main' and p->>'id' = p_sid)
$$;

-- 근무 앱 등록(sch_devices) 또는 출퇴근 앱 등록(att_devices, 알바만)으로 본인 확인
create or replace function public.sch_staff_of(p_token text) returns text
language sql stable security definer set search_path = public, extensions as $$
  select coalesce(
    (select d.staff_id from sch_devices d
      where d.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
        and exists (select 1 from sch_docs c, jsonb_array_elements(coalesce(c.data->'staff', '[]') || coalesce(c.data->'pt', '[]')) s
                    where c.path = 'config/main' and s->>'id' = d.staff_id)),
    (select p->>'id' from att_devices ad join att_staff s on s.id = ad.staff_id and s.active,
            sch_docs c, jsonb_array_elements(coalesce(c.data->'pt', '[]')) p
      where ad.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
        and c.path = 'config/main' and p->>'attId' = s.id::text
      limit 1))
$$;

-- 알바 본인의 출퇴근 기록 (날짜별 첫 출근, 그 뒤 마지막 퇴근)
create or replace function public.sch_pt_att(p_sid text, p_months text[]) returns json
language sql stable security definer set search_path = public as $$
  with a as (
    select (p->>'attId')::uuid id from sch_docs c, jsonb_array_elements(coalesce(c.data->'pt', '[]')) p
     where c.path = 'config/main' and p->>'id' = p_sid
       and p->>'attId' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' limit 1),
  d as (
    select l.work_date, min(l.ts) filter (where l.type = 'in') i, bool_or(l.edited) ed
      from att_logs l, a where l.staff_id = a.id and not l.void
       and to_char(l.work_date, 'YYYY-MM') = any (coalesce(p_months, '{}'))
     group by l.work_date)
  select coalesce(json_object_agg(d.work_date::text, json_build_object(
      'i', (extract(epoch from d.i) * 1000)::bigint,
      'o', (select (extract(epoch from max(l.ts)) * 1000)::bigint from att_logs l, a
             where l.staff_id = a.id and l.work_date = d.work_date and not l.void and l.type = 'out' and (d.i is null or l.ts > d.i)),
      'ed', coalesce(d.ed, false))), '{}'::json)
  from d
$$;

create or replace function public.sch_load(p_token text, p_months text[]) returns json
language plpgsql security definer set search_path = public as $$
declare sid text; ms json; pt boolean; mo text[];
begin
  sid := sch_staff_of(p_token);
  if sid is null then return json_build_object('ok', false, 'error', 'no_device'); end if;
  pt := sch_is_pt(sid);
  update sch_devices set last_used = now() where staff_id = sid and (last_used is null or last_used < now() - interval '5 minutes');
  mo := array(select m from unnest(coalesce(p_months, '{}')) m where m ~ '^[0-9]{4}-[0-9]{2}$' limit 6);
  select coalesce(json_object_agg(substr(path, 8), data), '{}'::json) into ms from sch_docs
    where path = any (array(select 'months/' || m from unnest(mo) m));
  return json_build_object('ok', true, 'sid', sid, 'pt', pt, 'today', sch_today(), 'now', (extract(epoch from now()) * 1000)::bigint,
    'config', (select data from sch_docs where path = 'config/main'),
    'perms', (select data->'perms' from sch_docs where path = 'acl/main'),
    'months', ms,
    'req', case when pt then null else (select data from sch_docs where path = 'reqs/' || sid) end,
    'appr', case when pt then null else (select data from sch_docs where path = 'appr/' || sid) end,
    'att', case when pt then sch_pt_att(sid, mo) else null end);
end $$;

-- 관리자: 출퇴근 프로그램 직원 목록 (연결용, 시급 등은 보내지 않음)
create or replace function public.sch_admin_att_staff() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not sch_is_admin() then raise exception 'not admin'; end if;
  return (select coalesce(json_agg(json_build_object('id', id, 'name', name, 'dept', dept, 'hours', base_hours, 'active', active) order by name), '[]'::json) from att_staff);
end $$;

CREATE OR REPLACE FUNCTION public.sch_save(p_token text, p_doc jsonb)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
declare
  sid text; old jsonb; cfg jsonb; ap jsonb; td date := sch_today(); nowms bigint := (extract(epoch from now()) * 1000)::bigint;
  ro jsonb; ro_ok boolean; items jsonb := '[]'; ot jsonb := '[]'; o jsonb; n jsonb; k text; d date; h numeric; e jsonb; srv bigint;
  seen text[] := '{}'; nnew int := 0;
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
      items := items || jsonb_build_array(jsonb_build_object('ym', n->>'ym', 'day', (n->>'day')::int, 'k', n->>'k',
        'at', coalesce((select (x->>'at')::bigint from jsonb_array_elements(case when jsonb_typeof(old->'items') = 'array' then old->'items' else '[]' end) x
          where x->>'ym' = n->>'ym' and x->>'day' = n->>'day' and x->>'k' = n->>'k' limit 1), nowms)));
      seen := seen || k;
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

create or replace function public.sch_register(p_code text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare c sch_codes; tok text; norm text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')); nm text; used int;
begin
  if length(norm) <> 8 then return json_build_object('ok', false, 'error', 'bad_code'); end if;
  select * into c from sch_codes where code_hash = encode(extensions.digest(norm, 'sha256'), 'hex') and expires_at > now() for update;
  if c.staff_id is null then return json_build_object('ok', false, 'error', 'bad_code'); end if;
  select count(*) into used from sch_devices where staff_id = c.staff_id and created_at >= c.created_at;
  if used >= 3 then
    delete from sch_codes where code_hash = c.code_hash;
    return json_build_object('ok', false, 'error', 'bad_code');
  end if;
  select s->>'name' into nm from sch_docs d, jsonb_array_elements(coalesce(d.data->'staff', '[]') || coalesce(d.data->'pt', '[]')) s where d.path = 'config/main' and s->>'id' = c.staff_id;
  if nm is null then return json_build_object('ok', false, 'error', 'no_staff'); end if;
  delete from sch_devices where staff_id = c.staff_id and token_hash not in (
    select token_hash from sch_devices where staff_id = c.staff_id order by greatest(created_at, coalesce(last_used, created_at)) desc limit 2);
  tok := encode(extensions.gen_random_bytes(24), 'hex');
  insert into sch_devices(token_hash, staff_id) values (encode(extensions.digest(tok, 'sha256'), 'hex'), c.staff_id);
  if used + 1 >= 3 then delete from sch_codes where code_hash = c.code_hash; end if;
  return json_build_object('ok', true, 'token', tok, 'staff_id', c.staff_id, 'name', nm);
end $$;

revoke all on function public.sch_is_pt(text) from public, anon, authenticated;
revoke all on function public.sch_staff_of(text) from public, anon, authenticated;
revoke all on function public.sch_pt_att(text, text[]) from public, anon, authenticated;
revoke all on function public.sch_load(text, text[]) from public;
grant execute on function public.sch_load(text, text[]) to anon, authenticated;
revoke all on function public.sch_admin_att_staff() from public, anon;
grant execute on function public.sch_admin_att_staff() to authenticated;
