-- Die erste richtige Antwort beendet die Frage
--
-- Bisher lief eine Frage weiter, bis alle geantwortet hatten. Jetzt löst die erste richtige
-- Antwort sofort auf, und nur sie bringt Punkte. Falsche Antworten beenden die Frage nicht.
-- Im Modus Zeitleiste sortieren weiterhin alle ihre eigene Karte ein.
--
-- Erst einspielen, wenn host.html ab v32 online ist: Ältere Fassungen zeigen eine Auflösung
-- nicht an, die von der Datenbank kommt.

begin;

-- wie in etappe5, zusätzlich mit Sperre der Runde und sofortiger Auflösung
create or replace function public._store_answer(p_round public.rounds, p_player_id uuid, p_option_id uuid, p_text text, p_correct boolean)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_id uuid;
  v_remaining numeric;
begin
  -- Antworten derselben Runde nacheinander abarbeiten: Bei zwei fast gleichzeitigen
  -- richtigen Antworten zählt nur die erste
  perform 1 from public.rounds where id = p_round.id for update;
  if exists (select 1 from public.rounds
             where id = p_round.id and (status <> 'active' or revealed_at is not null)) then
    raise exception 'Runde ist schon vorbei';
  end if;

  v_remaining := coalesce(p_round.paused_remaining_s,
    greatest(0, extract(epoch from (p_round.ends_at - now()))));

  insert into public.player_answers (round_id, player_id, option_id, step)
  values (p_round.id, p_player_id, p_option_id, p_round.step)
  on conflict (round_id, player_id, step) do nothing
  returning id into v_id;

  if v_id is null then
    raise exception 'Du hast bereits geantwortet';
  end if;

  insert into public.answer_grades (answer_id, answer_text, is_correct, remaining_s)
  values (v_id, p_text, p_correct, round(v_remaining, 1));

  if p_correct and not exists (select 1 from public.lobbies
                               where id = p_round.lobby_id and timeline_target is not null) then
    perform public._apply_round_points(p_round.id);
    update public.rounds
    set revealed_at = now(), points_awarded_at = now(), paused_remaining_s = null
    where id = p_round.id;
  end if;
end;
$function$;

commit;
