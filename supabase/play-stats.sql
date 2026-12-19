-- J-FRUITS anonymous play counts in Supabase (replaces the j-play Worker + D1).
-- Paste once into Supabase, SQL Editor, and run. Safe to run again: it only creates what is missing
-- and resets the permissions to exactly what is below.
--
-- BEFORE THE FIRST RUN: replace REPLACE_WITH_A_LONG_RANDOM_PASSWORD (near the end) with a new long
-- random password for the analytics login (both places). The script stops if you forget.
-- Use letters and numbers only (no % or ' or other symbols): it also goes into a connection URL.
-- Never commit the real one, and don't save this as a snippet once it holds the password.
--
-- What it makes:
--   jstats.jfruits_plays   per-day totals, one row per combination, n = how many times it happened.
--                          In its own schema, which the public API does not serve: nobody can read,
--                          change or delete it from the internet.
--   public.jfruits_count   the only thing the game can call. It checks every value and adds 1.
--                          Worst case if someone abuses it: some fake +1s. Never reading or deleting.
--   jstats_reader          a read-only login for the analytics collector (SELECT on the table only).
--
-- Nothing identifies a player: no ids, no cookies, no IP. Country comes from the Cloudflare header
-- in front of Supabase (cf-ipcountry, a two-letter code) when it is passed through, else 'XX'. The
-- device's time zone (e.g. Asia/Tokyo) is the fallback "where" and is always sent.

begin;  -- all or nothing

-- Stop before changing anything if the password placeholder was not replaced (first run only).
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'jstats_reader')
     and 'REPLACE_WITH_A_LONG_RANDOM_PASSWORD' = 'REPLACE_WITH_A_LONG_RANDOM_' || 'PASSWORD' then
    raise exception 'Replace the password placeholder with a real password first.';
  end if;
end;
$$;

create schema if not exists jstats;
revoke all on schema jstats from public, anon, authenticated;

