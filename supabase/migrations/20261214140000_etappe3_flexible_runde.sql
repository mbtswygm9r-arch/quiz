-- Etappe 3: Flexible Quizrunde
--
-- 1. start_lobby nimmt optional Fragenanzahl und Zeit pro Frage entgegen
--    (Host wählt beides in der Lobby). Ohne Angabe gelten die Spalten-
--    Standardwerte (3 Fragen, 40 s).
-- 2. Fragen werden zufällig aus dem Pool gezogen statt nach Anlagedatum.
-- 3. Die Fragenanzahl wird auf die vorhandenen Fragen begrenzt, damit
--    "Frage x/N" stimmt.

begin;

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
  order by random()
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

drop function if exists public.start_lobby(text);

create or replace function public.start_lobby(
  p_code text,
  p_question_count integer default null,
  p_time_limit_s integer default null
)
 returns public.lobbies
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_lobby public.lobbies;
  v_round public.rounds;
  v_available int;
begin
  select * into v_lobby from public.lobbies where code = p_code;
  if v_lobby.id is null then
    raise exception 'Lobby nicht gefunden';
  end if;
  v_lobby := public.assert_host(v_lobby.id);

  if v_lobby.status <> 'waiting' then
    raise exception 'Quiz läuft bereits oder ist beendet';
  end if;

  select count(*) into v_available from public.questions;
  if v_available = 0 then
    raise exception 'Keine Fragen vorhanden';
  end if;

  if p_time_limit_s is not null and (p_time_limit_s < 5 or p_time_limit_s > 600) then
    raise exception 'Zeit pro Frage muss zwischen 5 und 600 Sekunden liegen';
  end if;
  if p_question_count is not null and p_question_count < 1 then
    raise exception 'Mindestens eine Frage';
  end if;

  update public.lobbies
  set question_count = least(coalesce(p_question_count, question_count), v_available, 100),
      time_limit_s = coalesce(p_time_limit_s, time_limit_s)
  where id = v_lobby.id
  returning * into v_lobby;

  v_round := public._open_round(v_lobby);

  update public.lobbies set status = 'running' where id = v_lobby.id
  returning * into v_lobby;
  return v_lobby;
end;
$function$;

revoke execute on function public.start_lobby(text, integer, integer) from public;
grant execute on function public.start_lobby(text, integer, integer) to anon, authenticated;

commit;
