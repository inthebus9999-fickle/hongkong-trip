create table public.hk_profiles(
 uid uuid primary key references auth.users(id) on delete cascade,
 name text not null unique check(length(trim(name)) between 1 and 24),
 photo text not null check(length(photo)<100000 and (photo='' or photo ~ '^data:image/jpeg;base64,[a-zA-Z0-9+/]+=*$')),
 digest text not null
);
alter table public.hk_profiles enable row level security;
revoke all on public.hk_profiles from public,anon,authenticated;
grant select,update on public.hk_profiles to service_role;
create function public.hk_register(u uuid,n text,p text,secret text) returns void language plpgsql security definer set search_path='' as $$
declare s bigint;
begin
if secret is null or secret !~ '^[0-9]{6}$' then raise exception 'invalid';end if;
insert into public.hk_profiles values(u,n,p,extensions.crypt(secret,extensions.gen_salt('bf',10)));
insert into public.hk_invites(account) values(u) returning seat into s;
insert into public.hk_members(user_id,seat) values(u,s);
end $$;
create function public.hk_verify(u uuid,secret text) returns int language plpgsql security definer set search_path='' as $$
declare k text:='personal-'||u; n int;
begin
if not exists(select from public.hk_profiles where uid=u) then return 403;end if;
insert into hk_private.attempts as t values(k,now(),1)
on conflict(source) do update set hits=case when t.started<now()-interval '10 minutes' then 1 else t.hits+1 end,started=case when t.started<now()-interval '10 minutes' then now() else t.started end returning hits into n;
if n>6 then return 429;end if;
if secret ~ '^[0-9]{6}$' and exists(select from public.hk_profiles where uid=u and digest=extensions.crypt(secret,digest)) then delete from hk_private.attempts where source=k;return 200;end if;
return 403;
end $$;
revoke all on function public.hk_register(uuid,text,text,text),public.hk_verify(uuid,text) from public,anon,authenticated;
grant execute on function public.hk_register(uuid,text,text,text),public.hk_verify(uuid,text) to service_role;
create function public.hk_self() returns jsonb language sql security definer set search_path='' as $$select jsonb_build_object('uid',uid,'name',name,'photo',photo) from public.hk_profiles where uid=auth.uid()$$;
revoke all on function public.hk_self() from public,anon;
grant execute on function public.hk_self() to authenticated;