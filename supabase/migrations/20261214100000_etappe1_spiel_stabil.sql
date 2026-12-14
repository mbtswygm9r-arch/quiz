-- Etappe 1: Spiel stabil machen
--
-- 1. Eine Antwort pro Spieler und Runde (Unique-Constraint), Antworten nur
--    noch über submit_answer (direktes INSERT per RLS gesperrt).
-- 2. Ein Spieler pro Nutzer und Lobby; Spieler-INSERT nur für sich selbst.
-- 3. Server-Deadline pro Runde (ends_at) inkl. Pause (paused_remaining_s),
--    verspätete Antworten werden abgelehnt.
-- 4. Auflösen und Punktevergabe in einer idempotenten Funktion
--    (reveal_round); doppelter Aufruf vergibt keine doppelten Punkte.
-- 5. Alle Spielsteuerungs-Funktionen prüfen, ob der Aufrufer der Host ist.
-- 6. start_lobby nur aus "waiting"; next_question zählt richtig (3 Fragen)
--    und ist gegen Doppelklick abgesichert.
--
-- Bestehende Daten: keine doppelten Antworten/Spieler vorhanden (geprüft
-- am 14.12.2026), es wird nichts gelöscht.

begin;

-- -------------------------------------------------------------------------
-- Spalten und Constraints
-- -------------------------------------------------------------------------

alter table public.lobbies
  add column if not exists time_limit_s integer not null default 40
    check (time_limit_s between 5 and 600),
  add column if not exists question_count integer not null default 3
    check (question_count between 1 and 100);

alter table public.rounds
  add column if not exists ends_at timestamptz,
  add column if not exists paused_remaining_s integer,
  add column if not exists points_awarded_at timestamptz;

alter table public.player_answers
  add constraint player_answers_round_player_key unique (round_id, player_id);

alter table public.players
  add constraint players_lobby_user_key unique (lobby_id, user_id);

-- -------------------------------------------------------------------------
-- RLS: Schreiben nur noch über Funktionen bzw. für sich selbst
-- -------------------------------------------------------------------------

drop policy if exists "Spieler können eigene Antworten erstellen" on public.player_answers;

drop policy if exists "Authentifizierte können Players erstellen" on public.players;
create policy "Spieler können sich selbst anlegen" on public.players
  for insert to authenticated with check (auth.uid() = user_id);

-- -------------------------------------------------------------------------
-- Hilfsfunktion: Aufrufer muss Host der Lobby sein
-- -------------------------------------------------------------------------

create or replace function public.assert_host(p_lobby_id uuid)
 returns public.lobbies
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_lobby public.lobbies;
begin
  select * into v_lobby from public.lobbies where id = p_lobby_id for update;
  if v_lobby.id is null then
    raise exception 'Lobby nicht gefunden';
  end if;
  if auth.uid() is null or v_lobby.host_user_id <> auth.uid() then
    raise exception 'Nur der Host darf das';
  end if;
  return v_lobby;
end;
$function$;

revoke execute on function public.assert_host(uuid) from public, anon, authenticated;

-- -------------------------------------------------------------------------
-- Runde anlegen (intern)
-- -------------------------------------------------------------------------

create or replace function public._open_round(p_lobby public.lobbies)
 returns public.rounds
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_question_id uuid;
  v_round public.rounds;
begin
  select q.id into v_question_id
  from public.questions q
  where q.id not in (select question_id from public.rounds where lobby_id = p_lobby.id)
  order by q.created_at
  limit 1;

  if v_question_id is null then
    return null;
  end if;

  insert into public.rounds (lobby_id, question_id, status, started_at, ends_at)
  values (p_lobby.id, v_question_id, 'active', now(), now() + make_interval(secs => p_lobby.time_limit_s))
  returning * into v_round;

  return v_round;
end;
$function$;

revoke execute on function public._open_round(public.lobbies) from public, anon, authenticated;

-- -------------------------------------------------------------------------
-- start_lobby: nur Host, nur aus "waiting"
-- -------------------------------------------------------------------------

