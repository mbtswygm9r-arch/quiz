-- Statistik nach dem Spiel und ewige Bestenliste
--
-- Baut auf 20261228140000_songwissen.sql auf (muss vorher laufen).
--
-- Die Anmeldung ist anonym, deshalb erkennt die Bestenliste Spieler am Namen
-- (ohne Groß-/Kleinschreibung und doppelte Leerzeichen). Je Lobby ist jeder Name
-- nur einmal erlaubt. Tippfehler kann ein Admin nachträglich umbenennen.
--
-- Jedes beendete Spiel ab zwei Spielern wird in game_results festgehalten. Die
-- Tabelle ist unabhängig von rounds, damit gelöschte Fragen nichts verändern.
-- Nicht gewertet werden Spiele, in denen jemand "Test …" oder "Testspieler" heißt.

begin;

create or replace function public.name_key(p_name text)
 returns text
 language sql
 immutable
as $function$
  select lower(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'));
$function$;

create table public.game_results (
  lobby_id uuid not null,
  name_key text not null,
  display_name text not null,
  score integer not null,
  place integer not null,
  players integer not null,
  correct integer not null,
  questions integer not null,
  fastest_s numeric(6,1),
  finished_at timestamptz not null default now(),
  primary key (lobby_id, name_key)
);
create index game_results_name_key on public.game_results (name_key);
alter table public.game_results enable row level security;
-- keine Policies: nur über SECURITY-DEFINER-Funktionen erreichbar
revoke all on public.game_results from anon, authenticated;

-- -------------------------------------------------------------------------
-- Auswertung eines Spiels, eine Zeile je Spieler
-- -------------------------------------------------------------------------

-- fastest_s: Sekunden bis zur schnellsten richtigen Antwort. Bei Fragen mit Stufen
-- zählt nur die erste Stufe, weil die Uhr danach neu beginnt.
-- best_type: Fragenart mit der höchsten Trefferquote, bei Gleichstand mit mehr Treffern.
create or replace function public._lobby_stats(p_lobby_id uuid)
 returns table (player_id uuid, correct int, questions int, fastest_s numeric, streak int,
                best_type text, best_correct int, best_questions int)
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  with runden as (
    select r.id, r.step_count, q.quiz_type, l.time_limit_s,
           row_number() over (order by r.started_at, r.id) as nr
    from public.rounds r
    join public.lobbies l on l.id = r.lobby_id
    join public.questions q on q.id = r.question_id
    where r.lobby_id = p_lobby_id and r.revealed_at is not null
  ),
  treffer as (
    select p.id as player_id, r.nr, r.quiz_type, a.richtig, a.sekunden
    from public.players p
    cross join runden r
    cross join lateral (
      select coalesce(bool_or(g.is_correct), false) as richtig,
             min(greatest(0, case when r.step_count > 1 then public.step_time_s(r.quiz_type, 1)
                                  else r.time_limit_s end - g.remaining_s))
               filter (where g.is_correct and pa.step = 1) as sekunden
      from public.player_answers pa
      join public.answer_grades g on g.answer_id = pa.id
      where pa.round_id = r.id and pa.player_id = p.id
    ) a
    where p.lobby_id = p_lobby_id
  ),
  -- Serie: aufeinanderfolgende richtige Fragen haben denselben Abstand zur laufenden Nummer
  serien as (
    select s.player_id, max(s.n) as streak
    from (
      select t.player_id, count(*) as n
      from (select t.player_id, t.nr - row_number() over (partition by t.player_id order by t.nr) as gruppe
            from treffer t where t.richtig) t
      group by t.player_id, t.gruppe
    ) s
    group by s.player_id
  ),
  arten as (
    select distinct on (a.player_id) a.*
    from (
      select t.player_id, t.quiz_type, count(*) filter (where t.richtig) as richtig, count(*) as gesamt
      from treffer t group by t.player_id, t.quiz_type
    ) a
    where a.richtig > 0
    order by a.player_id, a.richtig::numeric / a.gesamt desc, a.richtig desc, a.quiz_type
  )
  select p.id,
         (select count(*) from treffer t where t.player_id = p.id and t.richtig)::int,
         (select count(*) from runden)::int,
         (select min(t.sekunden) from treffer t where t.player_id = p.id),
         coalesce(s.streak, 0)::int,
         a.quiz_type, a.richtig::int, a.gesamt::int
  from public.players p
  left join serien s on s.player_id = p.id
  left join arten a on a.player_id = p.id
  where p.lobby_id = p_lobby_id;
$function$;

-- Statistik für Host und Mitspieler. Enthält bewusst weder Fragen noch Antworten.
create or replace function public.game_stats(p_lobby_id uuid)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'public'
as $function$
begin
  if not exists (select 1 from public.lobbies where id = p_lobby_id and host_user_id = auth.uid())
     and not exists (select 1 from public.players where lobby_id = p_lobby_id and user_id = auth.uid()) then
    raise exception 'Du bist nicht in dieser Lobby';
  end if;
  return jsonb_build_object(
    'counted', exists (select 1 from public.game_results where lobby_id = p_lobby_id),
    'players', coalesce((
      select jsonb_agg(to_jsonb(s) || jsonb_build_object('name', p.display_name, 'name_key', public.name_key(p.display_name))
                       order by p.score desc, p.joined_at)
      from public._lobby_stats(p_lobby_id) s
      join public.players p on p.id = s.player_id), '[]'::jsonb));
end;
$function$;

-- -------------------------------------------------------------------------
-- Ergebnis festhalten, sobald ein Spiel endet
-- -------------------------------------------------------------------------

create or replace function public._save_game_result()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if (select count(*) < 2 or max(score) <= 0 or bool_or(display_name ~* '^\s*test(spieler)?\M')
      from public.players where lobby_id = new.id) then
    return null;
  end if;
  insert into public.game_results (lobby_id, name_key, display_name, score, place, players, correct, questions, fastest_s)
  select new.id, public.name_key(p.display_name), btrim(p.display_name), p.score,
         rank() over (order by p.score desc), count(*) over (), s.correct, s.questions, s.fastest_s
  from public.players p
  join public._lobby_stats(new.id) s on s.player_id = p.id
  where p.lobby_id = new.id
  order by p.score desc
  on conflict do nothing;
  return null;
end;
$function$;

create trigger lobby_beendet
  after update of status on public.lobbies
  for each row when (new.status = 'finished' and old.status = 'running')
  execute function public._save_game_result();

-- -------------------------------------------------------------------------
-- Ewige Bestenliste
-- -------------------------------------------------------------------------

-- Reihenfolge: Siege, dann Punkte, dann weniger Spiele. Gleichauf an der Spitze
-- gewinnen alle. Es gilt die zuletzt benutzte Schreibweise des Namens.
create or replace function public.leaderboard()
 returns jsonb
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select jsonb_build_object(
    'games', (select count(distinct lobby_id) from public.game_results),
    'fastest', (select jsonb_build_object('name', g.display_name, 'seconds', g.fastest_s)
                from public.game_results g where g.fastest_s is not null
                order by g.fastest_s, g.finished_at limit 1),
    'players', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.rank, x.name)
      from (
        select rank() over (order by count(*) filter (where g.place = 1) desc, sum(g.score) desc, count(*)) as rank,
               g.name_key, (array_agg(g.display_name order by g.finished_at desc))[1] as name,
               count(*) filter (where g.place = 1) as wins, count(*) as games, sum(g.score) as points,
               sum(g.correct) as correct, sum(g.questions) as questions
        from public.game_results g
        group by g.name_key
      ) x
      where x.rank <= 100), '[]'::jsonb));
