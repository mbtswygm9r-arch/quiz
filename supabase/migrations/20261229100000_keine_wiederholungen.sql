-- Fragen nicht wiederholen, solange es ungespielte gibt
--
-- Bisher zog jede Runde rein zufällig. An einem Abend mit mehreren Spielen kamen so vor allem bei
-- kleinen Fragenarten (Rapzitate, Bilderrätsel) dieselben Fragen wieder. Jetzt sind die Fragen zuerst
-- dran, die in den letzten 60 Tagen am seltensten gespielt wurden; unter gleich oft gespielten
-- entscheidet weiter der Zufall. Sonst ist _open_round unverändert (Stand 20261228180000).

begin;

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
    left join (select question_id, count(*) as mal from public.rounds
               where started_at > now() - interval '60 days' group by question_id) g on g.question_id = q.id
    where q.id not in (select question_id from public.rounds where lobby_id = p_lobby.id)
      and public._level_passt(q.quiz_type, q.difficulty, p_lobby.song_levels)
    order by coalesce(g.mal, 0), random()
    limit 1;
  else
    -- je Art so viele Kandidaten, wie von ihr noch fehlen: so mischen sich die Arten
    select q.* into v_q
    from (
      select c.id, c.quiz_type,
             row_number() over (partition by c.quiz_type order by coalesce(g.mal, 0), random()) as nr
      from public.questions c
      left join (select question_id, count(*) as mal from public.rounds
                 where started_at > now() - interval '60 days' group by question_id) g on g.question_id = c.id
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

commit;
