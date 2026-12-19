-- J-FRUITS play stats, patch 1 (security review). Paste into Supabase, SQL Editor, and run.
-- Needs no password and is safe to run again. Run it only after play-stats.sql has been run once.
--
-- What it changes:
--   1. The counter stops adding NEW rows once the stats table passes 100 MB (on top of the
--      10,000 new rows per day limit). Rows that already exist still get +1, so counting goes on.
--   2. The read-only analytics login (jstats_reader) may not make temporary tables.
-- At the end it lists every public function the internet (anon) can run, so you can see them.
-- That list should hold jfruits_count plus any function you made on purpose.

begin;  -- all or nothing

-- 1. Same function as before, only the size check is new (the "or pg_total_relation_size" line).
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

-- 2. No temporary tables for the analytics login.
revoke temp on database postgres from jstats_reader;

commit;

-- Read only: public functions that anon (anyone with the public key) or everyone can run.
select p.oid::regprocedure as function_name,
       exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
               where acl.grantee = 0 and acl.privilege_type = 'EXECUTE') as everyone_can_run
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace
   and has_function_privilege('anon', p.oid, 'execute')
 order by 1;
