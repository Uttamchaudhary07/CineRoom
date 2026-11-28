create table public.room_invitations (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  token_hash bytea not null unique,
  created_by uuid not null references auth.users (id),
  max_uses integer not null check (max_uses between 1 and 10),
  uses integer not null default 0 check (uses >= 0 and uses <= max_uses),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.room_invitations enable row level security;
revoke all on public.room_invitations from anon, authenticated;
grant select (id, room_id, created_by, max_uses, uses, expires_at, revoked_at, created_at)
  on public.room_invitations to authenticated;

create policy "Admins may read their own room invitations"
  on public.room_invitations for select to authenticated
  using (exists (
    select 1 from public.room_members
    where room_id = room_invitations.room_id and user_id = (select auth.uid())
      and status = 'active' and role = 'admin'
  ));

create function public.create_cineroom(room_name text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  room_uuid uuid;
begin
  if caller is null or auth.jwt()->'app_metadata'->>'provider' is distinct from 'google' then
    raise exception 'Google sign-in required' using errcode = '42501';
  end if;
  if room_name is null or char_length(btrim(room_name)) not between 1 and 80 then
    raise exception 'Enter a room name between 1 and 80 characters' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(caller::text, 21419));
  if (select count(*) from public.rooms where creator_id = caller and deleted_at is null) >= 10 then
    raise exception 'This account has reached the room limit';
  end if;

  insert into public.rooms (name, creator_id, owner_id)
    values (btrim(room_name), caller, caller) returning id into room_uuid;
  insert into public.room_members (room_id, user_id, role)
    values (room_uuid, caller, 'admin');
  return room_uuid;
end;
$$;

create function public.create_cineroom_invitation(target_room uuid, expires_in_hours integer, usage_limit integer)
returns table (invitation_id uuid, token text)
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  raw_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if caller is null or auth.jwt()->'app_metadata'->>'provider' is distinct from 'google' or not exists (
    select 1 from public.room_members m join public.rooms r on r.id = m.room_id
    where m.room_id = target_room and m.user_id = caller and m.role = 'admin'
      and m.status = 'active' and r.deleted_at is null
  ) then
    raise exception 'Room admin required' using errcode = '42501';
  end if;
  if expires_in_hours is null or expires_in_hours not between 1 and 168 or
    usage_limit is null or usage_limit not between 1 and 10 then
    raise exception 'Choose an expiration from 1 to 168 hours and a usage limit from 1 to 10' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(target_room::text, 21420));
  if (select count(*) from public.room_invitations
      where room_id = target_room and revoked_at is null and expires_at > now() and uses < max_uses) >= 20 then
    raise exception 'This room has reached the active invitation limit';
  end if;
  return query insert into public.room_invitations (room_id, token_hash, created_by, max_uses, expires_at)
    values (target_room, sha256(convert_to(raw_token, 'UTF8')), caller, usage_limit,
      now() + make_interval(hours => expires_in_hours))
    returning id, raw_token;
end;
$$;

create function public.redeem_cineroom_invitation(invitation_token text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  invitation public.room_invitations%rowtype;
  member_status text;
begin
  if caller is null or auth.jwt()->'app_metadata'->>'provider' is distinct from 'google' then
    raise exception 'Google sign-in required' using errcode = '42501';
  end if;
  if invitation_token is null or invitation_token !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid or expired invitation' using errcode = '22023';
  end if;

  select i.* into invitation from public.room_invitations i join public.rooms r on r.id = i.room_id
    where i.token_hash = sha256(convert_to(invitation_token, 'UTF8')) and r.deleted_at is null
    for update of i;
  if not found or invitation.revoked_at is not null or invitation.expires_at <= clock_timestamp() then
    raise exception 'Invalid or expired invitation' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(invitation.room_id::text, 21421));
  select status into member_status from public.room_members
    where room_id = invitation.room_id and user_id = caller;
  if member_status = 'active' then return invitation.room_id; end if;
  if member_status = 'banned' then raise exception 'Room access denied' using errcode = '42501'; end if;
  if invitation.uses >= invitation.max_uses then
    raise exception 'Invitation has no remaining uses' using errcode = '22023';
  end if;

  insert into public.room_members (room_id, user_id, role, status)
    values (invitation.room_id, caller, 'member', 'active')
    on conflict (room_id, user_id) do update set status = 'active', role = 'member', joined_at = now()
    where room_members.status <> 'banned';
  if not found then raise exception 'Room access denied' using errcode = '42501'; end if;
  update public.room_invitations set uses = uses + 1 where id = invitation.id;
  return invitation.room_id;
end;
$$;

create function public.revoke_cineroom_invitation(target_invitation uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or auth.jwt()->'app_metadata'->>'provider' is distinct from 'google' then
    raise exception 'Google sign-in required' using errcode = '42501';
  end if;
  update public.room_invitations i set revoked_at = now()
    where i.id = target_invitation and i.revoked_at is null and exists (
      select 1 from public.room_members
      where room_id = i.room_id and user_id = auth.uid() and status = 'active' and role = 'admin'
    );
  if not found then raise exception 'Active room invitation required' using errcode = '42501'; end if;
end;
$$;

revoke execute on function public.create_cineroom(text),
  public.create_cineroom_invitation(uuid, integer, integer),
  public.redeem_cineroom_invitation(text), public.revoke_cineroom_invitation(uuid)
  from public, anon;
grant execute on function public.create_cineroom(text),
  public.create_cineroom_invitation(uuid, integer, integer),
  public.redeem_cineroom_invitation(text), public.revoke_cineroom_invitation(uuid)
  to authenticated;
