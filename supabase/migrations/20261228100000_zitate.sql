-- Neuer Fragetyp "quote": Zeile lesen, Rapper erraten
--
-- Baut auf 20261228000000_songraten_schwierigkeit.sql auf (muss vorher laufen).
--
-- Stufe 1: Rapper frei eintippen (40 s, 20 Punkte)
-- Stufe 2: 4 Antworten          (20 s, 10 Punkte)
-- Stufe 3: 2 Antworten          (15 s,  5 Punkte)
--
-- Die Zeile steht in questions.display_text. Rapper und Songtitel
-- liegen in question_answers und sind damit nur für Admins lesbar. Auch die
-- Antwortmöglichkeiten sind bei Zitaten nicht direkt lesbar: Spieler bekommen
-- sie erst in ihrer Stufe über quote_options().

begin;

alter table public.questions drop constraint if exists questions_quiz_type_check;
alter table public.questions add constraint questions_quiz_type_check
  check (quiz_type in ('multiple_choice','image','music','music_steps','quote'));

alter table public.question_answers
  add column if not exists song_title text;

-- Optionen von Zitaten verstecken, Admins sehen weiter alles (eigene Policy)
create or replace function public._is_quote(p_question_id uuid)
 returns boolean
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select exists (select 1 from public.questions where id = p_question_id and quiz_type = 'quote');
$function$;

drop policy if exists "Jeder kann Question Options lesen" on public.question_options;
create policy "Jeder kann Question Options lesen" on public.question_options
  for select to public using (not public._is_quote(question_id));

-- -------------------------------------------------------------------------
-- Stufen, Zeiten, Punkte
-- -------------------------------------------------------------------------

create or replace function public.step_time_s(p_quiz_type text, p_step int)
 returns int
 language sql
 immutable
as $function$
  select case when p_quiz_type = 'quote'
    then (array[40,20,15])[least(greatest(p_step,1),3)]
    else public.step_time_s(p_step) end;
$function$;

create or replace function public.points_for(p_quiz_type text, p_step int, p_remaining_s numeric default null, p_total_s numeric default null)
 returns int
 language sql
 immutable
as $function$
  select case
    when p_quiz_type = 'music_steps' then (array[20,15,10,5])[least(greatest(p_step,1),4)]
    when p_quiz_type = 'quote' then (array[20,10,5])[least(greatest(p_step,1),3)]
    when p_remaining_s is null or coalesce(p_total_s, 0) <= 0 then 10
    else 10 + round(10 * least(greatest(p_remaining_s, 0), p_total_s) / p_total_s)::int
  end;
$function$;

-- wie in songraten_schwierigkeit, zusätzlich 3 Stufen für Zitate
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

  if v_q.quiz_type in ('music_steps', 'quote') then
    v_steps := case v_q.quiz_type when 'quote' then 3 else 4 end;
    v_secs := public.step_time_s(v_q.quiz_type, 1);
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
  v_type text;
begin
  select * into v_round from public.rounds where id = p_round_id;
  if v_round.id is null then
    raise exception 'Runde nicht gefunden';
  end if;
  perform public.assert_host(v_round.lobby_id);
  select quiz_type into v_type from public.questions where id = v_round.question_id;

  update public.rounds
  set step = step + 1,
      ends_at = now() + make_interval(secs => public.step_time_s(v_type, step + 1)),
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

-- -------------------------------------------------------------------------
-- Antwortmöglichkeiten je Stufe
-- -------------------------------------------------------------------------

-- Stufe 2: alle vier, Stufe 3: die richtige und eine falsche. Wer in Stufe 2
-- falsch lag, bekommt in Stufe 3 eine andere falsche als die schon getippte.
-- Die Reihenfolge hängt an Runde und Option, verrät also nichts.
create or replace function public._quote_options(p_round public.rounds, p_player_id uuid)
 returns table (id uuid, option_text text, platz text)
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select o.id, o.option_text, md5(p_round.id::text || o.id::text)
  from (
    select qo.id, qo.option_text, qo.is_correct,
           row_number() over (
             partition by qo.is_correct
             order by exists (select 1 from public.player_answers pa
                              where pa.round_id = p_round.id and pa.player_id = p_player_id
                                and pa.option_id = qo.id),
                      md5(qo.id::text || p_round.id::text)) as nr
    from public.question_options qo
    where qo.question_id = p_round.question_id
  ) o
  where p_round.step = 2 or (p_round.step >= 3 and (o.is_correct or o.nr = 1));
$function$;

create or replace function public.quote_options(p_round_id uuid)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'public'
as $function$
declare
  v_round public.rounds;
  v_player_id uuid;
begin
  select * into v_round from public.rounds where id = p_round_id;
  select id into v_player_id from public.players
  where lobby_id = v_round.lobby_id and user_id = auth.uid();
  if v_player_id is null then
    raise exception 'Du bist nicht in dieser Lobby';
  end if;
  if not public._is_quote(v_round.question_id) then
    return '[]'::jsonb;
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'option_text', o.option_text) order by o.platz)
                   from public._quote_options(v_round, v_player_id) o), '[]'::jsonb);
end;
$function$;

