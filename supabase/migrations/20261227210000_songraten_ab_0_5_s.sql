-- Songraten beginnt bei 0,5 s: die Stufe mit 0,1 s entfällt
--
-- Stufen: 0,5 / 2 / 8 / 15 s. Zeit pro Stufe: 20 / 22 / 28 / 35 s.
-- Punkte: 20/15/10/5. Jede Ausschnittlänge zählt damit so viel wie vorher,
--   und das Maximum ist so hoch wie bei den anderen Fragetypen (20).
-- Fragen, Songs und Spielstände bleiben unverändert.

begin;

create or replace function public.step_time_s(p_step int)
 returns int
 language sql
 immutable
as $function$
  select (array[20,22,28,35])[least(greatest(p_step,1),4)];
$function$;

create or replace function public.points_for(p_quiz_type text, p_step int, p_remaining_s numeric default null, p_total_s numeric default null)
 returns int
 language sql
 immutable
as $function$
  select case
    when p_quiz_type = 'music_steps' then (array[20,15,10,5])[least(greatest(p_step,1),4)]
    when p_remaining_s is null or coalesce(p_total_s, 0) <= 0 then 10
    else 10 + round(10 * least(greatest(p_remaining_s, 0), p_total_s) / p_total_s)::int
  end;
$function$;

-- wie in fragen_mix, nur mit 4 statt 5 Stufen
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
  if p_lobby.type_counts is null then
    select q.* into v_q
    from public.questions q
    where q.id not in (select question_id from public.rounds where lobby_id = p_lobby.id)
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

  if v_q.quiz_type = 'music_steps' then
    v_steps := 4;
    v_secs := public.step_time_s(1);
  end if;

  insert into public.rounds (lobby_id, question_id, status, started_at, ends_at, step, step_count)
  values (p_lobby.id, v_q.id, 'active', now(), now() + make_interval(secs => v_secs), 1, v_steps)
  returning * into v_round;

  return v_round;
end;
$function$;

commit;
