-- AMERICANO LOUNGE(카페)를 룸서비스에 '가게'로 추가합니다.
-- 원칙: 기존 PASTA HOUSE 데이터·동작은 그대로 (새 칸은 기본값 'pasta').
-- 카페 계정(staff_roles.role = 'cafe')은 카페 데이터만 보고 바꿀 수 있습니다.
-- ※ 운영 안정 후 적용 예정. 적용 전 백업 권장.

begin;

-- 1) 가게 구분 칸 ------------------------------------------------------------
alter table public.menus         add column if not exists store text not null default 'pasta';
alter table public.set_menus     add column if not exists store text not null default 'pasta';
alter table public.option_groups add column if not exists store text not null default 'pasta';
alter table public.orders        add column if not exists store text not null default 'pasta';

alter table public.menus         add constraint menus_store_chk         check (store in ('pasta','cafe'));
alter table public.set_menus     add constraint set_menus_store_chk     check (store in ('pasta','cafe'));
alter table public.option_groups add constraint option_groups_store_chk check (store in ('pasta','cafe'));
alter table public.orders        add constraint orders_store_chk        check (store in ('pasta','cafe'));

create index if not exists orders_store_created_idx on public.orders (store, created_at);
create index if not exists menus_store_idx on public.menus (store);

-- 2) 카페 영업 상태 (id 2). 처음에는 '닫힘' — 카페가 영업 시작을 눌러야 주문 가능
insert into public.service_status (id, status) values (2, 'closed') on conflict (id) do nothing;

-- 3) 카페 계정 -----------------------------------------------------------------
create or replace function public.is_cafe_only() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff_roles where email = lower(coalesce(auth.jwt() ->> 'email', '')) and role = 'cafe');
$$;

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or public.is_front_only() or public.is_cafe_only();
$$;

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then 'anon'
              when public.is_admin() then 'admin'
              when public.is_front_only() then 'front'
              when public.is_cafe_only() then 'cafe'
              else 'none' end;
$$;

/** 카페 계정이면 카페 것만 true. 다른 계정은 항상 true */
create or replace function public.store_ok(p_store text) returns boolean
language sql stable security definer set search_path = public as $$
  select not public.is_cafe_only() or p_store = 'cafe';
$$;

create or replace function public.group_store_ok(p_group_id bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select not public.is_cafe_only() or exists (select 1 from public.option_groups g where g.id = p_group_id and g.store = 'cafe');
$$;

-- 4) 카페 계정 제한 (RESTRICTIVE: 기존 허용 정책과 AND로 묶임) -------------------
create policy cafe_store_only on public.menus         as restrictive for all to authenticated using (public.store_ok(store)) with check (public.store_ok(store));
create policy cafe_store_only on public.set_menus     as restrictive for all to authenticated using (public.store_ok(store)) with check (public.store_ok(store));
create policy cafe_store_only on public.option_groups as restrictive for all to authenticated using (public.store_ok(store)) with check (public.store_ok(store));
create policy cafe_store_only on public.orders        as restrictive for all to authenticated using (public.store_ok(store)) with check (public.store_ok(store));
create policy cafe_store_only on public.option_items       as restrictive for all to authenticated using (public.group_store_ok(group_id)) with check (public.group_store_ok(group_id));
create policy cafe_store_only on public.menu_option_groups as restrictive for all to authenticated using (public.group_store_ok(group_id)) with check (public.group_store_ok(group_id));
create policy cafe_store_only on public.set_option_groups  as restrictive for all to authenticated using (public.group_store_ok(group_id)) with check (public.group_store_ok(group_id));
create policy cafe_status_only on public.service_status as restrictive for all to authenticated using (not public.is_cafe_only() or id = 2) with check (not public.is_cafe_only() or id = 2);
create policy cafe_team_only on public.front_staff as restrictive for all to authenticated using (not public.is_cafe_only() or team = 'cafe') with check (not public.is_cafe_only() or team = 'cafe');
-- 설정은 읽기는 모두, 쓰기는 카페 전용 키(…_cafe)만
create policy cafe_settings_insert on public.site_settings as restrictive for insert to authenticated with check (not public.is_cafe_only() or key like '%\_cafe');
create policy cafe_settings_update on public.site_settings as restrictive for update to authenticated using (not public.is_cafe_only() or key like '%\_cafe') with check (not public.is_cafe_only() or key like '%\_cafe');
create policy cafe_settings_delete on public.site_settings as restrictive for delete to authenticated using (not public.is_cafe_only());

-- 5) 카페 관리자 설정 비밀번호 (id 3, 처음 비밀번호 0000 — 바로 바꾸세요) ----------------
insert into public.front_admin_pin (id, pin_hash) values (3, extensions.crypt('0000', extensions.gen_salt('bf'))) on conflict (id) do nothing;

