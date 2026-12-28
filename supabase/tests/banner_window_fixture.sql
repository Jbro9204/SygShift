create table public.announcement_banners (
 id uuid primary key default gen_random_uuid(), title text, message text, tone text,
 cta_href text, cta_label text, audience text, audience_roles public.app_role[],
 active boolean, starts_at timestamptz, expires_at timestamptz, created_by uuid, updated_by uuid,
 created_at timestamptz default now(), updated_at timestamptz default now(),
 canceled_at timestamptz, canceled_by uuid, deleted_at timestamptz, deleted_by uuid
);
insert into public.announcement_banners(title, active, starts_at, audience)
values ('Historical only', false, now() - interval '1 day', 'all');
create or replace function public.has_effective_permission(text) returns boolean language sql as $$
 select $1 = 'announcements.banner.manage' and current_setting('fixture.banner', true) is not distinct from 'on'
$$;
