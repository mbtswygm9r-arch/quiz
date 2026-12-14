-- Etappe 5: Punkte nach Tempo und Korrektur durch den Host
--
-- Tempo: Richtige Antworten geben 10 Punkte plus bis zu 10 Bonuspunkte,
--   je nachdem wie viel Zeit beim Antworten noch übrig war
--   (sofort = +10, letzte Sekunde = +0). Die Restzeit wird beim Abgeben
--   festgehalten, damit eine Pause nichts verfälscht.
--   Musik stufenweise bleibt bei 25/20/15/10/5 je nach Stufe.
-- Korrektur: Nach dem Auflösen kann der Host eine Antwort per Klick auf
--   richtig/falsch setzen. Die Punkte der Runde werden neu berechnet und
--   die Differenz auf den Spielstand gebucht (round_scores merkt sich,
--   was pro Runde und Spieler schon gebucht ist).

begin;

alter table public.answer_grades
  add column if not exists remaining_s numeric(6,1),
  add column if not exists overridden boolean not null default false;

create table if not exists public.round_scores (
  round_id uuid not null references public.rounds(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  points integer not null default 0,
  primary key (round_id, player_id)
);
alter table public.round_scores enable row level security;
-- keine Policies: nur über SECURITY-DEFINER-Funktionen erreichbar

-- Bisher vergebene Punkte übernehmen (alte Regel: 10 bzw. Stufenpunkte),
-- damit eine spätere Korrektur alter Runden richtig rechnet.
insert into public.round_scores (round_id, player_id, points)
select pa.round_id, pa.player_id,
       public.points_for(q.quiz_type, min(pa.step))
from public.player_answers pa
join public.answer_grades g on g.answer_id = pa.id and g.is_correct
join public.rounds r on r.id = pa.round_id and r.points_awarded_at is not null
join public.questions q on q.id = r.question_id
group by pa.round_id, pa.player_id, q.quiz_type
on conflict do nothing;

-- Punkte für eine richtige Antwort
drop function if exists public.points_for(text, int);
create or replace function public.points_for(p_quiz_type text, p_step int, p_remaining_s numeric default null, p_total_s numeric default null)
 returns int
 language sql
 immutable
as $function$
  select case
    when p_quiz_type = 'music_steps' then (array[25,20,15,10,5])[least(greatest(p_step,1),5)]
    when p_remaining_s is null or coalesce(p_total_s, 0) <= 0 then 10
    else 10 + round(10 * least(greatest(p_remaining_s, 0), p_total_s) / p_total_s)::int
  end;
$function$;

-- Zählende Antworten einer Runde: pro Spieler die erste richtige, mit Punkten
create or replace function public._round_points(p_round_id uuid)
 returns table (answer_id uuid, player_id uuid, points int)
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select distinct on (pa.player_id)
         pa.id, pa.player_id,
         public.points_for(q.quiz_type, pa.step, g.remaining_s, l.time_limit_s)
  from public.player_answers pa
  join public.answer_grades g on g.answer_id = pa.id and g.is_correct
  join public.rounds r on r.id = pa.round_id
  join public.questions q on q.id = r.question_id
  join public.lobbies l on l.id = r.lobby_id
  where pa.round_id = p_round_id
  order by pa.player_id, pa.step, pa.answered_at;
$function$;

revoke execute on function public._round_points(uuid) from public, anon, authenticated;

-- Punkte der Runde (neu) buchen: nur die Differenz zum bisher Gebuchten
create or replace function public._apply_round_points(p_round_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  with neu as (
    select p.id as player_id, coalesce(rp.points, 0) as points
    from public.players p
    join public.rounds r on r.lobby_id = p.lobby_id and r.id = p_round_id
    left join public._round_points(p_round_id) rp on rp.player_id = p.id
  ), diff as (
    select n.player_id, n.points, n.points - coalesce(rs.points, 0) as delta
    from neu n
    left join public.round_scores rs on rs.round_id = p_round_id and rs.player_id = n.player_id
  ), upd as (
    update public.players p set score = p.score + d.delta
    from diff d where p.id = d.player_id and d.delta <> 0
    returning p.id
  )
  insert into public.round_scores (round_id, player_id, points)
  select p_round_id, player_id, points from diff
  on conflict (round_id, player_id) do update set points = excluded.points;
end;
$function$;

revoke execute on function public._apply_round_points(uuid) from public, anon, authenticated;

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

  select * into v_round from public.rounds where id = p_round_id for update;
  if v_round.points_awarded_at is not null then
    return;
  end if;
  perform public._apply_round_points(p_round_id);
  update public.rounds set points_awarded_at = now() where id = p_round_id;
end;
$function$;

-- Restzeit beim Abgeben festhalten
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
end;
$function$;

revoke execute on function public._store_answer(public.rounds, uuid, uuid, text, boolean) from public, anon, authenticated;

-- Host korrigiert eine Bewertung (nur nach dem Auflösen)
create or replace function public.host_set_correct(p_answer_id uuid, p_correct boolean)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_round public.rounds;
begin
  select r.* into v_round
  from public.player_answers pa join public.rounds r on r.id = pa.round_id
  where pa.id = p_answer_id;
  if v_round.id is null then
    raise exception 'Antwort nicht gefunden';
  end if;
  perform public.assert_host(v_round.lobby_id);
  if v_round.revealed_at is null then
    raise exception 'Erst auflösen, dann korrigieren';
  end if;

  perform 1 from public.rounds where id = v_round.id for update;
  update public.answer_grades set is_correct = p_correct, overridden = true
  where answer_id = p_answer_id;

  if v_round.points_awarded_at is not null then
    perform public._apply_round_points(v_round.id);
  end if;
end;
$function$;

-- Auflösung: zusätzlich answer_id und ob der Host korrigiert hat
create or replace function public.round_results(p_round_id uuid)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'public'
as $function$
declare
  v_round public.rounds;
  v_q public.questions;
  v_solution text;
begin
  select * into v_round from public.rounds where id = p_round_id;
  if v_round.id is null then
    raise exception 'Runde nicht gefunden';
  end if;
  if v_round.revealed_at is null then
    raise exception 'Runde ist noch nicht aufgelöst';
  end if;
  select * into v_q from public.questions where id = v_round.question_id;

  if v_q.answer_mode = 'text' then
    select answer_text into v_solution from public.question_answers
    where question_id = v_q.id order by sort_order, answer_text limit 1;
  end if;
  if v_solution is null then
    select option_text into v_solution from public.question_options
    where question_id = v_q.id and is_correct order by sort_order limit 1;
  end if;

  return jsonb_build_object(
    'solution', v_solution,
    'answers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'answer_id', pa.id,
        'player_id', pa.player_id,
        'step', pa.step,
        'option_id', pa.option_id,
        'text', coalesce(g.answer_text, qo.option_text),
        'is_correct', coalesce(g.is_correct, false),
        'overridden', coalesce(g.overridden, false),
        'points', coalesce(rp.points, 0)
      ) order by pa.player_id, pa.step)
      from public.player_answers pa
      left join public.answer_grades g on g.answer_id = pa.id
      left join public.question_options qo on qo.id = pa.option_id
      left join public._round_points(p_round_id) rp on rp.answer_id = pa.id
      where pa.round_id = p_round_id
    ), '[]'::jsonb)
  );
end;
$function$;

revoke execute on function public.host_set_correct(uuid, boolean) from public;
grant execute on function public.host_set_correct(uuid, boolean) to anon, authenticated;

commit;
