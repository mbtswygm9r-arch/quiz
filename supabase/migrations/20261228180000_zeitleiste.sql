-- Spielmodus "Zeitleiste" (nach dem Prinzip von Hitster)
--
-- Baut auf 20261228160000_statistik.sql auf (muss vorher laufen).
--
-- Jeder Spieler startet mit einem Song samt Jahr. Dann läuft ein Song nach dem anderen,
-- alle sortieren ihn auf dem Handy in ihre eigene Zeitleiste ein. Wer richtig liegt,
-- behält die Karte. Es gewinnt, wer zuerst lobbies.timeline_target Karten hat. Haben
-- mehrere gleich viele, geht es weiter, bis jemand allein vorn liegt.
--
-- Der Modus nutzt die vorhandenen Runden: Ein Lied ist eine Runde mit einer Songraten-Frage,
-- aber ohne Stufen. lobbies.timeline_target ist nur in diesem Modus gesetzt, im normalen
-- Quiz bleibt alles wie bisher.

begin;

alter table public.lobbies add column timeline_target int
  constraint lobbies_timeline_target_check check (timeline_target between 3 and 15);

-- Die gemischten Songs eines Spiels. Jahr und Titel sind kopiert, damit spätere Änderungen
-- an den Songdaten kein laufendes Spiel verändern. player_id = Startkarte dieses Spielers.
create table public.timeline_deck (
  lobby_id uuid not null references public.lobbies(id) on delete cascade,
  nr int not null,
  question_id uuid not null references public.questions(id) on delete cascade,
  player_id uuid references public.players(id) on delete cascade,
  title text not null,
  artist text not null,
  jahr int not null,
  primary key (lobby_id, nr),
  unique (lobby_id, question_id)
);
create index timeline_deck_question on public.timeline_deck (question_id);
create index timeline_deck_player on public.timeline_deck (player_id);
alter table public.timeline_deck enable row level security;
-- keine Policies: Hier stehen die Lösungen, erreichbar nur über SECURITY-DEFINER-Funktionen
revoke all on public.timeline_deck from anon, authenticated;

-- -------------------------------------------------------------------------
-- Songs mit verlässlichem Jahr
-- -------------------------------------------------------------------------

-- Gleiche Regeln wie bei der Jahresfrage in songwissen: keine Zusammenstellungen, Live-Alben
-- und Remixe, keine Alben mit widersprüchlichen Jahren, jeder Song nur in einer Fassung.
create or replace function public._timeline_pool(p_levels int[])
 returns table (question_id uuid, title text, artist text, jahr int)
 language sql
 stable
 security definer
 set search_path to 'public', 'extensions'
as $function$
  select s.question_id, s.title, s.artist, s.jahr
  from (
    select m.question_id, btrim(m.title) as title, btrim(m.artist) as artist, m.release_year::int as jahr,
           m.album, m.album_type, q.quiz_type, q.difficulty, q.media_type, q.media_url, m.needs_review,
           max(m.release_year) over album_w - min(m.release_year) over album_w as spanne,
           count(*) over (partition by public.normalize_answer(m.artist), public.normalize_answer(m.title)) as fassungen
    from public.song_metadata m
    left join public.questions q on q.id = m.question_id
    window album_w as (partition by public.normalize_answer(m.artist),
      public.normalize_answer(regexp_replace(coalesce(m.album, ''), '\s*[(\[].*$', '')))
  ) s
  where s.quiz_type = 'music_steps' and s.media_type = 'apple' and s.media_url is not null
    and public._level_passt(s.quiz_type, s.difficulty, p_levels)
    and not s.needs_review and s.jahr >= 1990 and s.title <> '' and s.artist <> ''
    and s.spanne <= 1 and s.fassungen = 1
    and s.album is not null and s.album_type is distinct from 'compile'
    and s.album !~* '\m(best|beste|bravo|hits|live|unplugged|remix|remixes|sampler|soundtrack|raritäten|jahre|instrumentals?|collection|classics|anniversary|early years)\M'
    and s.title !~* '\m(remix|live|version|edit|instrumental|skit|intro|outro|freestyle|colors)\M|[(\[]';
$function$;

-- -------------------------------------------------------------------------
-- Spielstand
-- -------------------------------------------------------------------------