create or replace function public.check_staff_pin(team text, p text) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select public.is_staff()
     and (not public.is_cafe_only() or team = 'cafe')
     and exists (select 1 from public.front_admin_pin
                  where id = case team when 'front' then 1 when 'bottega' then 2 when 'cafe' then 3 end
                    and pin_hash = extensions.crypt(coalesce(p, ''), pin_hash));
$$;

create or replace function public.change_staff_pin(team text, old_pin text, new_pin text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.check_staff_pin(team, old_pin) then return false; end if;
  if new_pin !~ '^[0-9]{4,8}$' then raise exception 'PIN_FORMAT'; end if;
  update public.front_admin_pin set pin_hash = extensions.crypt(new_pin, extensions.gen_salt('bf')), updated_at = now()
   where id = case team when 'front' then 1 when 'bottega' then 2 when 'cafe' then 3 end;
  return true;
end $$;

-- 6) 가게별 영업시간 · 마감 -------------------------------------------------------
--    PASTA HOUSE: service_status 1 + site_settings 'business_hours'
--    카페:        service_status 2 + site_settings 'business_hours_cafe'
drop function if exists public.is_order_time_open(timestamptz);
create function public.is_order_time_open(p_at timestamptz, p_store text default 'pasta') returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb; s jsonb; v_local time; v_status text; v_start time; v_end time; v_grace time;
begin
  select status into v_status from service_status where id = case p_store when 'cafe' then 2 else 1 end;
  if v_status is null and p_store = 'cafe' then return false; end if;
  if v_status in ('closed', 'preparing', 'soldout') then return false; end if;

  select settings into v from site_settings where key = case p_store when 'cafe' then 'business_hours_cafe' else 'business_hours' end;
  if v is null or jsonb_array_length(coalesce(v->'slots','[]'::jsonb)) = 0 then return true; end if;
  v_local := (p_at at time zone coalesce(v->>'tz','Asia/Seoul'))::time;
  for s in select * from jsonb_array_elements(v->'slots') loop
    v_start := (s->>0)::time;
    v_end := (s->>1)::time;
    v_grace := v_end + interval '2 minutes';
    if v_local >= v_start and (v_local < v_grace or v_grace < v_end) then
      return true;
    end if;
  end loop;
  return false;
end $$;
grant execute on function public.is_order_time_open(timestamptz, text) to anon, authenticated;

create or replace function public.is_menu_cut_off(p_menu_id bigint, p_at timestamptz default now()) returns boolean
language plpgsql stable set search_path = public as $$
declare v jsonb; v_cat text; v_store text; v_cut text;
begin
  select category, store into v_cat, v_store from menus where id = p_menu_id;
  select settings into v from site_settings where key = case v_store when 'cafe' then 'business_hours_cafe' else 'business_hours' end;
  if v is null or v->'categoryCutoffs' is null then return false; end if;
  v_cut := v->'categoryCutoffs'->>v_cat;
  if v_cut is null then return false; end if;
  return (p_at at time zone coalesce(v->>'tz','Asia/Seoul'))::time >= v_cut::time;
end $$;

create or replace function public.check_order_time() returns trigger
language plpgsql set search_path = public as $$
declare e jsonb; c jsonb; ch jsonb;
begin
  if current_user <> 'anon' then return new; end if;
  if not public.is_order_time_open(now(), new.store) then
    raise exception 'ORDER_CLOSED';
  end if;
  if jsonb_typeof(new.order_items) = 'array' then
    for e in select * from jsonb_array_elements(new.order_items) loop
      if coalesce((e->>'is_set')::boolean, false) then
        for c in select * from jsonb_array_elements(coalesce(e->'set_components','[]'::jsonb)) loop
          for ch in select * from jsonb_array_elements(coalesce(c->'items','[]'::jsonb)) loop
            if public.is_menu_cut_off((ch->>'id')::bigint) then raise exception 'ITEM_CUT_OFF'; end if;
          end loop;
        end loop;
      elsif public.is_menu_cut_off(coalesce(e->>'menu_id', e->>'id')::bigint) then
        raise exception 'ITEM_CUT_OFF';
      end if;
    end loop;
  end if;
  return new;
end $$;

-- 7) 손님 주문 검증: 기존 검증 + "주문한 가게의 메뉴·옵션인지" ------------------------
create or replace function public.validate_guest_order() returns trigger
language plpgsql set search_path = public as $$
declare
  e jsonb; c jsonb; ch jsonb; opt jsonb;
  v_qty numeric; v_unit numeric; v_sum numeric := 0;
  v_set record; v_comp jsonb; v_idx int; v_need int; v_ids jsonb;
  v_opt record; v_counts jsonb; g record; v_has_opts boolean;
