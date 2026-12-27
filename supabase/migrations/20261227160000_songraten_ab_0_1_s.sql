-- Songraten im Songless-Stil (Fragetyp music_steps)
--
-- Stufen: 0,1 / 0,5 / 2 / 8 / 15 s statt bisher 1/3/5/10/20 s.
-- Zeit pro Stufe: 20 / 20 / 22 / 28 / 35 s (Ausschnitt + Zeit zum Suchen).
-- Punkte bleiben 25/20/15/10/5 nach Stufe des ersten Treffers.
-- Neu: Skip pro Spieler, Songsuche liefert Titel + Künstler, Zwischenstand
--   "richtiger Künstler, falscher Song", eigene Tipps sofort bewertet lesbar.
-- Der Künstler liegt in question_answers und ist damit nur für Admins lesbar.
--
-- Die bisherigen Funktionen behalten ihre Signaturen, die alte Oberfläche
-- läuft mit dieser Migration also weiter.

begin;

alter table public.question_answers add column if not exists artist text;

alter table public.answer_grades
  add column if not exists artist_correct boolean not null default false,
  add column if not exists skipped boolean not null default false;

-- -------------------------------------------------------------------------
-- Zeit pro Stufe (Ausschnittlängen kennt nur der TV: STEP_S in assets/clip.js)
-- -------------------------------------------------------------------------

create or replace function public.step_time_s(p_step int)
 returns int
 language sql
 immutable
as $function$
  select (array[20,20,22,28,35])[least(greatest(p_step,1),5)];
$function$;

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
  select q.* into v_q
  from public.questions q
  where q.id not in (select question_id from public.rounds where lobby_id = p_lobby.id)
  order by random()
  limit 1;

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

create or replace function public.next_step(p_round_id uuid)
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
  set step = step + 1,
      ends_at = now() + make_interval(secs => public.step_time_s(step + 1)),
      paused_remaining_s = null
  where id = p_round_id
    and status = 'active'
    and revealed_at is null
    and step < step_count
  returning * into v_round;

  if v_round.id is null then
    select * into v_round from public.rounds where id = p_round_id;
  end if;
  return v_round;
end;
$function$;

drop function if exists public.step_snippet_s(int);

-- Fortschritt für den Host: zusätzlich Stufe und wer fertig ist
create or replace function public.round_progress(p_round_id uuid)
 returns jsonb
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

  return (
    with a as (
      select pa.player_id,
             bool_or(pa.step = v_round.step) as jetzt,
             bool_or(coalesce(g.is_correct, false)) as richtig
      from public.player_answers pa
      left join public.answer_grades g on g.answer_id = pa.id
      where pa.round_id = p_round_id
      group by pa.player_id
    )
    select jsonb_build_object(
      'step', v_round.step,
      'players', (select count(*) from public.players where lobby_id = v_round.lobby_id),
      'answered_step', count(*) filter (where jetzt),
      'correct', count(*) filter (where richtig),
      -- fertig = in dieser Stufe getippt/geskippt oder schon früher richtig gelegen
      'done', count(*) filter (where jetzt or richtig),
      'done_ids', coalesce(jsonb_agg(player_id) filter (where jetzt or richtig), '[]'::jsonb)
    ) from a
  );
end;
$function$;

-- -------------------------------------------------------------------------
-- Song-Tipp bewerten
-- -------------------------------------------------------------------------

-- Klammerzusätze wie "(feat. X)" oder "[Remix]" zählen nicht
create or replace function public._song_norm(p_text text)
 returns text
 language sql
 stable
 set search_path to 'public', 'extensions'
as $function$
  select left(coalesce(
    nullif(public.normalize_answer(regexp_replace(coalesce(p_text, ''), '\s*[\(\[][^\)\]]*[\)\]]', '', 'g')), ''),
    public.normalize_answer(p_text)), 200);
$function$;

-- Gleich bis auf Tippfehler (beide Seiten schon normalisiert)
create or replace function public._fast_gleich(p_given text, p_ok text, p_tol int)
 returns boolean
 language sql
 immutable
 set search_path to 'public', 'extensions'
