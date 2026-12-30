-- 배포한 달 잠금: 팀장(owner)이 비밀번호를 다시 넣어야 30분 동안 수정 가능
create table if not exists public.sch_unlocks (
  ym text primary key check (ym ~ '^\d{4}-\d{2}$'),
  email text not null,
  until timestamptz not null
);
alter table public.sch_unlocks enable row level security;
revoke all on public.sch_unlocks from anon, authenticated;

create or replace function public.sch_unlock_month(p_ym text) returns json
language plpgsql security definer set search_path = public as $$
declare em text := lower(coalesce(auth.jwt() ->> 'email', '')); ts bigint; u timestamptz;
begin
  if p_ym !~ '^\d{4}-\d{2}$' then raise exception 'bad ym'; end if;
  if not exists (select 1 from sch_admins where email = em and owner) then
    return json_build_object('ok', false, 'error', 'owner');
  end if;
  select max((a ->> 'timestamp')::bigint) into ts
    from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) a
    where a ->> 'method' = 'password';
  if ts is null or ts < extract(epoch from now())::bigint - 300 then
    return json_build_object('ok', false, 'error', 'reauth');
  end if;
  u := now() + interval '30 minutes';
  insert into sch_unlocks(ym, email, until) values (p_ym, em, u)
    on conflict (ym) do update set email = excluded.email, until = excluded.until;
  return json_build_object('ok', true, 'until', (extract(epoch from u) * 1000)::bigint);
end $$;

create or replace function public.sch_lock_month(p_ym text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not sch_is_admin() then raise exception 'not admin'; end if;
  delete from sch_unlocks where ym = p_ym;
end $$;

create or replace function public.sch_unlock_state() returns json
language sql security definer set search_path = public stable as $$
  select coalesce(json_object_agg(ym, (extract(epoch from until) * 1000)::bigint), '{}'::json)
  from sch_unlocks where until > now() and email = lower(coalesce(auth.jwt() ->> 'email', '')) and sch_is_admin()
$$;

-- 배포된 달(months/* 에 pub 있음)은 잠금이 풀린 팀장만 바꿀 수 있다 (DB에서 직접 하는 작업은 제외)
create or replace function public.sch_month_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_ym text := substr(old.path, 8);
begin
  if old.path not like 'months/%' or not (old.data ? 'pub') or auth.jwt() is null then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'UPDATE' and (new.data - 'updated') is not distinct from (old.data - 'updated') then return new; end if;
  if exists (select 1 from sch_unlocks u where u.ym = v_ym and u.until > now()
             and u.email = lower(coalesce(auth.jwt() ->> 'email', ''))
             and exists (select 1 from sch_admins a where a.email = u.email and a.owner)) then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  raise exception 'locked: % 근무표는 배포 후 잠겨 있어요', v_ym using errcode = 'P0001';
end $$;

drop trigger if exists sch_month_guard on public.sch_docs;
create trigger sch_month_guard before update or delete on public.sch_docs
  for each row execute function public.sch_month_guard();

revoke all on function public.sch_unlock_month(text), public.sch_lock_month(text), public.sch_unlock_state(), public.sch_month_guard() from public, anon;
grant execute on function public.sch_unlock_month(text), public.sch_lock_month(text), public.sch_unlock_state() to authenticated;
