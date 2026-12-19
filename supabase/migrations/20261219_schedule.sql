-- 보테가 근무 스케줄 (sch_*) : 룸서비스·출퇴근 표는 건드리지 않고 새 표만 추가
create table public.sch_docs (
  path text primary key check (path ~ '^(config|acl|months|reqs|appr)/[A-Za-z0-9_.-]{1,40}$'),
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create table public.sch_admins (
  email text primary key,
  staff_id text,
  owner boolean not null default false
);
create table public.sch_devices (
  token_hash text primary key,
  staff_id text not null,
  created_at timestamptz not null default now(),
  last_used timestamptz
);
create index sch_devices_staff_idx on public.sch_devices(staff_id);
create table public.sch_codes (
  code_hash text primary key,
  staff_id text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.sch_docs enable row level security;
alter table public.sch_admins enable row level security;
alter table public.sch_devices enable row level security;
alter table public.sch_codes enable row level security;
revoke all on public.sch_docs, public.sch_admins, public.sch_devices, public.sch_codes from anon;
revoke all on public.sch_admins, public.sch_codes from authenticated;

create or replace function public.sch_is_admin() returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.sch_admins where email = lower(coalesce(auth.jwt() ->> 'email', ''))) $$;
revoke all on function public.sch_is_admin() from public, anon;
grant execute on function public.sch_is_admin() to authenticated;

create policy sch_docs_admin on public.sch_docs for all to authenticated using (public.sch_is_admin()) with check (public.sch_is_admin());
create policy sch_devices_admin_read on public.sch_devices for select to authenticated using (public.sch_is_admin());
create policy sch_devices_admin_del on public.sch_devices for delete to authenticated using (public.sch_is_admin());
grant select, insert, update, delete on public.sch_docs to authenticated;
grant select, delete on public.sch_devices to authenticated;

create or replace function public.sch_touch() returns trigger language plpgsql set search_path = public as
$$ begin new.updated_at := now(); return new; end $$;
create trigger sch_docs_touch before update on public.sch_docs for each row execute function public.sch_touch();

create or replace function public.sch_today() returns date language sql stable set search_path = public as
$$ select (now() at time zone 'Asia/Seoul')::date $$;

-- 관리자: 내 계정 정보
create or replace function public.sch_me_admin() returns json
language plpgsql stable security definer set search_path = public as $$
declare a sch_admins;
begin
  select * into a from sch_admins where email = lower(coalesce(auth.jwt() ->> 'email', ''));
  if not found then return json_build_object('admin', false); end if;
  return json_build_object('admin', true, 'owner', a.owner, 'staff_id', a.staff_id, 'email', a.email, 'today', sch_today());
end $$;

-- 관리자: 직원 휴대폰 등록 코드 (8자, 10분, 한 번만)
create or replace function public.sch_admin_new_code(p_staff text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare alpha text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; b bytea; c text := ''; i int;
begin
  if not sch_is_admin() then raise exception 'not admin'; end if;
  if p_staff !~ '^[A-Za-z0-9_-]{1,40}$' then raise exception 'bad staff'; end if;
  b := extensions.gen_random_bytes(8);
  for i in 0..7 loop c := c || substr(alpha, (get_byte(b, i) % 32) + 1, 1); end loop;
  delete from sch_codes where staff_id = p_staff or expires_at < now();
  insert into sch_codes(code_hash, staff_id, expires_at)
    values (encode(extensions.digest(c, 'sha256'), 'hex'), p_staff, now() + interval '10 minutes');
  return json_build_object('code', substr(c, 1, 4) || '-' || substr(c, 5, 4), 'expires_at', now() + interval '10 minutes');
end $$;

create or replace function public.sch_admin_unregister(p_staff text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not sch_is_admin() then raise exception 'not admin'; end if;
  delete from sch_devices where staff_id = p_staff;
  delete from sch_codes where staff_id = p_staff;
end $$;

-- 직원: 등록 코드 → 이 휴대폰 토큰 (한 사람당 휴대폰 1대)
create or replace function public.sch_register(p_code text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare c sch_codes; tok text; norm text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')); nm text;
begin
  if length(norm) <> 8 then return json_build_object('ok', false, 'error', 'bad_code'); end if;
  delete from sch_codes where code_hash = encode(extensions.digest(norm, 'sha256'), 'hex') and expires_at > now() returning * into c;
  if c.staff_id is null then return json_build_object('ok', false, 'error', 'bad_code'); end if;
  select s->>'name' into nm from sch_docs d, jsonb_array_elements(d.data->'staff') s where d.path = 'config/main' and s->>'id' = c.staff_id;
  if nm is null then return json_build_object('ok', false, 'error', 'no_staff'); end if;
  delete from sch_devices where staff_id = c.staff_id;
  tok := encode(extensions.gen_random_bytes(24), 'hex');
  insert into sch_devices(token_hash, staff_id) values (encode(extensions.digest(tok, 'sha256'), 'hex'), c.staff_id);
  return json_build_object('ok', true, 'token', tok, 'staff_id', c.staff_id, 'name', nm);
end $$;

create or replace function public.sch_staff_of(p_token text) returns text
language sql stable security definer set search_path = public, extensions as $$
  select d.staff_id from sch_devices d
  where d.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
    and exists (select 1 from sch_docs c, jsonb_array_elements(c.data->'staff') s where c.path = 'config/main' and s->>'id' = d.staff_id)
$$;
revoke all on function public.sch_staff_of(text) from public, anon, authenticated;

-- 직원: 화면에 필요한 것만 읽기 (설정, 근무표, 내 신청·기록, 내 승인 상태)
create or replace function public.sch_load(p_token text, p_months text[]) returns json
language plpgsql security definer set search_path = public as $$
declare sid text; ms json;
begin
  sid := sch_staff_of(p_token);
  if sid is null then return json_build_object('ok', false, 'error', 'no_device'); end if;
  update sch_devices set last_used = now() where staff_id = sid and (last_used is null or last_used < now() - interval '5 minutes');
  select coalesce(json_object_agg(substr(path, 8), data), '{}'::json) into ms from sch_docs
    where path = any (array(select 'months/' || m from unnest(coalesce(p_months, '{}')) m where m ~ '^[0-9]{4}-[0-9]{2}$' limit 6));
  return json_build_object('ok', true, 'sid', sid, 'today', sch_today(), 'now', (extract(epoch from now()) * 1000)::bigint,
    'config', (select data from sch_docs where path = 'config/main'),
    'perms', (select data->'perms' from sch_docs where path = 'acl/main'),
    'months', ms,
    'req', (select data from sch_docs where path = 'reqs/' || sid),
    'appr', (select data from sch_docs where path = 'appr/' || sid));
end $$;

-- 직원: 내 신청·연장 기록 저장. 서버가 규칙을 강제:
--  * 새 연장 기록에는 서버 시각을 찍고, 어제보다 이전·미래 날짜면 '늦은 입력'
--  * 저장 20초가 지난 기록은 바꾸거나 지울 수 없음 (수정 요청 chg만 가능)
--  * 처리된(승인·반려) 휴무 신청은 지울 수 없고, 새 신청은 신청 기간에만
create or replace function public.sch_save(p_token text, p_doc jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare
  sid text; old jsonb; cfg jsonb; ap jsonb; td date := sch_today(); nowms bigint := (extract(epoch from now()) * 1000)::bigint;
  ro jsonb; ro_ok boolean; items jsonb := '[]'; ot jsonb := '[]'; o jsonb; n jsonb; k text; d date; h numeric; e jsonb; ch jsonb; srv bigint;
  seen text[] := '{}'; nnew int := 0;
begin
  sid := sch_staff_of(p_token);
  if sid is null then return json_build_object('ok', false, 'error', 'no_device'); end if;
  if p_doc is null or jsonb_typeof(p_doc) <> 'object' or length(p_doc::text) > 150000 then
    return json_build_object('ok', false, 'error', 'too_big'); end if;
  select data into old from sch_docs where path = 'reqs/' || sid; old := coalesce(old, '{}');
  select data into cfg from sch_docs where path = 'config/main';
  select data->'st' into ap from sch_docs where path = 'appr/' || sid; ap := coalesce(ap, '{}');
  ro := cfg->'reqOpen';
  ro_ok := ro is not null and jsonb_typeof(ro) = 'object' and (ro->>'ym') >= to_char(td, 'YYYY-MM')
           and (coalesce(ro->>'until', '') = '' or td <= (ro->>'until')::date);

  -- 휴무 신청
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
    -- 예전부터 있던 신청이면 그대로, 새 신청이면 신청 기간·달이 맞을 때만
    if exists (select 1 from jsonb_array_elements(case when jsonb_typeof(old->'items') = 'array' then old->'items' else '[]' end) x
               where x->>'ym' = n->>'ym' and x->>'day' = n->>'day' and x->>'k' = n->>'k')
       or (ro_ok and n->>'ym' = ro->>'ym') then
      items := items || jsonb_build_array(jsonb_build_object('ym', n->>'ym', 'day', (n->>'day')::int, 'k', n->>'k',
        'at', coalesce((select (x->>'at')::bigint from jsonb_array_elements(case when jsonb_typeof(old->'items') = 'array' then old->'items' else '[]' end) x
          where x->>'ym' = n->>'ym' and x->>'day' = n->>'day' and x->>'k' = n->>'k' limit 1), nowms)));
      seen := seen || k;
    end if;
  end loop;

  -- 연장·소진 기록
  seen := '{}';
  for o in select * from jsonb_array_elements(case when jsonb_typeof(old->'ot') = 'array' then old->'ot' else '[]' end) loop
    select x into n from jsonb_array_elements(case when jsonb_typeof(p_doc->'ot') = 'array' then p_doc->'ot' else '[]' end) x where x->>'id' = o->>'id' limit 1;
    srv := coalesce((o->>'srv')::bigint, 0);
    if nowms - srv > 20000 then
      -- 확정: 원래 값 유지, 수정 요청(chg)만 받기
      e := o - 'chg';
      if n is not null and jsonb_typeof(n->'chg') = 'object' then
        h := case when coalesce(n->'chg'->>'h', '') ~ '^[0-9]+(\.[0-9]+)?$' then (n->'chg'->>'h')::numeric else -1 end;
        if h between 0 and 16 and h * 2 = round(h * 2) then
          e := e || jsonb_build_object('chg', jsonb_build_object('h', h, 'why', left(coalesce(n->'chg'->>'why', ''), 60), 'at', nowms));
        end if;
      end if;
      ot := ot || jsonb_build_array(e); seen := seen || (o->>'id');
    elsif n is not null then
      -- 20초 안: 고칠 수 있음 (서버 시각은 그대로)
      begin
        d := (n->>'date')::date; h := (n->>'h')::numeric;
        if (n->>'k') in ('add', 'use') and h > 0 and h <= 16 and h * 2 = round(h * 2) then
          ot := ot || jsonb_build_array(jsonb_build_object('id', o->>'id', 'date', d::text, 'k', n->>'k', 'h', h,
            'note', left(coalesce(n->>'note', ''), 80), 'at', srv, 'srv', srv) || case when d < td - 1 or d > td then '{"late":true}'::jsonb else '{}' end);
          seen := seen || (o->>'id');
        end if;
      exception when others then null; end;
    end if;
    -- 20초 안에 지운 기록은 그냥 빠짐 (취소)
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
end $$;

revoke all on function public.sch_me_admin(), public.sch_admin_new_code(text), public.sch_admin_unregister(text),
  public.sch_register(text), public.sch_load(text, text[]), public.sch_save(text, jsonb), public.sch_today() from public;
grant execute on function public.sch_register(text), public.sch_load(text, text[]), public.sch_save(text, jsonb) to anon, authenticated;
grant execute on function public.sch_me_admin(), public.sch_admin_new_code(text), public.sch_admin_unregister(text), public.sch_today() to authenticated;

insert into public.sch_admins(email, staff_id, owner) values ('hotel_museo@naver.com', 's1', true);

-- (추가) 관리자용 함수는 로그인 안 한 사용자(anon)에게 실행 권한 없음
revoke execute on function public.sch_me_admin(), public.sch_admin_new_code(text), public.sch_admin_unregister(text),
  public.sch_is_admin(), public.sch_today(), public.sch_touch(), public.sch_staff_of(text) from anon;
revoke execute on function public.sch_touch(), public.sch_staff_of(text) from authenticated;