as $function$
  select p_given <> '' and p_ok <> ''
    and extensions.levenshtein(replace(p_given, ' ', ''), replace(p_ok, ' ', ''))
        <= coalesce(p_tol, case when length(p_ok) <= 4 then 0 when length(p_ok) <= 8 then 1 else 2 end);
$function$;

-- 'correct' | 'artist' (Künstler stimmt, Song nicht) | 'wrong'
-- p_artist kommt aus der Songsuche; bei frei getipptem Text ist er null.
create or replace function public.check_song_guess(p_question_id uuid, p_text text, p_artist text default null)
 returns text
 language plpgsql
 stable
 security definer
 set search_path to 'public', 'extensions'
as $function$
declare
  v_tol int;
  v_text text := public._song_norm(p_text);
  v_artist text := left(public.normalize_answer(p_artist), 200);
  v_row record;
  v_ok text;
  v_ok_artist text;
  v_artist_ok boolean;
  v_result text := 'wrong';
begin
  select typo_tolerance into v_tol from public.questions where id = p_question_id;

  for v_row in select answer_text, artist from public.question_answers where question_id = p_question_id loop
    v_ok := public._song_norm(v_row.answer_text);
    v_ok_artist := left(public.normalize_answer(v_row.artist), 200);

    if v_artist <> '' and v_ok_artist <> '' then
      -- "Sido" passt auch zu "Sido & Bushido" und umgekehrt
      v_artist_ok := public._fast_gleich(v_artist, v_ok_artist, null)
        or position(' ' || v_artist || ' ' in ' ' || v_ok_artist || ' ') > 0
        or position(' ' || v_ok_artist || ' ' in ' ' || v_artist || ' ') > 0;
      if v_artist_ok and public._fast_gleich(v_text, v_ok, v_tol) then
        return 'correct';
      end if;
    else
      if public._fast_gleich(v_text, v_ok, v_tol)
         or (v_ok_artist <> '' and (public._fast_gleich(v_text, v_ok_artist || ' ' || v_ok, v_tol)
                                 or public._fast_gleich(v_text, v_ok || ' ' || v_ok_artist, v_tol))) then
        return 'correct';
      end if;
      v_artist_ok := public._fast_gleich(v_text, v_ok_artist, null);
    end if;
    if v_artist_ok then
      v_result := 'artist';
    end if;
  end loop;
  return v_result;
end;
$function$;

-- Tipp abgeben (nur Stufen-Fragen)
create or replace function public.submit_song_guess(p_round_id uuid, p_text text, p_artist text default null)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_round public.rounds;
  v_player_id uuid;
  v_text text := left(btrim(coalesce(p_text, '')), 200);
  v_artist text := nullif(left(btrim(coalesce(p_artist, '')), 200), '');
  v_result text;
begin
  if v_text = '' then
    raise exception 'Bitte einen Song eingeben';
  end if;
  v_player_id := public._check_answer_allowed(p_round_id);
  select * into v_round from public.rounds where id = p_round_id;
  if v_round.step_count <= 1 then
    raise exception 'Diese Frage hat keine Stufen';
  end if;
  if public._song_geloest(p_round_id, v_player_id) then
    raise exception 'Du hast den Song bereits erraten';
  end if;

  v_result := public.check_song_guess(v_round.question_id, v_text, v_artist);
  perform public._store_answer(v_round, v_player_id, null,
    v_text || coalesce(' – ' || v_artist, ''), v_result = 'correct');
  update public.answer_grades g set artist_correct = (v_result = 'artist')
  from public.player_answers pa
  where pa.id = g.answer_id and pa.round_id = p_round_id
    and pa.player_id = v_player_id and pa.step = v_round.step;
end;
$function$;

create or replace function public._song_geloest(p_round_id uuid, p_player_id uuid)
 returns boolean
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select exists (
    select 1 from public.player_answers pa
    join public.answer_grades g on g.answer_id = pa.id and g.is_correct
    where pa.round_id = p_round_id and pa.player_id = p_player_id);
$function$;

