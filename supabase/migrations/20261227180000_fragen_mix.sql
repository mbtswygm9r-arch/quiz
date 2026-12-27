-- Fragen-Mix: der Host wählt beim Quizstart, wie viele Fragen jeder Art kommen
--
-- lobbies.type_counts, z. B. {"multiple_choice": 3, "music_steps": 5}.
-- null = wie bisher zufällig aus allen Fragen.
-- start_lobby bekommt einen vierten, optionalen Parameter; Aufrufe der alten
-- Oberfläche mit drei Parametern laufen unverändert weiter.

begin;

alter table public.lobbies add column if not exists type_counts jsonb;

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
    v_steps := 5;
    v_secs := public.step_time_s(1);
  end if;

  insert into public.rounds (lobby_id, question_id, status, started_at, ends_at, step, step_count)
  values (p_lobby.id, v_q.id, 'active', now(), now() + make_interval(secs => v_secs), 1, v_steps)
  returning * into v_round;

  return v_round;
end;
$function$;

drop function if exists public.start_lobby(text, integer, integer);

create or replace function public.start_lobby(
  p_code text,
  p_question_count integer default null,
  p_time_limit_s integer default null,
  p_type_counts jsonb default null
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
  v_counts jsonb;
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

  if p_type_counts is not null then
    if jsonb_typeof(p_type_counts) <> 'object' or exists (
      select 1 from jsonb_each_text(p_type_counts) where value !~ '^[0-9]{1,3}$'
    ) then
      raise exception 'Ungültige Fragen-Auswahl';
    end if;
    -- auf vorhandene Fragen begrenzen, damit "Frage x/N" stimmt
    select jsonb_object_agg(e.key, least(e.value::int, a.n)), sum(least(e.value::int, a.n))
      into v_counts, v_available
    from jsonb_each_text(p_type_counts) e
    join (select quiz_type, count(*)::int as n from public.questions group by quiz_type) a on a.quiz_type = e.key;
    if coalesce(v_available, 0) = 0 then
      raise exception 'Mindestens eine Frage';
    end if;
    if v_available > 100 then
      raise exception 'Höchstens 100 Fragen';
    end if;
  end if;

  update public.lobbies
  set question_count = case when v_counts is not null then v_available
                            else least(coalesce(p_question_count, question_count), v_available, 100) end,
      time_limit_s = coalesce(p_time_limit_s, time_limit_s),
      type_counts = v_counts
  where id = v_lobby.id
  returning * into v_lobby;

  v_round := public._open_round(v_lobby);

  update public.lobbies set status = 'running' where id = v_lobby.id
  returning * into v_lobby;
  return v_lobby;
end;
$function$;

revoke execute on function public.start_lobby(text, integer, integer, jsonb) from public;
grant execute on function public.start_lobby(text, integer, integer, jsonb) to anon, authenticated;

commit;
