begin;

create table if not exists public.recall_workspaces (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null default 1 check (revision > 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  updated_at timestamptz not null default now()
);

alter table public.recall_workspaces enable row level security;
alter table public.recall_workspaces force row level security;
revoke all on public.recall_workspaces from public, anon, authenticated;
grant select on public.recall_workspaces to authenticated;
drop policy if exists recall_workspace_read on public.recall_workspaces;
create policy recall_workspace_read on public.recall_workspaces for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.recall_commit(expected_revision bigint, next_payload jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  next_revision bigint;
begin
  if actor is null then
    raise exception 'Sign in to sync' using errcode = '42501';
  end if;
  if expected_revision is null or expected_revision < 0 or next_payload is null or
     jsonb_typeof(next_payload) is distinct from 'object' or
     next_payload->>'version' is distinct from '1' or
     jsonb_typeof(next_payload->'decks') is distinct from 'array' or
     jsonb_typeof(next_payload->'notes') is distinct from 'array' or
     jsonb_typeof(next_payload->'cards') is distinct from 'array' or
     jsonb_typeof(next_payload->'reviews') is distinct from 'array' or
     jsonb_typeof(next_payload->'settings') is distinct from 'object' then
    raise exception 'Invalid workspace payload' using errcode = '22023';
  end if;
  if octet_length(next_payload::text) > 20000000 then
    raise exception 'This workspace exceeds the cloud sync size limit. Export a backup and reduce attached media.' using errcode = '22023';
  end if;
  if expected_revision = 0 then
    insert into public.recall_workspaces (user_id, payload)
      values (actor, next_payload)
      on conflict (user_id) do nothing
      returning revision into next_revision;
  else
    update public.recall_workspaces
      set revision = revision + 1, payload = next_payload, updated_at = now()
      where user_id = actor and revision = expected_revision
      returning revision into next_revision;
  end if;
  return next_revision;
end;
$$;

revoke all on function public.recall_commit(bigint,jsonb) from public, anon, authenticated;
grant execute on function public.recall_commit(bigint,jsonb) to authenticated;
notify pgrst, 'reload schema';

commit;
