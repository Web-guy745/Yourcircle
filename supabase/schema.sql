-- Your Circle — Supabase schema draft (2026-12-30)
-- Encrypted-content design: the server stores ciphertext + membership metadata only.
-- NOT YET RUN against a real project. Test with two anonymous users before relying on it.
-- Run in the Supabase SQL editor. Enable anonymous sign-in in Auth settings.
-- Enable Realtime replication for public.encrypted_events.

create extension if not exists pgcrypto;

-- One row per Supabase Auth user (anonymous by default). No personal data here.
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Circle settings (name, emoji) are client-encrypted with the per-circle key.
create table if not exists public.circles (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users (id),
  key_version integer not null default 1,
  settings_ciphertext text,
  settings_nonce text,
  created_at timestamptz not null default now()
);

-- Membership graph is metadata the server can see; display name + Pay Address
-- live inside profile_ciphertext, readable only by members holding the circle key.
create table if not exists public.circle_members (
  circle_id uuid not null references public.circles (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  profile_ciphertext text,
  profile_nonce text,
  joined_at timestamptz not null default now(),
  primary key (circle_id, user_id)
);

-- Only the SHA-256 hash of an invite token is stored, never the raw token.
create table if not exists public.invites (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.circles (id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  max_uses integer not null default 5 check (max_uses > 0),
  uses integer not null default 0 check (uses >= 0),
  revoked_at timestamptz,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);

-- Every split, gift, recurring schedule, payout batch, activity entry and
-- commitment receipt is one encrypted event. Kind/amounts/memos are inside
-- the ciphertext. commitment is a public SHA-256 commitment for receipts.
create table if not exists public.encrypted_events (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.circles (id) on delete cascade,
  author_id uuid not null references auth.users (id),
  client_event_id uuid not null,
  ciphertext text not null check (char_length(ciphertext) <= 65536),
  nonce text not null,
  commitment text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (circle_id, client_event_id)
);

create index if not exists encrypted_events_circle_created_idx
  on public.encrypted_events (circle_id, created_at);
create index if not exists circle_members_user_idx
  on public.circle_members (user_id);

-- Membership helpers (security definer avoids RLS recursion on circle_members).
create or replace function public.is_circle_member(cid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.circle_members
    where circle_id = cid and user_id = (select auth.uid())
  );
$$;

create or replace function public.is_circle_owner(cid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.circle_members
    where circle_id = cid and user_id = (select auth.uid()) and role = 'owner'
  );
$$;

revoke execute on function public.is_circle_member(uuid) from public, anon;
revoke execute on function public.is_circle_owner(uuid) from public, anon;
grant execute on function public.is_circle_member(uuid) to authenticated;
grant execute on function public.is_circle_owner(uuid) to authenticated;

-- Redeem an invite atomically. Client sends the raw token over TLS (from the
-- link fragment); the server compares hashes and never stores the raw token.
create or replace function public.redeem_invite(
  raw_token text,
  member_profile_ciphertext text default null,
  member_profile_nonce text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.invites%rowtype;
  inserted integer;
begin
  if (select auth.uid()) is null then
    raise exception 'sign-in required';
  end if;

  select * into inv
  from public.invites
  where token_hash = encode(digest(raw_token, 'sha256'), 'hex')
  for update;

  if not found then
    raise exception 'invite not found';
  end if;
  if inv.revoked_at is not null or inv.expires_at <= now() or inv.uses >= inv.max_uses then
    raise exception 'invite expired, revoked or used up';
  end if;

  insert into public.circle_members (circle_id, user_id, role, profile_ciphertext, profile_nonce)
  values (inv.circle_id, (select auth.uid()), 'member', member_profile_ciphertext, member_profile_nonce)
  on conflict (circle_id, user_id) do nothing;

  get diagnostics inserted = row_count;
  if inserted > 0 then
    update public.invites set uses = uses + 1 where id = inv.id;
  end if;

  return inv.circle_id;
end;
$$;

revoke execute on function public.redeem_invite(text, text, text) from public, anon;
grant execute on function public.redeem_invite(text, text, text) to authenticated;

-- Row Level Security on everything; explicit grants (no auto-grant assumptions).
alter table public.profiles enable row level security;
alter table public.circles enable row level security;
alter table public.circle_members enable row level security;
alter table public.invites enable row level security;
alter table public.encrypted_events enable row level security;

revoke all on public.profiles, public.circles, public.circle_members,
  public.invites, public.encrypted_events from anon, authenticated;

grant select, insert, update on public.profiles to authenticated;
grant select, insert, update on public.circles to authenticated;
grant select, insert, update, delete on public.circle_members to authenticated;
grant select, insert, update on public.invites to authenticated;
grant select, insert, update, delete on public.encrypted_events to authenticated;

-- Profiles: own row only.
create policy "own profile read" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
create policy "own profile create" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);
create policy "own profile update" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- Circles: members read; creator creates; owner updates settings.
create policy "members read circle" on public.circles
  for select to authenticated using (public.is_circle_member(id));
create policy "create own circle" on public.circles
  for insert to authenticated with check ((select auth.uid()) = created_by);
create policy "owner updates circle" on public.circles
  for update to authenticated
  using (public.is_circle_owner(id)) with check (public.is_circle_owner(id));

-- Members: members read the roster; creator adds self as owner; joining via
-- redeem_invite() only; owner manages/removes, member can leave/update own profile.
create policy "members read roster" on public.circle_members
  for select to authenticated using (public.is_circle_member(circle_id));
create policy "creator joins as owner" on public.circle_members
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id and role = 'owner'
    and exists (select 1 from public.circles c
                where c.id = circle_id and c.created_by = (select auth.uid()))
  );
create policy "own or owner updates member" on public.circle_members
  for update to authenticated
  using ((select auth.uid()) = user_id or public.is_circle_owner(circle_id))
  with check ((select auth.uid()) = user_id or public.is_circle_owner(circle_id));
create policy "leave or owner removes" on public.circle_members
  for delete to authenticated
  using ((select auth.uid()) = user_id or public.is_circle_owner(circle_id));

-- Invites: owner only. Token hashes are never readable by non-owners.
create policy "owner reads invites" on public.invites
  for select to authenticated using (public.is_circle_owner(circle_id));
create policy "owner creates invites" on public.invites
  for insert to authenticated
  with check (public.is_circle_owner(circle_id) and (select auth.uid()) = created_by);
create policy "owner revokes invites" on public.invites
  for update to authenticated
  using (public.is_circle_owner(circle_id)) with check (public.is_circle_owner(circle_id));

-- Encrypted events: members read and add; author edits/deletes own.
create policy "members read events" on public.encrypted_events
  for select to authenticated using (public.is_circle_member(circle_id));
create policy "members add events" on public.encrypted_events
  for insert to authenticated
  with check (public.is_circle_member(circle_id) and (select auth.uid()) = author_id);
create policy "author updates own events" on public.encrypted_events
  for update to authenticated
  using ((select auth.uid()) = author_id) with check ((select auth.uid()) = author_id);
create policy "author deletes own events" on public.encrypted_events
  for delete to authenticated using ((select auth.uid()) = author_id);
