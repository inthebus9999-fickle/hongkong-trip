create extension if not exists pg_net with schema extensions;
create table public.hk_comments(
 id uuid primary key,post_id uuid not null references public.hk_posts on delete cascade,
 actor uuid not null default auth.uid() references public.hk_members(user_id) on delete cascade,
 body text not null check(length(btrim(body)) between 1 and 1000),created_at timestamptz not null default now());
create index hk_comments_post on public.hk_comments(post_id);
create table public.hk_reactions(
 post_id uuid references public.hk_posts on delete cascade,actor uuid default auth.uid() references public.hk_members(user_id) on delete cascade,
 heart boolean not null default false,mood text not null default '' check(length(mood)<=12),
 primary key(post_id,actor));
alter table public.hk_comments enable row level security;
alter table public.hk_reactions enable row level security;
revoke all on public.hk_comments,public.hk_reactions from public,anon,authenticated;
grant select,delete on public.hk_comments to authenticated;
grant insert(id,post_id,body) on public.hk_comments to authenticated;
grant select on public.hk_reactions to authenticated;
grant insert(post_id,heart,mood),update(post_id,heart,mood) on public.hk_reactions to authenticated;
create policy comments_read on public.hk_comments for select to authenticated using(exists(select from public.hk_members where user_id=(select auth.uid())));
create policy comments_write on public.hk_comments for insert to authenticated with check(actor=(select auth.uid()) and exists(select from public.hk_posts p where p.id=post_id));
create policy comments_remove on public.hk_comments for delete to authenticated using(actor=(select auth.uid()));
create policy reacts_read on public.hk_reactions for select to authenticated using(exists(select from public.hk_members where user_id=(select auth.uid())));
create policy reacts_add on public.hk_reactions for insert to authenticated with check(actor=(select auth.uid()) and exists(select from public.hk_posts p where p.id=post_id));
create policy reacts_change on public.hk_reactions for update to authenticated using(actor=(select auth.uid())) with check(actor=(select auth.uid()));
create table public.hk_push_config(id int primary key check(id=1),keys jsonb not null);
create table public.hk_push_devices(endpoint text primary key,uid uuid not null references public.hk_members(user_id) on delete cascade,subscription jsonb not null);
create index hk_push_uid on public.hk_push_devices(uid);
create table public.hk_push_events(id uuid primary key default gen_random_uuid(),post_id uuid not null references public.hk_posts on delete cascade,actor uuid not null,kind text not null,recipient uuid,created_at timestamptz not null default now());
alter table public.hk_push_config enable row level security;
alter table public.hk_push_devices enable row level security;
alter table public.hk_push_events enable row level security;
revoke all on public.hk_push_config,public.hk_push_devices,public.hk_push_events from public,anon,authenticated;
grant select,insert,delete,update on public.hk_push_config,public.hk_push_devices,public.hk_push_events to service_role;
create function hk_private.notify_album() returns trigger language plpgsql security definer set search_path='' as $$
declare a uuid; p uuid; target uuid; typ text; eid uuid;
begin
if tg_table_name='hk_posts' then a:=new.author_id;p:=new.id;typ:='post';
else
 a:=new.actor;p:=new.post_id;select author_id into target from public.hk_posts where id=p;
 if target is null or a=target then return new;end if;
 if tg_table_name='hk_comments' then typ:='comment';
 else
 if not new.heart then return new;end if;
 if tg_op='UPDATE' then if old.heart then return new;end if;end if;
 typ:='heart';
 end if;
end if;
if not exists(select from public.hk_push_devices d where d.uid<>a and (target is null or d.uid=target)) then return new;end if;
delete from public.hk_push_events where created_at<now()-interval '1 day';
insert into public.hk_push_events(post_id,actor,kind,recipient) values(p,a,typ,target) returning id into eid;
perform net.http_post(url:='https://ntglwzvncpmsuwkrsbfk.supabase.co/functions/v1/album-push',body:=jsonb_build_object('event',eid),timeout_milliseconds:=30000);
return new;
exception when others then raise warning 'Album notification queue failed %',sqlstate;return new;
end $$;
revoke all on function hk_private.notify_album() from public,anon,authenticated;
create trigger hk_new_post after insert on public.hk_posts for each row execute function hk_private.notify_album();
create trigger hk_new_comment after insert on public.hk_comments for each row execute function hk_private.notify_album();
create trigger hk_new_heart after insert or update on public.hk_reactions for each row execute function hk_private.notify_album();