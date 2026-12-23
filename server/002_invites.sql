create table public.hk_invites (
  seat smallint primary key check (seat between 1 and 4),
  code text not null unique default replace(gen_random_uuid()::text,'-',''),
  account uuid unique references auth.users(id) on delete set null
);
alter table public.hk_invites enable row level security;
revoke all on public.hk_invites from public,anon,authenticated;
grant select, update on public.hk_invites to service_role;
create policy hk_invites_admin on public.hk_invites for all to service_role using (true) with check (true);
insert into public.hk_invites(seat) values (1),(2),(3),(4);
grant select,insert on public.hk_members to service_role;
alter table public.hk_posts add column revision uuid not null default gen_random_uuid();
grant update(revision) on public.hk_posts to authenticated;
create index hk_posts_author on public.hk_posts(author_id);