-- Apply once to a dedicated Supabase project. Enroll the four auth users
-- from an admin session only. No client-side service key is required.
begin;
create table public.hk_members (
 user_id uuid primary key references auth.users(id) on delete cascade,
 seat smallint not null unique check(seat between 1 and 4)
);
alter table public.hk_members enable row level security;
revoke all on public.hk_members from public, anon, authenticated;
grant select on public.hk_members to authenticated;
create policy hk_my_membership on public.hk_members for select to authenticated
 using(user_id=(select auth.uid()));

insert into storage.buckets(id,name,public,allowed_mime_types)
 values ('hk-trip-private','hk-trip-private',false,
 array['image/jpeg','image/png','image/webp','image/avif','image/heic','image/heif','image/gif','image/bmp']);

create table public.hk_posts (
 id uuid primary key,
 author_id uuid not null default auth.uid() references public.hk_members(user_id) on delete cascade,
 display_name text not null check(length(trim(display_name)) between 1 and 24),
 place text not null check(length(trim(place)) between 1 and 80),
 category text not null,
 taken_at timestamptz not null,
 title text not null check(length(trim(title)) between 1 and 100),
 note text not null check(length(trim(note)) between 1 and 6000),
 photo_keys text[] not null check(cardinality(photo_keys)>0 and array_ndims(photo_keys)=1 and array_position(photo_keys,null) is null),
 check(array_to_string(photo_keys,',') ~ ('^' || author_id::text || '/' || id::text || '/[0-9a-f-]{36}(,' || author_id::text || '/' || id::text || '/[0-9a-f-]{36})*$')),
 created_at timestamptz not null default now()
);
create index hk_post_time on public.hk_posts (taken_at desc);
alter table public.hk_posts enable row level security;
revoke all on public.hk_posts from public,anon,authenticated;
grant select, insert, delete on public.hk_posts to authenticated;
grant update (display_name,place,category,taken_at,title,note,photo_keys) on public.hk_posts to authenticated;
create policy hk_group_read on public.hk_posts for select to authenticated
 using(exists(select from public.hk_members where user_id=(select auth.uid())));
create policy hk_author_write on public.hk_posts for all to authenticated
 using(author_id=(select auth.uid()) and exists(select from public.hk_members where user_id=(select auth.uid())))
 with check(author_id=(select auth.uid()) and exists(select from public.hk_members where user_id=(select auth.uid())));

create policy hk_published_images on storage.objects for select to authenticated using (
 bucket_id='hk-trip-private' and exists(select from public.hk_posts p where storage.objects.name=any(p.photo_keys))
);
create policy hk_own_images on storage.objects for select to authenticated using (
 bucket_id='hk-trip-private' and split_part(name,'/',1)=(select auth.uid())::text
 and exists(select from public.hk_members where user_id=(select auth.uid()))
);
create policy hk_image_upload on storage.objects for insert to authenticated with check (
 bucket_id='hk-trip-private' and split_part(name,'/',1)=(select auth.uid())::text
 and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}$'
 and exists(select from public.hk_members where user_id=(select auth.uid()))
);
create policy hk_remove_unused on storage.objects for delete to authenticated using (
 bucket_id='hk-trip-private' and split_part(name,'/',1)=(select auth.uid())::text
 and exists(select from public.hk_members where user_id=(select auth.uid()))
 and not exists(select from public.hk_posts p where storage.objects.name=any(p.photo_keys))
);
commit;