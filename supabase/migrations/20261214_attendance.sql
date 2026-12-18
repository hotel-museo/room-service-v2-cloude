-- PT 출퇴근 (att_*) : 룸서비스 테이블은 건드리지 않고 새 테이블만 추가
create table public.att_staff (
  id uuid primary key default gen_random_uuid(),
  emp_no text not null unique,
  name text not null,
  dept text default '',
  pin_hash text,
  wage integer default 0,
  juhu_incl boolean default false,
  phone text default '',
  start_date date,
  memo text default '',
  active boolean not null default true,
  fail_count integer not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);
create table public.att_devices (
  token_hash text primary key,
  staff_id uuid not null references public.att_staff(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_used timestamptz
);
create table public.att_logs (
  id bigserial primary key,
  staff_id uuid not null references public.att_staff(id) on delete cascade,
  work_date date not null,
  type text not null check (type in ('in','out')),
  ts timestamptz not null default now(),
  void boolean not null default false,
  void_reason text,
  edited boolean not null default false,
  reason text,
  created_at timestamptz not null default now()
);
create index att_logs_date_idx on public.att_logs(work_date);
create index att_logs_staff_idx on public.att_logs(staff_id, work_date);
create index att_devices_staff_idx on public.att_devices(staff_id);
create table public.att_kiosk (
  id integer primary key default 1 check (id = 1),
  secret bytea not null default extensions.gen_random_bytes(32),
  pass_hash text
);
insert into public.att_kiosk(id) values (1);

alter table public.att_staff enable row level security;
alter table public.att_devices enable row level security;
alter table public.att_logs enable row level security;
alter table public.att_kiosk enable row level security;

create policy att_staff_admin on public.att_staff for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy att_logs_admin on public.att_logs for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy att_devices_admin_read on public.att_devices for select to authenticated using (public.is_admin());
create policy att_devices_admin_del on public.att_devices for delete to authenticated using (public.is_admin());

revoke all on public.att_staff, public.att_devices, public.att_logs, public.att_kiosk from anon;
revoke all on public.att_kiosk from authenticated;

create or replace function public.att_window() returns bigint language sql stable set search_path = public as
$$ select floor(extract(epoch from now()) / 30)::bigint $$;

create or replace function public.att_sig(w bigint) returns text language sql stable security definer set search_path = public, extensions as
$$ select substr(encode(extensions.hmac(convert_to(w::text,'UTF8'), (select secret from public.att_kiosk where id = 1), 'sha256'), 'hex'), 1, 16) $$;
revoke all on function public.att_sig(bigint) from public, anon, authenticated;

-- PC 키오스크: 비밀번호 확인 후 30초짜리 코드 발급
create or replace function public.att_kiosk_code(p_pass text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare h text; w bigint;
begin
  select pass_hash into h from att_kiosk where id = 1;
  if h is null or p_pass is null or extensions.crypt(p_pass, h) <> h then
    return json_build_object('ok', false, 'error', 'bad_pass');
  end if;
  w := att_window();
  return json_build_object('ok', true, 'code', w::text || '.' || att_sig(w),
    'left', 30 - (extract(epoch from now())::bigint % 30));
end $$;

-- 휴대폰 최초 등록: 사번 + PIN → 기기 토큰 (한 사람당 휴대폰 1대, 5번 틀리면 10분 잠금)
create or replace function public.att_register(p_emp_no text, p_pin text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare s att_staff; tok text;
begin
  select * into s from att_staff where lower(emp_no) = lower(trim(p_emp_no)) and active;
  if not found then return json_build_object('ok', false, 'error', 'no_staff'); end if;
  if s.locked_until is not null and s.locked_until > now() then
    return json_build_object('ok', false, 'error', 'locked'); end if;
  if s.pin_hash is null or p_pin is null or extensions.crypt(p_pin, s.pin_hash) <> s.pin_hash then
    update att_staff set fail_count = case when fail_count + 1 >= 5 then 0 else fail_count + 1 end,
      locked_until = case when fail_count + 1 >= 5 then now() + interval '10 minutes' else locked_until end
    where id = s.id;
    return json_build_object('ok', false, 'error', 'bad_pin');
  end if;
  update att_staff set fail_count = 0, locked_until = null where id = s.id;
  delete from att_devices where staff_id = s.id;
  tok := encode(extensions.gen_random_bytes(24), 'hex');
  insert into att_devices(token_hash, staff_id) values (encode(extensions.digest(tok, 'sha256'), 'hex'), s.id);
  return json_build_object('ok', true, 'token', tok, 'name', s.name, 'emp_no', s.emp_no);
end $$;

create or replace function public.att_staff_by_token(p_token text) returns att_staff
language sql stable security definer set search_path = public, extensions as $$
  select s.* from att_devices d join att_staff s on s.id = d.staff_id
  where d.token_hash = encode(extensions.digest(coalesce(p_token,''), 'sha256'), 'hex') and s.active
$$;
revoke all on function public.att_staff_by_token(text) from public, anon, authenticated;

create or replace function public.att_me(p_token text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare s att_staff; d date := (now() at time zone 'Asia/Seoul')::date; li timestamptz; lo timestamptz;
begin
  s := att_staff_by_token(p_token);
  if s.id is null then return json_build_object('ok', false, 'error', 'no_device'); end if;
  select min(ts) filter (where type='in'), max(ts) filter (where type='out') into li, lo
    from att_logs where staff_id = s.id and work_date = d and not void;
  return json_build_object('ok', true, 'name', s.name, 'emp_no', s.emp_no, 'in', li, 'out', lo);
end $$;

-- QR 찍기: 그날 첫 기록이면 출근, 그다음은 퇴근. 60초 안 중복은 무시. QR은 최근 3구간(약 60~90초)만 인정
create or replace function public.att_punch(p_code text, p_token text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare s att_staff; w bigint; sig text; cur bigint := att_window();
  d date := (now() at time zone 'Asia/Seoul')::date; last att_logs; t text; has_in boolean;
begin
  s := att_staff_by_token(p_token);
  if s.id is null then return json_build_object('ok', false, 'error', 'no_device'); end if;
  begin
    w := split_part(coalesce(p_code,''), '.', 1)::bigint; sig := split_part(p_code, '.', 2);
  exception when others then return json_build_object('ok', false, 'error', 'bad_code'); end;
  if w is null or w < cur - 2 or w > cur or sig <> att_sig(w) then
    return json_build_object('ok', false, 'error', 'bad_code'); end if;
  update att_devices set last_used = now() where staff_id = s.id;
  select * into last from att_logs where staff_id = s.id and work_date = d and not void order by ts desc limit 1;
  if last.id is not null and last.ts > now() - interval '60 seconds' then
    return json_build_object('ok', true, 'dup', true, 'name', s.name, 'type', last.type, 'ts', last.ts);
  end if;
  select exists(select 1 from att_logs where staff_id = s.id and work_date = d and type = 'in' and not void) into has_in;
  t := case when has_in then 'out' else 'in' end;
  insert into att_logs(staff_id, work_date, type) values (s.id, d, t) returning * into last;
  return json_build_object('ok', true, 'name', s.name, 'type', t, 'ts', last.ts);
end $$;

-- 관리자 전용 (보테가 관리자 계정)
create or replace function public.att_admin_set_pin(p_staff uuid, p_pin text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not is_admin() then raise exception 'not admin'; end if;
  if p_pin !~ '^[0-9]{4,6}$' then raise exception 'PIN은 숫자 4~6자리'; end if;
  update att_staff set pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf')), fail_count = 0, locked_until = null where id = p_staff;
end $$;

create or replace function public.att_admin_set_kiosk_pass(p_pass text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not is_admin() then raise exception 'not admin'; end if;
  if length(coalesce(p_pass,'')) < 6 then raise exception '6자 이상'; end if;
  update att_kiosk set pass_hash = extensions.crypt(p_pass, extensions.gen_salt('bf')) where id = 1;
end $$;

create or replace function public.att_admin_kiosk_state() returns json
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not admin'; end if;
  return json_build_object('has_pass', (select pass_hash is not null from att_kiosk where id = 1));
end $$;

revoke all on function public.att_kiosk_code(text), public.att_register(text,text), public.att_me(text), public.att_punch(text,text),
  public.att_admin_set_pin(uuid,text), public.att_admin_set_kiosk_pass(text), public.att_admin_kiosk_state() from public;
grant execute on function public.att_kiosk_code(text), public.att_register(text,text), public.att_me(text), public.att_punch(text,text) to anon, authenticated;
grant execute on function public.att_admin_set_pin(uuid,text), public.att_admin_set_kiosk_pass(text), public.att_admin_kiosk_state() to authenticated;
grant select, insert, update, delete on public.att_staff, public.att_logs to authenticated;
grant select, delete on public.att_devices to authenticated;
grant usage, select on sequence public.att_logs_id_seq to authenticated;

-- (추가) 떠 있는 QR 창용 키, PC 시계 오차 +30초 허용
create or replace function public.att_admin_kiosk_key() returns text
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not admin'; end if;
  return (select encode(secret, 'hex') from att_kiosk where id = 1);
end $$;
revoke all on function public.att_admin_kiosk_key() from public, anon;
grant execute on function public.att_admin_kiosk_key() to authenticated;
create or replace function public.att_admin_rotate_kiosk_key() returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not is_admin() then raise exception 'not admin'; end if;
  update att_kiosk set secret = extensions.gen_random_bytes(32) where id = 1;
end $$;
revoke all on function public.att_admin_rotate_kiosk_key() from public, anon;
grant execute on function public.att_admin_rotate_kiosk_key() to authenticated;
-- att_punch: 허용 구간 cur-2 ~ cur+1 (DB에 적용됨)
alter table public.att_staff add column if not exists base_hours text default '';