create or replace function public.start_lobby(p_code text)
 returns public.lobbies
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_lobby public.lobbies;
  v_round public.rounds;
begin
  select * into v_lobby from public.lobbies where code = p_code;
  if v_lobby.id is null then
    raise exception 'Lobby nicht gefunden';
  end if;
  v_lobby := public.assert_host(v_lobby.id);

  if v_lobby.status <> 'waiting' then
    raise exception 'Quiz läuft bereits oder ist beendet';
  end if;

  v_round := public._open_round(v_lobby);
  if v_round.id is null then
    raise exception 'Keine Fragen vorhanden';
  end if;

  update public.lobbies set status = 'running' where id = v_lobby.id
  returning * into v_lobby;
  return v_lobby;
end;
$function$;

-- -------------------------------------------------------------------------
-- next_question: nur Host, beendet nach question_count Fragen,
-- p_after_round_id schützt gegen Doppelklick
-- -------------------------------------------------------------------------

drop function if exists public.next_question(uuid);

create or replace function public.next_question(p_lobby_id uuid, p_after_round_id uuid default null)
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

  if v_count < v_lobby.question_count then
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
-- Punkte: idempotent, nur Host
-- -------------------------------------------------------------------------

create or replace function public.vergebe_punkte(p_round_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_round public.rounds;
begin
  select * into v_round from public.rounds where id = p_round_id;
  if v_round.id is null then
    raise exception 'Runde nicht gefunden';
  end if;
  perform public.assert_host(v_round.lobby_id);

  -- Sperre auf die Runde, damit parallele Aufrufe nacheinander laufen
  select * into v_round from public.rounds where id = p_round_id for update;
  if v_round.points_awarded_at is not null then
    return;
  end if;

  update public.players p
  set score = p.score + 10
  from public.player_answers pa
  join public.question_options qo on qo.id = pa.option_id
  where pa.round_id = p_round_id
    and pa.player_id = p.id
    and qo.is_correct = true;

  update public.rounds set points_awarded_at = now() where id = p_round_id;
end;
$function$;

-- -------------------------------------------------------------------------
-- reveal_round: nur Host, vergibt Punkte und löst auf, idempotent
-- -------------------------------------------------------------------------

drop function if exists public.reveal_round(uuid);

create or replace function public.reveal_round(p_round_id uuid)
 returns public.rounds
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_round public.rounds;
begin
  perform public.vergebe_punkte(p_round_id);

  update public.rounds
  set revealed_at = coalesce(revealed_at, now()),
      paused_remaining_s = null
  where id = p_round_id
  returning * into v_round;

  return v_round;
end;
$function$;

-- -------------------------------------------------------------------------
-- Pause / Weiter: Restzeit wird serverseitig gemerkt
-- -------------------------------------------------------------------------

create or replace function public.pause_round(p_round_id uuid)
 returns public.rounds
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_round public.rounds;
begin
  select * into v_round from public.rounds where id = p_round_id;
  if v_round.id is null then
    raise exception 'Runde nicht gefunden';
  end if;
  perform public.assert_host(v_round.lobby_id);

  update public.rounds
  set paused_remaining_s = greatest(0, ceil(extract(epoch from ends_at - now())))::int,
      ends_at = null
  where id = p_round_id
    and status = 'active'
    and revealed_at is null
    and ends_at is not null
  returning * into v_round;

  if v_round.id is null then
    select * into v_round from public.rounds where id = p_round_id;
  end if;
  return v_round;
end;
$function$;

create or replace function public.resume_round(p_round_id uuid)
 returns public.rounds
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_round public.rounds;
begin
  select * into v_round from public.rounds where id = p_round_id;
  if v_round.id is null then
    raise exception 'Runde nicht gefunden';
  end if;
  perform public.assert_host(v_round.lobby_id);

  update public.rounds
  set ends_at = now() + make_interval(secs => paused_remaining_s),
      paused_remaining_s = null
  where id = p_round_id
    and status = 'active'
    and revealed_at is null
    and paused_remaining_s is not null
  returning * into v_round;

  if v_round.id is null then
    select * into v_round from public.rounds where id = p_round_id;
  end if;
  return v_round;
end;
$function$;

-- -------------------------------------------------------------------------
-- submit_answer: Spieler dieser Lobby, Runde offen, Zeit nicht abgelaufen
-- -------------------------------------------------------------------------

create or replace function public.submit_answer(p_round_id uuid, p_option_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_round public.rounds;
  v_player_id uuid;
begin
  select * into v_round from public.rounds where id = p_round_id;
  if v_round.id is null then
    raise exception 'Runde nicht gefunden';
  end if;

  select id into v_player_id from public.players
  where lobby_id = v_round.lobby_id and user_id = auth.uid();
  if v_player_id is null then
    raise exception 'Du bist nicht in dieser Lobby';
  end if;

  if v_round.status <> 'active' or v_round.revealed_at is not null then
    raise exception 'Runde ist schon vorbei';
  end if;
  -- 2 Sekunden Kulanz für Netzwerk-Verzögerung; während der Pause erlaubt
  if v_round.ends_at is not null and now() > v_round.ends_at + interval '2 seconds' then
    raise exception 'Zeit abgelaufen';
  end if;

  if not exists (select 1 from public.question_options where id = p_option_id and question_id = v_round.question_id) then
    raise exception 'Ungültige Antwortoption';
  end if;

  insert into public.player_answers (round_id, player_id, option_id)
  values (p_round_id, v_player_id, p_option_id)
  on conflict (round_id, player_id) do nothing;

  if not found then
    raise exception 'Du hast bereits geantwortet';
  end if;
end;
$function$;

-- -------------------------------------------------------------------------
-- join_lobby: nur in wartende Lobby; erneuter Beitritt gibt bestehenden Spieler zurück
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

  select * into v_lobby from public.lobbies where code = upper(btrim(p_code));
  if v_lobby.id is null then
    raise exception 'Lobby nicht gefunden';
  end if;

  select p.id into v_player_id from public.players p
  where p.lobby_id = v_lobby.id and p.user_id = auth.uid();

  if v_player_id is null then
    if v_lobby.status <> 'waiting' then
      raise exception 'Das Quiz läuft bereits';
    end if;
    insert into public.players (lobby_id, user_id, display_name)
    values (v_lobby.id, auth.uid(), v_name)
    returning id into v_player_id;
  end if;

  return query select v_lobby.id, v_player_id;
end;
$function$;

-- -------------------------------------------------------------------------
-- end_lobby: nur Host
-- -------------------------------------------------------------------------

create or replace function public.end_lobby(p_code text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_lobby_id uuid;
begin
  select id into v_lobby_id from public.lobbies where code = p_code;
  if v_lobby_id is null then
    raise exception 'Lobby nicht gefunden';
  end if;
  perform public.assert_host(v_lobby_id);

  update public.rounds set status = 'finished'
  where lobby_id = v_lobby_id and status = 'active';

  update public.lobbies set status = 'finished' where id = v_lobby_id;
end;
$function$;

-- -------------------------------------------------------------------------
-- Rechte
-- -------------------------------------------------------------------------

revoke execute on function
  public.start_lobby(text),
  public.next_question(uuid, uuid),
  public.vergebe_punkte(uuid),
  public.reveal_round(uuid),
  public.pause_round(uuid),
  public.resume_round(uuid),
  public.submit_answer(uuid, uuid),
  public.join_lobby(text, text),
  public.end_lobby(text)
from public;

grant execute on function
  public.start_lobby(text),
  public.next_question(uuid, uuid),
  public.vergebe_punkte(uuid),
  public.reveal_round(uuid),
  public.pause_round(uuid),
  public.resume_round(uuid),
  public.submit_answer(uuid, uuid),
  public.join_lobby(text, text),
  public.end_lobby(text)
to anon, authenticated;

commit;