-- Karten aller Spieler: die Startkarte und jeder Song, der nach der Auflösung richtig lag.
-- platz zählt in der Reihenfolge, in der die Karten in der Zeitleiste liegen.
create or replace function public._timeline_cards(p_lobby_id uuid)
 returns table (player_id uuid, round_id uuid, title text, artist text, jahr int, platz int)
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select k.player_id, k.round_id, k.title, k.artist, k.jahr,
         (row_number() over (partition by k.player_id order by k.jahr, k.nr))::int
  from (
    select d.player_id, null::uuid as round_id, d.title, d.artist, d.jahr, d.nr
    from public.timeline_deck d
    where d.lobby_id = p_lobby_id and d.player_id is not null
    union all
    select pa.player_id, r.id, d.title, d.artist, d.jahr, d.nr
    from public.rounds r
    join public.timeline_deck d on d.lobby_id = r.lobby_id and d.question_id = r.question_id
    join public.player_answers pa on pa.round_id = r.id
    join public.answer_grades g on g.answer_id = pa.id and g.is_correct
    where r.lobby_id = p_lobby_id and r.revealed_at is not null
  ) k;
$function$;

-- Vorbei, wenn jemand das Ziel erreicht hat und allein vorn liegt oder kein Song mehr da ist
create or replace function public._timeline_fertig(p_lobby public.lobbies)
 returns boolean
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select coalesce((
      select k.n[1] >= p_lobby.timeline_target and k.n[1] > coalesce(k.n[2], 0)
      from (select array_agg(c.n order by c.n desc) as n
            from (select count(*) as n from public._timeline_cards(p_lobby.id) group by player_id) c) k), false)
    or (select count(*) from public.rounds where lobby_id = p_lobby.id) >= p_lobby.question_count;
$function$;

-- Alles, was TV und Handys zeigen. Der laufende Song steht erst nach der Auflösung drin.
create or replace function public.timeline_state(p_lobby_id uuid)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'public'
as $function$
declare
  v_lobby public.lobbies;
  v_round public.rounds;
begin
  select * into v_lobby from public.lobbies where id = p_lobby_id;
  if not exists (select 1 from public.lobbies where id = p_lobby_id and host_user_id = auth.uid())
     and not exists (select 1 from public.players where lobby_id = p_lobby_id and user_id = auth.uid()) then
    raise exception 'Du bist nicht in dieser Lobby';
  end if;
  select * into v_round from public.rounds
  where lobby_id = p_lobby_id order by status = 'active' desc, started_at desc, id limit 1;

  return jsonb_build_object(
    'target', v_lobby.timeline_target,
    'round_id', v_round.id,
    'fertig', v_round.revealed_at is not null and public._timeline_fertig(v_lobby),
    'song', (select jsonb_build_object('title', d.title, 'artist', d.artist, 'jahr', d.jahr)
             from public.timeline_deck d
             where v_round.revealed_at is not null
               and d.lobby_id = p_lobby_id and d.question_id = v_round.question_id),
    'players', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.display_name,
        'cards', (select coalesce(jsonb_agg(jsonb_build_object(
                    'title', c.title, 'artist', c.artist, 'jahr', c.jahr,
                    'neu', c.round_id is not distinct from v_round.id) order by c.platz), '[]'::jsonb)
                  from public._timeline_cards(p_lobby_id) c where c.player_id = p.id),
        'tipp', (select jsonb_build_object('text', g.answer_text, 'richtig', g.is_correct)
                 from public.player_answers pa
                 join public.answer_grades g on g.answer_id = pa.id
                 where v_round.revealed_at is not null and pa.round_id = v_round.id and pa.player_id = p.id)
      ) order by p.joined_at, p.id), '[]'::jsonb)
      from public.players p where p.lobby_id = p_lobby_id));
end;
$function$;

-- -------------------------------------------------------------------------
-- Ablauf
-- -------------------------------------------------------------------------

create or replace function public.start_timeline(
  p_code text,
  p_target integer default 10,
  p_time_limit_s integer default null,
  p_song_levels int[] default null
)
 returns public.lobbies
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_lobby public.lobbies;
  v_spieler int;
  v_songs int;
