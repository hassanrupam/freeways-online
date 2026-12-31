-- Freeways Online: saved games.
--
-- This lives in the same Supabase project as DevExplore, so everything is kept
-- in its own schema and nothing outside it is changed. Run it with
--   supabase db query --remote=<project ref> -f database/freeways.sql
-- and not as a migration: DevExplore owns this project's migration history.
-- It is safe to run again.
--
-- Afterwards, register the game server once. Only it can write scores:
--   insert into freeways.settings (server_key_hash)
--   values (encode(sha256(convert_to('<FREEWAYS_SERVER_KEY>', 'UTF8')), 'hex'))
--   on conflict (id) do update set server_key_hash = excluded.server_key_hash;

create schema if not exists freeways;
revoke all on schema freeways from public, anon, authenticated;

create table if not exists freeways.players (
  id uuid primary key default gen_random_uuid(),
  -- SHA-256 of the player's secret key. The key itself is never stored.
  key_hash text not null unique,
  created_at timestamptz not null default now(),
  last_saved_at timestamptz not null default now()
);

create table if not exists freeways.level_progress (
  player_id uuid not null references freeways.players (id) on delete cascade,
  level smallint not null check (level between 1 and 81),
  -- Best score, or null while the level has roads but is not finished.
  score integer check (score between 0 and 1000000),
  asphalt_star boolean not null default false,
  flow_star boolean not null default false,
  roads jsonb not null default '[]'::jsonb check (jsonb_typeof(roads) = 'array'),
  updated_at timestamptz not null default now(),
  primary key (player_id, level)
);

create table if not exists freeways.achievements (
  player_id uuid not null references freeways.players (id) on delete cascade,
  achievement text not null check (achievement ~ '^[a-z0-9-]{1,40}$'),
  earned_at timestamptz not null default now(),
  primary key (player_id, achievement)
);

-- Name shown on the public leaderboard, once the player has one.
alter table freeways.players add column if not exists name text check (char_length(name) between 1 and 20);
alter table freeways.players add column if not exists is_listed boolean not null default true;
-- Roads that earned the score, and the scoring rules it was earned under.
alter table freeways.level_progress add column if not exists run jsonb;
alter table freeways.level_progress add column if not exists rules smallint not null default 0;
-- How often the level was opened to traffic. Enough tries reveal its best solution.
alter table freeways.level_progress add column if not exists tries integer not null default 0 check (tries >= 0);

create table if not exists freeways.settings (
  id boolean primary key default true check (id),
  -- SHA-256 of the game server's key. The key itself is never stored.
  server_key_hash text not null
);

-- No policies on purpose: only the functions below can reach these tables.
alter table freeways.players enable row level security;
alter table freeways.level_progress enable row level security;
alter table freeways.achievements enable row level security;
alter table freeways.settings enable row level security;

