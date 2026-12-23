alter table public.hk_members drop constraint hk_members_seat_check, alter column seat type bigint;
alter table public.hk_invites alter column seat type bigint, alter column seat add generated always as identity (start with 5);
grant insert on public.hk_invites to service_role;
create schema if not exists hk_private;
revoke all on schema hk_private from public,anon,authenticated;
create table hk_private.gate (secret text not null);
create table hk_private.attempts (source text primary key, started timestamptz not null, hits integer not null);
create function public.hk_gate(candidate text, origin_key text) returns integer language plpgsql security definer set search_path='' as $$
declare n integer; k text;
begin
foreach k in array array['all',md5(origin_key)] loop
insert into hk_private.attempts as t values(k,now(),1)
on conflict(source) do update set hits=case when t.started<now()-interval '10 minutes' then 1 else t.hits+1 end,started=case when t.started<now()-interval '10 minutes' then now() else t.started end returning hits into n;
if n>(case when k='all' then 80 else 8 end) then return 429; end if;
end loop;
if candidate ~ '^[0-9]{4}$' and exists(select from hk_private.gate where secret=extensions.crypt(candidate,secret)) then
update hk_private.attempts set hits=hits-1 where source in ('all',md5(origin_key));
return 200;end if;
return 403;
end $$;
revoke all on function public.hk_gate(text,text) from public,anon,authenticated;
grant execute on function public.hk_gate(text,text) to service_role;
alter table public.hk_invites drop constraint hk_invites_seat_check;
-- Provision hk_private.gate separately with a bcrypt hash. Never commit the PIN.