begin
  select * into v_lobby from public.lobbies where code = p_code;
  if v_lobby.id is null then
    raise exception 'Lobby nicht gefunden';
  end if;
  v_lobby := public.assert_host(v_lobby.id);
  if v_lobby.status <> 'waiting' then
    raise exception 'Quiz läuft bereits oder ist beendet';
  end if;
  if p_target is null or p_target not between 3 and 15 then
    raise exception 'Das Ziel muss zwischen 3 und 15 Karten liegen';
  end if;
  if p_time_limit_s is not null and p_time_limit_s not between 5 and 600 then
    raise exception 'Zeit pro Song muss zwischen 5 und 600 Sekunden liegen';
  end if;
  if p_song_levels is not null and (cardinality(p_song_levels) = 0 or not p_song_levels <@ array[1,2,3,4,5]) then
    raise exception 'Ungültige Schwierigkeit';
  end if;
  select count(*) into v_spieler from public.players where lobby_id = v_lobby.id;
  if v_spieler = 0 then
    raise exception 'Es ist noch niemand beigetreten';
  end if;

  -- Eine Startkarte je Spieler und höchstens dreimal so viele Songs wie Zielkarten. Möglichst
  -- jeder Künstler nur einmal. Jahre mit wenigen Songs kommen etwas häufiger dran, als es ihrem
  -- Anteil entspricht (Gewicht 1/Wurzel der Anzahl), sonst lägen fast alle Songs eng beieinander.
  insert into public.timeline_deck (lobby_id, nr, question_id, player_id, title, artist, jahr)
  select v_lobby.id, k.nr, k.question_id, s.id, k.title, k.artist, k.jahr
  from (
    select g.*, row_number() over (order by g.je_kuenstler, g.wurf) as nr
    from (
      select w.*, row_number() over (partition by lower(w.artist) order by w.wurf) as je_kuenstler
      from (
        select p.*, -ln(1 - random()) * sqrt(count(*) over (partition by p.jahr)) as wurf
        from public._timeline_pool(p_song_levels) p
      ) w
    ) g
  ) k
  left join (select id, row_number() over (order by joined_at, id) as nr
             from public.players where lobby_id = v_lobby.id) s on s.nr = k.nr
  where k.nr <= v_spieler + 3 * p_target;

  select count(*) - v_spieler into v_songs from public.timeline_deck where lobby_id = v_lobby.id;
  if v_songs < 2 * p_target then
    raise exception 'Dafür gibt es zu wenige Songs. Wähle mehr Schwierigkeiten oder weniger Karten.';
  end if;

  update public.lobbies
  set timeline_target = p_target, question_count = v_songs, type_counts = null,
      time_limit_s = coalesce(p_time_limit_s, time_limit_s), song_levels = p_song_levels
  where id = v_lobby.id
  returning * into v_lobby;

  perform public._open_round(v_lobby);
  update public.lobbies set status = 'running' where id = v_lobby.id
  returning * into v_lobby;
  return v_lobby;
end;
$function$;

-- p_platz = wie viele der eigenen Karten vor dem Song liegen (0 = ganz vorn).
-- Beim gleichen Jahr wie eine Nachbarkarte sind beide Seiten richtig.
create or replace function public.submit_timeline(p_round_id uuid, p_platz integer)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_player_id uuid;
  v_round public.rounds;
  v_jahr int;
  v_jahre int[];
  v_vor int;
  v_nach int;
begin
  v_player_id := public._check_answer_allowed(p_round_id);
  select * into v_round from public.rounds where id = p_round_id;
  select jahr into v_jahr from public.timeline_deck
  where lobby_id = v_round.lobby_id and question_id = v_round.question_id;
  if v_jahr is null then
    raise exception 'Diese Runde hat keine Zeitleiste';
  end if;
  select array_agg(c.jahr order by c.platz) into v_jahre
  from public._timeline_cards(v_round.lobby_id) c where c.player_id = v_player_id;
  if p_platz is null or p_platz not between 0 and coalesce(cardinality(v_jahre), 0) then
    raise exception 'Ungültiger Platz';
  end if;

  v_vor := v_jahre[p_platz];
  v_nach := v_jahre[p_platz + 1];
  perform public._store_answer(v_round, v_player_id, null,
    case when v_vor is null and v_nach is null then 'erste Karte'
         when v_vor is null then 'vor ' || v_nach
         when v_nach is null then 'nach ' || v_vor
         when v_vor = v_nach then 'neben ' || v_vor
         else 'zwischen ' || v_vor || ' und ' || v_nach end,
    v_jahr >= coalesce(v_vor, v_jahr) and v_jahr <= coalesce(v_nach, v_jahr));
end;
$function$;

-- wie in zitate, zusätzlich der nächste Song im Modus Zeitleiste
create or replace function public._open_round(p_lobby public.lobbies)
 returns public.rounds
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_q public.questions;
  v_round public.rounds;
  v_steps int := 1;
  v_secs int := p_lobby.time_limit_s;