create table if not exists jstats.jfruits_plays (
  day       date     not null,              -- UTC day the signal arrived
  event     text     not null,              -- start | end | left | returned | tier | kofi | share
  kind      text     not null,              -- new (first game on this device) | again (same day) | back (an earlier day)
  since     text     not null default '-',  -- on start with kind=back: days since the first game: 1 | 2-7 | 8-30 | 31+
  app       smallint not null default 0,    -- 1 = installed home-screen app, 0 = browser
  country   text     not null default 'XX', -- two-letter country from Cloudflare, XX = unknown
  tz        text     not null default '-',  -- device time zone, e.g. Asia/Tokyo
  device    text     not null default '-',  -- phone | desktop (from the browser's user agent)
  fruit     smallint not null default -1,   -- end: biggest fruit 0 Cherry .. 9 Watermelon; tier: the fruit reached 1..10 (10 = Watermelon crush)
  detail    text     not null default '-',  -- end: over | gave_up | restart; kofi: record | link; share: shared | copied
  game_no   smallint not null default 0,    -- which game of this visit: 1, 2, 3 (= 3 or more); 0 for kofi/share
  n         bigint   not null default 0,    -- how many signals
  secs_sum  bigint   not null default 0,    -- end/left: seconds played; tier: seconds from start until that fruit appeared
  score_sum bigint   not null default 0,
  score_max bigint   not null default 0,
  primary key (day, event, kind, since, app, country, tz, device, fruit, detail, game_no)
);
alter table jstats.jfruits_plays enable row level security;
revoke all on table jstats.jfruits_plays from public, anon, authenticated;

-- Adds one signal. Internal: only jfruits_count calls it. New rows stop at 10,000 per day or once the
-- table passes 100 MB, so even a flood of made-up combinations cannot fill the free database
-- (existing rows still count).
create or replace function jstats.add(
  p_day date, p_event text, p_kind text, p_since text, p_app smallint, p_country text, p_tz text,
  p_device text, p_fruit smallint, p_detail text, p_game_no smallint, p_secs bigint, p_score bigint)
returns void
language plpgsql
set search_path = ''
as $$
begin
  update jstats.jfruits_plays
     set n = n + 1, secs_sum = secs_sum + p_secs, score_sum = score_sum + p_score,
         score_max = greatest(score_max, p_score)
   where day = p_day and event = p_event and kind = p_kind and since = p_since and app = p_app
     and country = p_country and tz = p_tz and device = p_device and fruit = p_fruit
     and detail = p_detail and game_no = p_game_no;
  if found or (select count(*) from jstats.jfruits_plays where day = p_day) >= 10000
     or pg_total_relation_size('jstats.jfruits_plays') > 100 * 1024 * 1024 then
    return;
  end if;
  insert into jstats.jfruits_plays
    (day, event, kind, since, app, country, tz, device, fruit, detail, game_no, n, secs_sum, score_sum, score_max)
  values (p_day, p_event, p_kind, p_since, p_app, p_country, p_tz, p_device, p_fruit, p_detail, p_game_no,
          1, p_secs, p_score, p_score)
  on conflict (day, event, kind, since, app, country, tz, device, fruit, detail, game_no) do update
    set n = jstats.jfruits_plays.n + 1,
        secs_sum = jstats.jfruits_plays.secs_sum + excluded.secs_sum,
        score_sum = jstats.jfruits_plays.score_sum + excluded.score_sum,
        score_max = greatest(jstats.jfruits_plays.score_max, excluded.score_max);
end;
$$;
revoke all on function jstats.add from public, anon, authenticated;

-- What the game calls: POST /rest/v1/rpc/jfruits_count with a JSON body (see services/playStats.ts).
--   e  event: start | end | left | returned | kofi | share      k  kind: new | again | back
--   b  since bucket (start, kind=back)    a  1 = installed app    g  game of this visit (1..3)
--   d  seconds played (end, left)         s  score (end)          f  biggest fruit 0..9 (end)
--   x  detail (see the table)             tz device time zone
--   t  (end) seconds until fruit 1..10 first appeared, -1 = not reached; each becomes a 'tier' row
-- Anything unknown is ignored (no error, nothing stored). Numbers are clamped: 6 h, score 1e9.
create or replace function public.jfruits_count(
  e text, k text, b text default null, a int default 0, g int default 0, d int default 0,
  s bigint default 0, f int default -1, x text default null, tz text default null, t int[] default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  hdr     json     := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
  v_day   date     := (now() at time zone 'utc')::date;
  v_ctry  text     := coalesce(substring(upper(hdr->>'cf-ipcountry') from '^[A-Z]{2}$'), 'XX');
  v_dev   text     := case when coalesce(hdr->>'user-agent', '') ~* 'Mobi|Android|iPhone|iPad' then 'phone' else 'desktop' end;
  v_tz    text     := '-';
  v_since text     := '-';
  v_det   text     := '-';
  v_app   smallint := case when a = 1 then 1 else 0 end;
  v_game  smallint := case when e in ('kofi', 'share') then 0 else least(greatest(coalesce(g, 1), 1), 3) end;
  v_secs  bigint   := case when e in ('end', 'left') then least(greatest(coalesce(d, 0), 0), 21600) else 0 end;
  v_score bigint   := case when e = 'end' then least(greatest(coalesce(s, 0), 0), 1000000000) else 0 end;
  v_fruit smallint := case when e = 'end' and f between 0 and 9 then f else -1 end;
  i int;
begin
  if e is null or e not in ('start', 'end', 'left', 'returned', 'kofi', 'share')
     or k is null or k not in ('new', 'again', 'back') then
    return;
  end if;
  if tz ~ '^([A-Za-z]+(/[A-Za-z0-9_+-]+){1,2}|UTC)$' and length(tz) <= 40 then
    begin
      perform now() at time zone tz;  -- a real time zone name, else it raises and stays '-'
      v_tz := tz;
    exception when others then
      null;
    end;
  end if;
  if e = 'start' and k = 'back' and b in ('1', '2-7', '8-30', '31+') then
    v_since := b;
  end if;
  if (e = 'end' and x in ('over', 'gave_up', 'restart'))
     or (e = 'kofi' and x in ('record', 'link'))
     or (e = 'share' and x in ('shared', 'copied')) then
    v_det := x;
  end if;

  perform jstats.add(v_day, e, k, v_since, v_app, v_ctry, v_tz, v_dev, v_fruit, v_det, v_game, v_secs, v_score);

  -- How far the game got: one 'tier' row per fruit reached, with the seconds it took.
  if e = 'end' and array_ndims(t) = 1 then
    for i in 1 .. least(array_length(t, 1), 10) loop
      if t[i] is not null and t[i] >= 0 then
        perform jstats.add(v_day, 'tier', k, '-', v_app, v_ctry, v_tz, v_dev, i::smallint, '-', v_game,
                           least(t[i], 21600)::bigint, 0::bigint);
      end if;
    end loop;
  end if;
end;
$$;
revoke all on function public.jfruits_count from public, anon, authenticated;
grant execute on function public.jfruits_count to anon;

-- Read-only login for the analytics collector. Connects through the Supabase pooler (IPv4), as
-- user jstats_reader.tpwdhsejqhpmiuhmlekr. It can read this one table and nothing else.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'jstats_reader') then
    create role jstats_reader login password 'REPLACE_WITH_A_LONG_RANDOM_PASSWORD' connection limit 3;
  end if;
end;
$$;
revoke temp on database postgres from jstats_reader;  -- no temporary tables either
alter role jstats_reader set statement_timeout = '30s';
alter role jstats_reader set default_transaction_read_only = on;
grant usage on schema jstats to jstats_reader;
grant select on table jstats.jfruits_plays to jstats_reader;
drop policy if exists jstats_reader_reads on jstats.jfruits_plays;
create policy jstats_reader_reads on jstats.jfruits_plays for select to jstats_reader using (true);

commit;

-- Check (optional): should list only anon + postgres/service_role for jfruits_count, and no anon on the table.
-- select grantee, privilege_type from information_schema.role_routine_grants where routine_name = 'jfruits_count';
-- select grantee, privilege_type from information_schema.role_table_grants where table_name = 'jfruits_plays';
-- Every public function the internet (anon) can run: should be jfruits_count plus any you made on purpose.
-- select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute');