begin
  if current_user <> 'anon' then
    return new;
  end if;

  if new.order_items is null or jsonb_typeof(new.order_items) <> 'array'
     or jsonb_array_length(new.order_items) = 0 or jsonb_array_length(new.order_items) > 50 then
    raise exception 'INVALID_ORDER_ITEMS';
  end if;

  for e in select * from jsonb_array_elements(new.order_items) loop
    v_qty := (e->>'quantity')::numeric;
    if v_qty is null or v_qty < 1 or v_qty > 99 or v_qty <> trunc(v_qty) then
      raise exception 'INVALID_QUANTITY';
    end if;

    v_unit := null;
    if coalesce((e->>'is_set')::boolean, false) then
      select * into v_set from set_menus
       where id = (e->>'set_menu_id')::bigint and is_active = true and coalesce(is_hidden,false) = false
         and store = new.store;
      if not found then raise exception 'MENU_NOT_AVAILABLE'; end if;
      v_unit := v_set.price;

      v_idx := 0;
      for v_comp in select * from jsonb_array_elements(coalesce(v_set.config->'components','[]'::jsonb)) loop
        c := coalesce(e->'set_components'->v_idx, '{}'::jsonb);
        v_need := coalesce((v_comp->>'count')::int, (v_comp->>'quantity')::int, 1);
        v_ids := coalesce(c->'items', '[]'::jsonb);
        if jsonb_array_length(v_ids) <> v_need then raise exception 'SET_INCOMPLETE'; end if;
        for ch in select * from jsonb_array_elements(v_ids) loop
          if not ((v_comp->'menu_ids') @> to_jsonb((ch->>'id')::int)) then raise exception 'SET_INVALID_CHOICE'; end if;
          if not exists (select 1 from menus m where m.id = (ch->>'id')::bigint and coalesce(m.is_hidden,false) = false and m.store = new.store) then
            raise exception 'MENU_NOT_AVAILABLE';
          end if;
          v_unit := v_unit + coalesce((v_comp->'extras'->>(ch->>'id'))::numeric, 0);
        end loop;
        v_idx := v_idx + 1;
      end loop;
    else
      select price into v_unit from menus
       where id = coalesce(e->>'menu_id', e->>'id')::bigint and coalesce(is_hidden,false) = false
         and store = new.store;
      if v_unit is null then raise exception 'MENU_NOT_AVAILABLE'; end if;
    end if;

    v_has_opts := e ? 'options';
    v_counts := '{}'::jsonb;
    if v_has_opts then
      if jsonb_typeof(e->'options') <> 'array' or jsonb_array_length(e->'options') > 30 then
        raise exception 'INVALID_OPTIONS';
      end if;
      for opt in select * from jsonb_array_elements(e->'options') loop
        select oi.id, oi.price, oi.group_id into v_opt
          from option_items oi join option_groups og on og.id = oi.group_id
         where oi.id = (opt->>'item_id')::bigint and oi.is_available and og.is_active and og.store = new.store
           and (
             (coalesce((e->>'is_set')::boolean,false) and exists (select 1 from set_option_groups s where s.set_menu_id = (e->>'set_menu_id')::bigint and s.group_id = oi.group_id))
             or (not coalesce((e->>'is_set')::boolean,false) and exists (select 1 from menu_option_groups mg where mg.menu_id = coalesce(e->>'menu_id', e->>'id')::bigint and mg.group_id = oi.group_id))
           );
        if not found then raise exception 'INVALID_OPTIONS'; end if;
        if v_counts ? ('i' || v_opt.id) then raise exception 'INVALID_OPTIONS'; end if;
        v_counts := v_counts || jsonb_build_object('i' || v_opt.id, 1,
          'g' || v_opt.group_id, coalesce((v_counts->>('g' || v_opt.group_id))::int, 0) + 1);
        v_unit := v_unit + v_opt.price;
      end loop;

      for g in
        select og.id, og.min_select, og.max_select from option_groups og
         where og.is_active and (
           (coalesce((e->>'is_set')::boolean,false) and og.id in (select group_id from set_option_groups where set_menu_id = (e->>'set_menu_id')::bigint))
           or (not coalesce((e->>'is_set')::boolean,false) and og.id in (select group_id from menu_option_groups where menu_id = coalesce(e->>'menu_id', e->>'id')::bigint))
         )
      loop
        if coalesce((v_counts->>('g' || g.id))::int, 0) < g.min_select
           or coalesce((v_counts->>('g' || g.id))::int, 0) > g.max_select then
          raise exception 'INVALID_OPTIONS';
        end if;
      end loop;
    end if;

    if (e->>'price')::numeric <> v_unit then
      raise exception 'PRICE_CHANGED';
    end if;
    v_sum := v_sum + v_unit * v_qty;
  end loop;

  if new.total_amount is distinct from v_sum then
    raise exception 'TOTAL_MISMATCH';
  end if;

  new.status := 'pending';
  new.accepted_at := null; new.completed_at := null;
  new.rejected_at := null; new.rejection_reason := null;
  new.estimated_minutes := null;
  new.created_at := now();
  return new;
end $$;

commit;

-- 카페 계정 등록 (이메일 받은 뒤 실행):
-- insert into public.staff_roles (email, role) values ('카페계정@이메일', 'cafe');