begin
  if p_lobby.timeline_target is not null then
    select q.* into v_q
    from public.timeline_deck d
    join public.questions q on q.id = d.question_id
    where d.lobby_id = p_lobby.id and d.player_id is null
      and d.question_id not in (select question_id from public.rounds where lobby_id = p_lobby.id)
    order by d.nr
    limit 1;
  elsif p_lobby.type_counts is null then
    select q.* into v_q
    from public.questions q
    where q.id not in (select question_id from public.rounds where lobby_id = p_lobby.id)
      and public._level_passt(q.quiz_type, q.difficulty, p_lobby.song_levels)
    order by random()
    limit 1;
  else
    -- je Art so viele Kandidaten, wie von ihr noch fehlen: so mischen sich die Arten
    select q.* into v_q
    from (
      select c.id, c.quiz_type,
             row_number() over (partition by c.quiz_type order by random()) as nr
      from public.questions c
      where c.id not in (select question_id from public.rounds where lobby_id = p_lobby.id)
        and public._level_passt(c.quiz_type, c.difficulty, p_lobby.song_levels)
    ) k
    join public.questions q on q.id = k.id
    where k.nr <= coalesce((p_lobby.type_counts ->> k.quiz_type)::int, 0)
      - (select count(*) from public.rounds r join public.questions g on g.id = r.question_id
         where r.lobby_id = p_lobby.id and g.quiz_type = k.quiz_type)
    order by random()
    limit 1;
  end if;

  if v_q.id is null then
    return null;
  end if;

  if p_lobby.timeline_target is null and v_q.quiz_type in ('music_steps', 'quote') then
    v_steps := case v_q.quiz_type when 'quote' then 3 else 4 end;
    v_secs := public.step_time_s(v_q.quiz_type, 1);
  end if;

  insert into public.rounds (lobby_id, question_id, status, started_at, ends_at, step, step_count)
  values (p_lobby.id, v_q.id, 'active', now(), now() + make_interval(secs => v_secs), 1, v_steps)
  returning * into v_round;

  return v_round;
end;
$function$;

-- wie in etappe4, zusätzlich das Spielende im Modus Zeitleiste
create or replace function public.next_question(p_lobby_id uuid, p_after_round_id uuid DEFAULT NULL::uuid)
 returns public.rounds
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_lobby public.lobbies;
  v_active public.rounds;
  v_count int;
  v_round public.rounds;
begin
  v_lobby := public.assert_host(p_lobby_id);

  if v_lobby.status = 'finished' then
    return null;
  end if;
  if v_lobby.status <> 'running' then
    raise exception 'Quiz läuft nicht';
  end if;

  select * into v_active from public.rounds
  where lobby_id = p_lobby_id and status = 'active'
  order by started_at desc limit 1;

  -- Doppelklick: Es gibt schon eine neuere Runde als die, nach der gefragt wurde
  if p_after_round_id is not null and v_active.id is not null and v_active.id <> p_after_round_id then
    return v_active;
  end if;

  update public.rounds set status = 'finished'
  where lobby_id = p_lobby_id and status = 'active';

  select count(*) into v_count from public.rounds where lobby_id = p_lobby_id;

  if v_count < v_lobby.question_count
     and not (v_lobby.timeline_target is not null and public._timeline_fertig(v_lobby)) then
    v_round := public._open_round(v_lobby);
  end if;

  if v_round.id is null then
    update public.lobbies set status = 'finished' where id = p_lobby_id;
    return null;
  end if;

  return v_round;
end;
$function$;

-- -------------------------------------------------------------------------
-- Punkte und Statistik
-- -------------------------------------------------------------------------

-- wie in etappe5; in der Zeitleiste bringt jede Karte 10 Punkte, ohne Tempo-Bonus,
-- damit Punkte und Karten immer dieselbe Reihenfolge ergeben
create or replace function public._round_points(p_round_id uuid)
 returns TABLE(answer_id uuid, player_id uuid, points integer)
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select distinct on (pa.player_id)
         pa.id, pa.player_id,
         case when l.timeline_target is not null then 10
              else public.points_for(q.quiz_type, pa.step, g.remaining_s, l.time_limit_s) end
  from public.player_answers pa
  join public.answer_grades g on g.answer_id = pa.id and g.is_correct
  join public.rounds r on r.id = pa.round_id
  join public.questions q on q.id = r.question_id
  join public.lobbies l on l.id = r.lobby_id
  where pa.round_id = p_round_id
  order by pa.player_id, pa.step, pa.answered_at;
$function$;

-- wie in statistik; Runden der Zeitleiste zählen als eigene Fragenart
create or replace function public._lobby_stats(p_lobby_id uuid)
 returns TABLE(player_id uuid, correct integer, questions integer, fastest_s numeric, streak integer, best_type text, best_correct integer, best_questions integer)
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  with runden as (
    select r.id, r.step_count, l.time_limit_s,
           case when l.timeline_target is not null then 'timeline' else q.quiz_type end as quiz_type,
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

-- -------------------------------------------------------------------------
-- Rechte
-- -------------------------------------------------------------------------

revoke execute on function
  public._timeline_pool(int[]), public._timeline_cards(uuid), public._timeline_fertig(public.lobbies)
from public, anon, authenticated;
revoke execute on function
  public.start_timeline(text, integer, integer, int[]), public.submit_timeline(uuid, integer), public.timeline_state(uuid)
from public, anon;
grant execute on function
  public.start_timeline(text, integer, integer, int[]), public.submit_timeline(uuid, integer), public.timeline_state(uuid)
to authenticated;

commit;
