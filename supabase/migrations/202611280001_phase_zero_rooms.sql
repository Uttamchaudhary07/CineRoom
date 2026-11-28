create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  creator_id uuid not null references auth.users (id),
  owner_id uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.room_members (
  room_id uuid not null references public.rooms (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('admin', 'member')),
  status text not null default 'active' check (status in ('active', 'pending', 'removed', 'banned')),
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create table public.member_permissions (
  room_id uuid not null,
  user_id uuid not null,
  permissions jsonb not null default '{}' check (jsonb_typeof(permissions) = 'object'),
  primary key (room_id, user_id),
  foreign key (room_id, user_id) references public.room_members (room_id, user_id) on delete cascade
);

alter table public.rooms enable row level security;
alter table public.room_members enable row level security;
alter table public.member_permissions enable row level security;

revoke all on public.rooms, public.room_members, public.member_permissions from anon, authenticated;
grant select on public.rooms, public.room_members, public.member_permissions to authenticated;

create policy "Users may read their own memberships"
  on public.room_members for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Users may read their own permissions"
  on public.member_permissions for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Active members may read their rooms"
  on public.rooms for select to authenticated
  using (
    deleted_at is null and exists (
      select 1 from public.room_members
      where room_id = rooms.id and user_id = (select auth.uid()) and status = 'active'
    )
  );
