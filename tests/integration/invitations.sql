-- Run from the repository root against an empty, disposable local database.
\set ON_ERROR_STOP on
create role anon;
create role authenticated;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
create function auth.jwt() returns jsonb language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true), '')::jsonb;
$$;
grant usage on schema auth to authenticated;
insert into auth.users values
  ('00000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000002'),
  ('00000000-0000-0000-0000-000000000003');
\i supabase/migrations/202611280001_phase_zero_rooms.sql
\i supabase/migrations/202611280002_room_invitations.sql

set role authenticated;
set request.jwt.claims = '{"app_metadata":{"provider":"google"}}';
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select public.create_cineroom('Night Screening') as room \gset
select * from public.create_cineroom_invitation(:'room', 24, 1) \gset
select * from public.create_cineroom_invitation(:'room', 1, 3) \gset expired_
select * from public.create_cineroom_invitation(:'room', 24, 1) \gset revoked_
select public.revoke_cineroom_invitation(:'revoked_invitation_id');
select * from public.create_cineroom_invitation(:'room', 24, 3) \gset banned_

reset role;
update public.room_invitations set expires_at = now() - interval '1 second' where id = :'expired_invitation_id';
insert into public.room_members (room_id, user_id, role, status)
  values (:'room', '00000000-0000-0000-0000-000000000003', 'member', 'banned');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
select set_config('cineroom_test.room', :'room', false) \gset
select set_config('cineroom_test.token', :'token', false) \gset
select set_config('cineroom_test.expired_token', :'expired_token', false) \gset
select set_config('cineroom_test.revoked_token', :'revoked_token', false) \gset
select set_config('cineroom_test.banned_token', :'banned_token', false) \gset

do $$
begin
  if exists (select 1 from public.rooms) then raise exception 'Nonmember can read a room'; end if;
  begin
    perform public.redeem_cineroom_invitation(current_setting('cineroom_test.expired_token'));
    raise exception 'Expired invite accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.redeem_cineroom_invitation(current_setting('cineroom_test.revoked_token'));
    raise exception 'Revoked invite accepted';
  exception when invalid_parameter_value then null;
  end;
  perform public.redeem_cineroom_invitation(current_setting('cineroom_test.token'));
  perform public.redeem_cineroom_invitation(current_setting('cineroom_test.token'));
  if not exists (select 1 from public.rooms) then raise exception 'Joined room is not visible'; end if;
  if not exists (select 1 from public.room_members where role = 'member') then raise exception 'Wrong role'; end if;
  begin
    perform public.create_cineroom_invitation(current_setting('cineroom_test.room')::uuid, 1, 1);
    raise exception 'Member created invite';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
do $$
begin
  begin
    perform public.redeem_cineroom_invitation(current_setting('cineroom_test.banned_token'));
    raise exception 'Banned user joined';
  exception when insufficient_privilege then null;
  end;
end;
$$;

reset role;
delete from public.room_members where user_id = '00000000-0000-0000-0000-000000000003';
set role authenticated;
do $$
begin
  begin
    perform public.redeem_cineroom_invitation(current_setting('cineroom_test.token'));
    raise exception 'Exhausted invite accepted';
  exception when invalid_parameter_value then null;
  end;
end;
$$;
\echo PASS private-room RLS, Google membership, role enforcement, invitation expiry, revocation, reuse, usage limit and ban