create or replace function public.submit_answer(p_round_id uuid, p_option_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_round public.rounds;
  v_player_id uuid;
  v_correct boolean;
begin
  v_player_id := public._check_answer_allowed(p_round_id);
  select * into v_round from public.rounds where id = p_round_id;

  select is_correct into v_correct from public.question_options
  where id = p_option_id and question_id = v_round.question_id;
  if v_correct is null then
    raise exception 'Ungültige Antwortoption';
  end if;
  if public._is_quote(v_round.question_id) then
    if public._song_geloest(p_round_id, v_player_id) then
      raise exception 'Du hast die Frage bereits gelöst';
    end if;
    if not exists (select 1 from public._quote_options(v_round, v_player_id) o where o.id = p_option_id) then
      raise exception 'Ungültige Antwortoption';
    end if;
  end if;

  perform public._store_answer(v_round, v_player_id, p_option_id, null, v_correct);
end;
$function$;

create or replace function public.submit_text_answer(p_round_id uuid, p_text text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_round public.rounds;
  v_player_id uuid;
  v_text text := left(btrim(coalesce(p_text, '')), 200);
begin
  if v_text = '' then
    raise exception 'Bitte eine Antwort eingeben';
  end if;
  v_player_id := public._check_answer_allowed(p_round_id);
  select * into v_round from public.rounds where id = p_round_id;
  if v_round.step > 1 and public._is_quote(v_round.question_id) then
    raise exception 'Bitte eine der Antworten antippen';
  end if;
  perform public._store_answer(v_round, v_player_id, null, v_text,
    public.check_text_answer(v_round.question_id, v_text));
end;
$function$;

-- -------------------------------------------------------------------------
-- Auflösung: bei Zitaten mit Songtitel
-- -------------------------------------------------------------------------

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
    select answer_text || coalesce(' – ' || nullif(btrim(coalesce(artist, song_title)), ''), '')
      into v_solution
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

-- -------------------------------------------------------------------------
-- Backoffice
-- -------------------------------------------------------------------------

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
      'answers', coalesce((select jsonb_agg(a.answer_text order by a.sort_order) from public.question_answers a where a.question_id = q.id), '[]'::jsonb)
    ) || coalesce((select jsonb_build_object('artist', a.artist, 'song_title', a.song_title)
                   from public.question_answers a where a.question_id = q.id order by a.sort_order limit 1), '{}'::jsonb)
    order by q.created_at desc)
    from public.questions q
  ), '[]'::jsonb);
end;
$function$;

-- Zitat anlegen (p_id null) oder ändern, alles oder nichts.
-- p_artists: richtiger Rapper, danach weitere Schreibweisen; p_wrong: genau 3 falsche.
create or replace function public.admin_save_quote(
  p_id uuid, p_line text, p_artists text[], p_wrong text[],
  p_song text default null, p_tolerance int default null)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_id uuid := p_id;
  v_line text := btrim(coalesce(p_line, ''));
  v_artists text[];
  v_wrong text[];
  v_all text[];
  i int;
begin
  if not public.is_admin() then
    raise exception 'Nur für Admins';
  end if;
  select array_agg(btrim(x) order by n) into v_artists
  from unnest(p_artists) with ordinality u(x, n) where btrim(x) <> '';
  select array_agg(btrim(x) order by n) into v_wrong
  from unnest(p_wrong) with ordinality u(x, n) where btrim(x) <> '';

  if v_line = '' then raise exception 'Bitte eine Zeile eingeben'; end if;
  if v_artists is null then raise exception 'Bitte den Rapper eintragen'; end if;
  if coalesce(cardinality(v_wrong), 0) <> 3 then raise exception 'Bitte genau drei falsche Rapper eintragen'; end if;
  if (select count(distinct public.normalize_answer(x)) from unnest(v_wrong) x) < 3
     or exists (select 1 from unnest(v_wrong) w join unnest(v_artists) a
                on public.normalize_answer(w) = public.normalize_answer(a)) then
    raise exception 'Die vier Rapper müssen verschieden sein';
  end if;
  v_all := v_artists[1:1] || v_wrong;

  if v_id is null then
    if exists (select 1 from public.questions where quiz_type = 'quote'
               and public.normalize_answer(display_text) = public.normalize_answer(v_line)) then
      raise exception 'Diese Zeile gibt es schon';
    end if;
    insert into public.questions (display_text, quiz_type, answer_mode, typo_tolerance)
    values (v_line, 'quote', 'text', p_tolerance) returning id into v_id;
  else
    update public.questions
    set display_text = v_line, quiz_type = 'quote', answer_mode = 'text', typo_tolerance = p_tolerance,
        media_type = null, media_url = null, image_url = null, media_start_s = 0,
        media_duration_s = null, difficulty = null
    where id = v_id;
    if not found then raise exception 'Frage nicht gefunden'; end if;
  end if;

  -- Optionen an Ort und Stelle ändern: gespielte hängen an Spielerantworten
  for i in 1..4 loop
    update public.question_options set option_text = v_all[i], is_correct = (i = 1)
    where id = (select o.id from public.question_options o where o.question_id = v_id
                order by o.sort_order, o.id offset i - 1 limit 1);
    if not found then
      insert into public.question_options (question_id, option_text, is_correct, sort_order)
      values (v_id, v_all[i], i = 1, i - 1);
    end if;
  end loop;

  delete from public.question_answers where question_id = v_id;
  insert into public.question_answers (question_id, answer_text, sort_order, song_title)
  select v_id, x, n - 1, nullif(btrim(p_song), '')
  from unnest(v_artists) with ordinality u(x, n);
  return v_id;
end;
$function$;

-- -------------------------------------------------------------------------
-- Rechte (_is_quote braucht die Lese-Policy, verrät nur die Fragenart)
-- -------------------------------------------------------------------------

revoke execute on function public._quote_options(public.rounds, uuid) from public, anon, authenticated;
revoke execute on function
  public.quote_options(uuid),
  public.admin_save_quote(uuid, text, text[], text[], text, int)
from public;
grant execute on function
  public.quote_options(uuid),
  public.admin_save_quote(uuid, text, text[], text[], text, int)
to anon, authenticated;

commit;
