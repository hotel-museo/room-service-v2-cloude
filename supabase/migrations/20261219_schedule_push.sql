-- 근무 스케줄 관리자 알림 (웹 푸시)
-- 비밀값(sch_push_secret, sch_vapid_private, sch_vapid_public)은 vault에 따로 넣었고 이 파일에는 없음
create extension if not exists pg_net with schema extensions;
create table public.sch_push_subs (
  endpoint text primary key, p256dh text not null, auth text not null, email text not null, ua text,
  created_at timestamptz not null default now()
);
alter table public.sch_push_subs enable row level security;
revoke all on public.sch_push_subs from anon;
create policy sch_push_own on public.sch_push_subs for all to authenticated
  using (public.sch_is_admin() and email = lower(coalesce(auth.jwt() ->> 'email', '')))
  with check (public.sch_is_admin() and email = lower(coalesce(auth.jwt() ->> 'email', '')));
grant select, insert, update, delete on public.sch_push_subs to authenticated;
CREATE OR REPLACE FUNCTION public.sch_notify(p_title text, p_body text, p_url text, p_tag text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare s text;
begin
  select decrypted_secret into s from vault.decrypted_secrets where name = 'sch_push_secret';
  if s is null then return; end if;
  perform net.http_post(
    url := 'https://yookspgooyewhnkobckw.supabase.co/functions/v1/sch-push',
    body := jsonb_build_object('title', left(p_title, 80), 'body', left(p_body, 220), 'url', p_url, 'tag', p_tag),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sch-secret', s));
exception when others then null;
end $function$
;

CREATE OR REPLACE FUNCTION public.sch_push_config()
 RETURNS json
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select json_build_object(
    'secret', (select decrypted_secret from vault.decrypted_secrets where name = 'sch_push_secret'),
    'vapid_public', (select decrypted_secret from vault.decrypted_secrets where name = 'sch_vapid_public'),
    'vapid_private', (select decrypted_secret from vault.decrypted_secrets where name = 'sch_vapid_private'))
$function$
;

CREATE OR REPLACE FUNCTION public.sch_push_test()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not sch_is_admin() then raise exception 'not admin'; end if;
  perform sch_notify('보테가 근무 · 알림 테스트', '알림이 잘 와요. 승인할 일이 생기면 이렇게 알려드려요.', 'admin.html', 'test');
end $function$
;

CREATE OR REPLACE FUNCTION public.sch_reqs_notify()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  sid text; nm text; o jsonb; n jsonb := new.data; ap jsonb; cnt int; pend text; e jsonb; oe jsonb;
  kn jsonb := '{"O":"휴무","Y":"연차","M":"월차","V":"휴가","K":"병가","P":"특별휴가","X":"연장소진(휴무)","H":"연장소진(반차)"}';
begin
  if new.path not like 'reqs/%' then return new; end if;
  if public.sch_is_admin() then return new; end if;
  o := case when tg_op = 'UPDATE' then coalesce(old.data, '{}') else '{}' end;
  sid := substr(new.path, 6);
  select s->>'name' into nm from sch_docs d, jsonb_array_elements(d.data->'staff') s where d.path = 'config/main' and s->>'id' = sid;
  nm := coalesce(nm, sid);
  select data->'st' into ap from sch_docs where path = 'appr/' || sid; ap := coalesce(ap, '{}');

  select count(*) into cnt from jsonb_array_elements(coalesce(n->'items', '[]')) x
    where not exists (select 1 from jsonb_array_elements(coalesce(o->'items', '[]')) y
                      where y->>'ym' = x->>'ym' and y->>'day' = x->>'day' and y->>'k' = x->>'k');
  if cnt > 0 then
    select string_agg(ltrim(split_part(x->>'ym', '-', 2), '0') || '/' || (x->>'day') || ' ' || coalesce(kn->>(x->>'k'), x->>'k'), ', '
                      order by x->>'ym', (x->>'day')::int), count(*)
      into pend, cnt
      from jsonb_array_elements(coalesce(n->'items', '[]')) x
      where coalesce(ap->((x->>'ym') || '_' || (x->>'day'))->>'s', 'wait') not in ('ok', 'no');
    if cnt > 0 then
      perform sch_notify('휴무 신청 · ' || nm, nm || ' 승인 대기 ' || cnt || '건: ' || pend, 'admin.html#grid', 'req-' || sid);
    end if;
  end if;

  for e in select * from jsonb_array_elements(coalesce(n->'ot', '[]')) loop
    if jsonb_typeof(e->'chg') = 'object' then
      oe := null;
      select y into oe from jsonb_array_elements(coalesce(o->'ot', '[]')) y where y->>'id' = e->>'id' limit 1;
      if oe is null or oe->'chg' is null or (oe->'chg'->>'h') is distinct from (e->'chg'->>'h')
         or (oe->'chg'->>'why') is distinct from (e->'chg'->>'why') then
        perform sch_notify('연장 수정 요청 · ' || nm,
          nm || ' · ' || ltrim(split_part(e->>'date', '-', 2), '0') || '/' || ltrim(split_part(e->>'date', '-', 3), '0') || ' '
            || case when e->>'k' = 'add' then '연장' else '소진' end || ' ' || (e->>'h') || '시간 → '
            || case when (e->'chg'->>'h')::numeric = 0 then '삭제' else (e->'chg'->>'h') || '시간' end
            || coalesce(' (' || nullif(e->'chg'->>'why', '') || ')', ''),
          'admin.html#ot', 'chg-' || sid || '-' || (e->>'id'));
      end if;
    end if;
  end loop;
  return new;
exception when others then return new;
end $function$
;

revoke all on function public.sch_notify(text, text, text, text) from public, anon, authenticated;
revoke all on function public.sch_push_test() from public, anon;
grant execute on function public.sch_push_test() to authenticated;
revoke all on function public.sch_reqs_notify() from public, anon, authenticated;
revoke all on function public.sch_push_config() from public, anon, authenticated;
grant execute on function public.sch_push_config() to service_role;
create trigger sch_reqs_notify after insert or update on public.sch_docs for each row execute function public.sch_reqs_notify();