$function$;

-- -------------------------------------------------------------------------
-- Backoffice: gewertete Spiele ansehen und entfernen, Namen zusammenführen
-- -------------------------------------------------------------------------

create or replace function public.admin_games()
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'public'
as $function$
begin
  if not public.is_admin() then
    raise exception 'Nur für Admins';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.finished_at desc)
    from (
      select g.lobby_id, min(g.finished_at) as finished_at, max(g.questions) as questions,
             jsonb_agg(jsonb_build_object('name', g.display_name, 'score', g.score) order by g.place, g.display_name) as players
      from public.game_results g
      group by g.lobby_id
    ) x), '[]'::jsonb);
end;
$function$;

create or replace function public.admin_delete_game(p_lobby_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if not public.is_admin() then
    raise exception 'Nur für Admins';
  end if;
  delete from public.game_results where lobby_id = p_lobby_id;
end;
$function$;

-- Alle Ergebnisse eines Namens auf einen anderen übertragen. Gibt es den schon,
-- werden beide zusammengezählt.
create or replace function public.admin_rename_player(p_from text, p_to text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_name text := left(btrim(coalesce(p_to, '')), 30);
begin
  if not public.is_admin() then
    raise exception 'Nur für Admins';
  end if;
  if v_name = '' then
    raise exception 'Bitte Namen eingeben';
  end if;
  if public.name_key(p_from) <> public.name_key(v_name) and exists (
    select 1 from public.game_results a
    join public.game_results b on b.lobby_id = a.lobby_id
    where a.name_key = public.name_key(p_from) and b.name_key = public.name_key(v_name)
  ) then
    raise exception 'Beide Namen haben schon zusammen in einem Spiel gespielt, das sind also zwei Personen';
  end if;
  update public.game_results set name_key = public.name_key(v_name), display_name = v_name
  where name_key in (public.name_key(p_from), public.name_key(v_name));
end;
$function$;

-- -------------------------------------------------------------------------
-- Beitreten: wie in etappe1, aber jeder Name nur einmal je Lobby
-- -------------------------------------------------------------------------

create or replace function public.join_lobby(p_code text, p_display_name text)
 returns table(lobby_id uuid, player_id uuid)
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_lobby public.lobbies;
  v_player_id uuid;
  v_name text := left(btrim(coalesce(p_display_name, '')), 30);
begin
  if auth.uid() is null then
    raise exception 'Nicht angemeldet';
  end if;
  if v_name = '' then
    raise exception 'Bitte Namen eingeben';
  end if;

  -- gesperrt, damit zwei gleichzeitige Beitritte nicht denselben Namen bekommen
  select * into v_lobby from public.lobbies where code = upper(btrim(p_code)) for update;
  if v_lobby.id is null then
    raise exception 'Lobby nicht gefunden';
  end if;

  select p.id into v_player_id from public.players p
  where p.lobby_id = v_lobby.id and p.user_id = auth.uid();

  if v_player_id is null then
    if v_lobby.status <> 'waiting' then
      raise exception 'Das Quiz läuft bereits';
    end if;
    if exists (select 1 from public.players p
               where p.lobby_id = v_lobby.id and public.name_key(p.display_name) = public.name_key(v_name)) then
      raise exception 'Den Namen gibt es hier schon. Nimm bitte einen anderen.';
    end if;
    insert into public.players (lobby_id, user_id, display_name)
    values (v_lobby.id, auth.uid(), v_name)
    returning id into v_player_id;
  end if;

  return query select v_lobby.id, v_player_id;
end;
$function$;

-- -------------------------------------------------------------------------
-- Rechte
-- -------------------------------------------------------------------------

revoke execute on function public._lobby_stats(uuid), public._save_game_result() from public, anon, authenticated;
revoke execute on function
  public.game_stats(uuid), public.leaderboard(), public.admin_games(),
  public.admin_delete_game(uuid), public.admin_rename_player(text, text)
from public, anon;
grant execute on function
  public.game_stats(uuid), public.leaderboard(), public.admin_games(),
  public.admin_delete_game(uuid), public.admin_rename_player(text, text)
to authenticated;

commit;