create or replace function freeways.hash_key(p_key text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_key is null or p_key !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid player key' using errcode = '22023';
  end if;
  return encode(sha256(convert_to(p_key, 'UTF8')), 'hex');
end;
$$;

create or replace function freeways.check_server(p_server text)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not exists (
    select 1 from freeways.settings
    where server_key_hash = encode(sha256(convert_to(coalesce(p_server, ''), 'UTF8')), 'hex')
  ) then
    raise exception 'only the game server can do this' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.freeways_load(p_key text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with player as (
    select id from freeways.players where key_hash = freeways.hash_key(p_key)
  )
  select jsonb_build_object(
    'levels', coalesce((
      select jsonb_agg(jsonb_build_object(
        'level', l.level, 'score', l.score, 'asphalt', l.asphalt_star, 'flow', l.flow_star, 'roads', l.roads, 'run', l.run, 'rules', l.rules, 'tries', l.tries
      ) order by l.level)
      from freeways.level_progress l join player on player.id = l.player_id
    ), '[]'::jsonb),
    'achievements', coalesce((
      select jsonb_agg(a.achievement order by a.earned_at, a.achievement)
      from freeways.achievements a join player on player.id = a.player_id
    ), '[]'::jsonb)
  );
$$;

-- Merges instead of overwriting, so a second device can never lower a best score.
-- The first version trusted the scores it was sent.
drop function if exists public.freeways_save(text, jsonb, text[]);

create or replace function public.freeways_save(p_server text, p_key text, p_levels jsonb, p_achievements text[], p_name text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_player uuid;
begin
  perform freeways.check_server(p_server);
  if jsonb_typeof(p_levels) is distinct from 'array'
    or jsonb_array_length(p_levels) > 81
    or octet_length(p_levels::text) > 4000000
    or coalesce(cardinality(p_achievements), 0) > 50
  then
    raise exception 'invalid save' using errcode = '22023';
  end if;

  insert into freeways.players as player (key_hash, name)
  values (freeways.hash_key(p_key), p_name)
  on conflict (key_hash) do update set last_saved_at = now(), name = coalesce(player.name, excluded.name)
  returning id into v_player;

  insert into freeways.level_progress as saved (player_id, level, score, asphalt_star, flow_star, roads, run, rules, tries)
  select v_player, item.level, item.score, coalesce(item.asphalt, false), coalesce(item.flow, false), coalesce(item.roads, '[]'::jsonb),
    nullif(item.run, 'null'::jsonb), coalesce(item.rules, 0), coalesce(item.tries, 0)
  from jsonb_to_recordset(p_levels) as item (level smallint, score integer, asphalt boolean, flow boolean, roads jsonb, run jsonb, rules smallint, tries integer)
  on conflict (player_id, level) do update set
    -- A score under newer rules replaces older ones, even if it is lower.
    score = case when excluded.score is null then saved.score
      when excluded.rules > saved.rules or saved.score is null then excluded.score
      when excluded.rules < saved.rules then saved.score
      else greatest(saved.score, excluded.score) end,
    run = case when excluded.score is null then saved.run
      when excluded.rules > saved.rules or saved.score is null then excluded.run
      when excluded.rules < saved.rules then saved.run
      when excluded.score > saved.score or saved.run is null then excluded.run
      else saved.run end,
    rules = case when excluded.score is null then saved.rules else greatest(saved.rules, excluded.rules) end,
    asphalt_star = saved.asphalt_star or excluded.asphalt_star,
    flow_star = saved.flow_star or excluded.flow_star,
    -- A running total: the highest one wins, so sending the same save twice counts nothing twice.
    tries = greatest(saved.tries, excluded.tries),
    roads = excluded.roads,
    updated_at = now();

  insert into freeways.achievements (player_id, achievement)
  select v_player, unnest(coalesce(p_achievements, '{}'::text[]))
  on conflict do nothing;

  return public.freeways_load(p_key);
end;
$$;

create or replace function public.freeways_reset(p_key text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from freeways.players where key_hash = freeways.hash_key(p_key);
$$;

create or replace function public.freeways_set_name(p_server text, p_key text, p_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform freeways.check_server(p_server);
  insert into freeways.players as player (key_hash, name, is_listed)
  values (freeways.hash_key(p_key), p_name, p_name is not null)
  on conflict (key_hash) do update set name = coalesce(excluded.name, player.name), is_listed = excluded.is_listed;
end;
$$;

create or replace function public.freeways_leaderboard(p_key text, p_rules smallint)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with viewer as (
    select id, name, is_listed from freeways.players where p_key is not null and key_hash = freeways.hash_key(p_key)
  ),
  totals as (
    select p.id, p.name, sum(l.score)::integer as points, count(*)::integer as levels, max(l.updated_at) as reached_at
    from freeways.players p join freeways.level_progress l on l.player_id = p.id
    where p.name is not null and p.is_listed and l.score > 0 and l.rules = p_rules
    group by p.id
  ),
  ranked as (
    select id, points, row_number() over (order by points desc, reached_at, id) as position,
      jsonb_build_object('rank', rank() over (order by points desc), 'name', name, 'points', points, 'levels', levels,
        'isYou', id in (select viewer.id from viewer)) as entry
    from totals
  )
  select jsonb_build_object(
    'entries', coalesce((select jsonb_agg(entry order by position) from ranked where position <= 50), '[]'::jsonb),
    'you', (select entry from ranked where id in (select viewer.id from viewer)),
    'name', (select name from viewer where is_listed)
  );
$$;

revoke all on function freeways.check_server(text) from public, anon, authenticated;
revoke all on function freeways.hash_key(text) from public, anon, authenticated;
revoke all on function public.freeways_load(text) from public, authenticated;
revoke all on function public.freeways_save(text, text, jsonb, text[], text) from public, authenticated;
revoke all on function public.freeways_set_name(text, text, text) from public, authenticated;
revoke all on function public.freeways_leaderboard(text, smallint) from public, authenticated;
revoke all on function public.freeways_reset(text) from public, authenticated;
grant execute on function public.freeways_load(text) to anon;
grant execute on function public.freeways_save(text, text, jsonb, text[], text) to anon;
grant execute on function public.freeways_set_name(text, text, text) to anon;
grant execute on function public.freeways_leaderboard(text, smallint) to anon;
grant execute on function public.freeways_reset(text) to anon;
