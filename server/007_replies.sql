alter table public.hk_comments add column if not exists parent_id uuid references public.hk_comments(id) on delete set null;
create index if not exists hk_comment_parent on public.hk_comments(parent_id);
grant insert(parent_id) on public.hk_comments to authenticated;
create or replace function hk_private.validate_reply() returns trigger language plpgsql set search_path='' as $$
begin
 if new.parent_id is not null and not exists(select 1 from public.hk_comments c where c.id=new.parent_id and c.post_id=new.post_id and c.parent_id is null) then
 raise exception 'Parent unavailable' using errcode='23503';
 end if;
 return new;
end $$;
create or replace trigger hk_check_reply before insert on public.hk_comments for each row execute function hk_private.validate_reply();
create or replace function public.hk_react(p uuid,mode text,val text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
 if mode is null or mode not in ('heart','mood') or val is null or (mode='heart' and val not in ('true','false')) or (mode='mood' and val not in ('','😍','😂','🥹','😮','👏','👍','✨','🌸','😋','🔥','🥰','🤣')) then raise exception 'Invalid reaction';end if;
 insert into public.hk_reactions as r (post_id,heart,mood) values(p,mode='heart' and val='true',case when mode='mood' then val else '' end)
 on conflict(post_id,actor) do update set heart=case when mode='heart' then excluded.heart else r.heart end,mood=case when mode='mood' then excluded.mood else r.mood end
 returning jsonb_build_object('heart',r.heart,'mood',r.mood) into result;
 return result;
end $$;
revoke all on function public.hk_react(uuid,text,text) from public,anon;
grant execute on function public.hk_react(uuid,text,text) to authenticated;
create or replace function hk_private.notify_album() returns trigger language plpgsql security definer set search_path='' as $$
declare a uuid; p uuid; target uuid; typ text; eid uuid;
begin
if tg_table_name='hk_posts' then a:=new.author_id;p:=new.id;typ:='post';
else
 a:=new.actor;p:=new.post_id;select author_id into target from public.hk_posts where id=p;
 if tg_table_name='hk_comments' then
 typ:='comment';
 if new.parent_id is not null then
 select actor into target from public.hk_comments where id=new.parent_id and post_id=p;
 typ:='reply';
 end if;
 else
 if not new.heart then return new;end if;
 if tg_op='UPDATE' then if old.heart then return new;end if;end if;
 typ:='heart';
 end if;
end if;
if typ<>'post' and (target is null or a=target) then return new;end if;
if not exists(select from public.hk_push_devices d where d.uid<>a and (target is null or d.uid=target)) then return new;end if;
delete from public.hk_push_events where created_at<now()-interval '1 day';
insert into public.hk_push_events(post_id,actor,kind,recipient) values(p,a,typ,target) returning id into eid;
perform net.http_post(url:='https://ntglwzvncpmsuwkrsbfk.supabase.co/functions/v1/album-push',body:=jsonb_build_object('event',eid),timeout_milliseconds:=30000);
return new;
exception when others then raise warning 'Album notification queue failed %',sqlstate;return new;
end $$;