-- Skip: p_step verhindert, dass ein später Doppeltipp die nächste Stufe überspringt
create or replace function public.skip_step(p_round_id uuid, p_step int)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_round public.rounds;
  v_player_id uuid;
begin
  v_player_id := public._check_answer_allowed(p_round_id);
  select * into v_round from public.rounds where id = p_round_id;
  if v_round.step_count <= 1 then
    raise exception 'Diese Frage hat keine Stufen';
  end if;
  if v_round.step <> p_step then
    raise exception 'Diese Stufe ist schon vorbei';
  end if;
  if public._song_geloest(p_round_id, v_player_id) then
    raise exception 'Du hast den Song bereits erraten';
  end if;
  perform public._store_answer(v_round, v_player_id, null, null, false);
  update public.answer_grades g set skipped = true
  from public.player_answers pa
  where pa.id = g.answer_id and pa.round_id = p_round_id
    and pa.player_id = v_player_id and pa.step = v_round.step;
end;
$function$;

-- Eigene Tipps einer Stufen-Frage mit Bewertung (nur die eigenen)
create or replace function public.my_tries(p_round_id uuid)
 returns jsonb
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
    'step', pa.step,
    'text', coalesce(g.answer_text, qo.option_text),
    'result', case when g.is_correct then 'correct' when g.skipped then 'skip'
                   when g.artist_correct then 'artist' else 'wrong' end
  ) order by pa.step), '[]'::jsonb)
  from public.player_answers pa
  join public.players p on p.id = pa.player_id and p.user_id = auth.uid()
  join public.rounds r on r.id = pa.round_id and r.step_count > 1
  join public.answer_grades g on g.answer_id = pa.id
  left join public.question_options qo on qo.id = pa.option_id
  where pa.round_id = p_round_id;
$function$;

-- Auflösung: Künstler neben dem Song, übersprungene Stufen benannt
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
    select answer_text || coalesce(' – ' || nullif(btrim(artist), ''), '') into v_solution
    from public.question_answers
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
        'text', case when g.skipped then 'übersprungen' else coalesce(g.answer_text, qo.option_text) end,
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

-- Admin: Künstler mitlesen
create or replace function public.admin_questions()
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
    select jsonb_agg(to_jsonb(q) || jsonb_build_object(
      'options', coalesce((select jsonb_agg(to_jsonb(o) order by o.sort_order) from public.question_options o where o.question_id = q.id), '[]'::jsonb),
      'answers', coalesce((select jsonb_agg(a.answer_text order by a.sort_order) from public.question_answers a where a.question_id = q.id), '[]'::jsonb),
      'artist', (select a.artist from public.question_answers a where a.question_id = q.id order by a.sort_order limit 1)
    ) order by q.created_at desc)
    from public.questions q
  ), '[]'::jsonb);
end;
$function$;

-- Admin: Testantwort bei Songraten mit denselben Regeln wie im Spiel prüfen
create or replace function public.admin_test_answer(p_question_id uuid, p_text text)
 returns boolean
 language plpgsql
 stable
 security definer
 set search_path to 'public'
as $function$
begin
  if not public.is_admin() then
    raise exception 'Nur für Admins';
  end if;
  if exists (select 1 from public.questions where id = p_question_id and quiz_type = 'music_steps' and answer_mode = 'text') then
    return public.check_song_guess(p_question_id, p_text) = 'correct';
  end if;
  return public.check_text_answer(p_question_id, p_text);
end;
$function$;

-- -------------------------------------------------------------------------
-- Rechte
-- -------------------------------------------------------------------------

revoke execute on function
  public.check_song_guess(uuid, text, text), public._song_geloest(uuid, uuid),
  public._song_norm(text), public._fast_gleich(text, text, int)
from public, anon, authenticated;

revoke execute on function
  public.submit_song_guess(uuid, text, text), public.skip_step(uuid, int), public.my_tries(uuid)
from public;
grant execute on function
  public.submit_song_guess(uuid, text, text), public.skip_step(uuid, int), public.my_tries(uuid)
to anon, authenticated;

commit;
