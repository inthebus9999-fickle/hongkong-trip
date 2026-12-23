create function public.hk_feed_authors() returns table(uid uuid,name text,photo text)
language sql stable security definer set search_path='' as $$
select p.uid,p.name,p.photo from public.hk_profiles p join public.hk_members m on m.user_id=p.uid
where exists(select 1 from public.hk_members viewer where viewer.user_id=auth.uid()) order by p.name
$$;
revoke all on function public.hk_feed_authors() from public,anon;
grant execute on function public.hk_feed_authors() to authenticated;