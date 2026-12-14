-- Etappe 4: Neue Fragetypen und Freitext
--
-- Fragetyp (Darstellung am TV) und Antwortart (Eingabe am Handy) sind getrennt:
--   quiz_type   multiple_choice (Textfrage) | image (Bilderrätsel)
--               | music (Song läuft) | music_steps (Song stufenweise 1/3/5/10/20 s)
--   answer_mode choice (4 Knöpfe) | text (Freitext)
-- Freitext wird serverseitig bewertet: normalisiert (klein, ä=ae, ß=ss, Akzente,
-- Satzzeichen, Leerzeichen egal) und per Levenshtein mit Tippfehler-Toleranz
-- gegen alle hinterlegten richtigen Antworten (question_answers) verglichen.
-- Schummelschutz: is_correct, richtige Antworten, Antworttexte und Bewertungen
-- sind für Spieler nicht mehr lesbar; die Auflösung kommt über round_results().
-- Bilder liegen im öffentlichen Storage-Bucket question-media (nur Admin schreibt).

begin;

create extension if not exists unaccent with schema extensions;
create extension if not exists fuzzystrmatch with schema extensions;

-- -------------------------------------------------------------------------
-- Fragen
-- -------------------------------------------------------------------------

update public.questions set quiz_type = 'image' where quiz_type = 'image_hangman';

alter table public.questions
  add column if not exists answer_mode text not null default 'choice',
  add column if not exists image_url text,
  add column if not exists media_start_s numeric(6,1) not null default 0,
  add column if not exists media_duration_s numeric(6,1),
  add column if not exists typo_tolerance integer;

alter table public.questions
  add constraint questions_quiz_type_check check (quiz_type in ('multiple_choice','image','music','music_steps')),
  add constraint questions_answer_mode_check check (answer_mode in ('choice','text')),
  add constraint questions_media_start_check check (media_start_s >= 0),
  add constraint questions_media_duration_check check (media_duration_s is null or media_duration_s > 0),
  add constraint questions_typo_tolerance_check check (typo_tolerance is null or typo_tolerance between 0 and 5);

-- Richtige Antworten für Freitext (Hauptantwort + Alternativen)
create table if not exists public.question_answers (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions(id) on delete cascade,
  answer_text text not null check (btrim(answer_text) <> ''),
  sort_order integer not null default 0
);
create index if not exists idx_question_answers_question_id on public.question_answers(question_id);
alter table public.question_answers enable row level security;
create policy "Nur Admins verwalten richtige Antworten" on public.question_answers
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- is_correct für Spieler unsichtbar: nur diese Spalten sind lesbar
revoke select on public.question_options from anon, authenticated;
grant select (id, question_id, option_text, sort_order) on public.question_options to anon, authenticated;

-- -------------------------------------------------------------------------
-- Runden und Antworten
-- -------------------------------------------------------------------------

alter table public.rounds
  add column if not exists step integer not null default 1,
  add column if not exists step_count integer not null default 1;

alter table public.player_answers
  alter column option_id drop not null,
  add column if not exists step integer not null default 1;

alter table public.player_answers drop constraint if exists player_answers_round_player_key;
alter table public.player_answers
  add constraint player_answers_round_player_step_key unique (round_id, player_id, step);

-- Antworttext und Bewertung getrennt und nicht lesbar (auch nicht über Realtime)
create table if not exists public.answer_grades (
  answer_id uuid primary key references public.player_answers(id) on delete cascade,
  answer_text text,
  is_correct boolean not null
);
alter table public.answer_grades enable row level security;
-- keine Policies: nur über SECURITY-DEFINER-Funktionen erreichbar

-- Bestehende MC-Antworten nachbewerten
insert into public.answer_grades (answer_id, is_correct)
select pa.id, qo.is_correct
from public.player_answers pa
join public.question_options qo on qo.id = pa.option_id
on conflict do nothing;

-- -------------------------------------------------------------------------
-- Bewertung Freitext
-- -------------------------------------------------------------------------

create or replace function public.normalize_answer(p_text text)
 returns text
 language sql
 stable
 set search_path to 'public', 'extensions'
as $function$
  select btrim(regexp_replace(regexp_replace(
    extensions.unaccent(
      replace(replace(replace(replace(lower(coalesce(p_text, '')), 'ä', 'ae'), 'ö', 'oe'), 'ü', 'ue'), 'ß', 'ss')
    ),
    '[^a-z0-9]+', ' ', 'g'),
    '^(der|die|das|the) ', '', 'g'));
$function$;

create or replace function public.check_text_answer(p_question_id uuid, p_text text)
 returns boolean
 language plpgsql
 stable
 security definer
 set search_path to 'public', 'extensions'
as $function$
declare
  v_tol_fixed int;
  v_given text := left(public.normalize_answer(p_text), 200);
  v_ok text;
  v_norm text;
  v_tol int;
begin
  if v_given = '' then
    return false;
  end if;
  select typo_tolerance into v_tol_fixed from public.questions where id = p_question_id;

  for v_ok in
    select answer_text from public.question_answers where question_id = p_question_id
    union all
    select option_text from public.question_options where question_id = p_question_id and is_correct
  loop
    v_norm := left(public.normalize_answer(v_ok), 200);
    continue when v_norm = '';
    v_tol := coalesce(v_tol_fixed,
      case when length(v_norm) <= 4 then 0 when length(v_norm) <= 8 then 1 else 2 end);
    if extensions.levenshtein(v_given, v_norm) <= v_tol
       or extensions.levenshtein(replace(v_given, ' ', ''), replace(v_norm, ' ', '')) <= v_tol then
      return true;
    end if;
  end loop;
  return false;
end;
$function$;

revoke execute on function public.check_text_answer(uuid, text) from public, anon, authenticated;

-- Punkte: 10 pro richtiger Antwort, bei music_steps nach Stufe des ersten Treffers
create or replace function public.points_for(p_quiz_type text, p_step int)
 returns int
 language sql
 immutable
as $function$
  select case when p_quiz_type = 'music_steps'
    then (array[25,20,15,10,5])[least(greatest(p_step,1),5)]
    else 10 end;
$function$;

-- Ausschnittlängen der Stufen (Sekunden) und Ratezeit danach
create or replace function public.step_snippet_s(p_step int)
 returns int
 language sql
 immutable
as $function$
  select (array[1,3,5,10,20])[least(greatest(p_step,1),5)];
$function$;

-- -------------------------------------------------------------------------
-- Runde anlegen: music_steps hat 5 Stufen à (Ausschnitt + 10 s)
-- -------------------------------------------------------------------------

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
    v_secs := public.step_snippet_s(1) + 10;
  end if;

  insert into public.rounds (lobby_id, question_id, status, started_at, ends_at, step, step_count)
  values (p_lobby.id, v_q.id, 'active', now(), now() + make_interval(secs => v_secs), 1, v_steps)
  returning * into v_round;

  return v_round;
end;
$function$;

revoke execute on function public._open_round(public.lobbies) from public, anon, authenticated;

-- Nächste Stufe (nur Host, nur music_steps)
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
      ends_at = now() + make_interval(secs => public.step_snippet_s(step + 1) + 10),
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

-- Fortschritt der Runde für den Host (nur Zahlen, keine Antworten)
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

  return jsonb_build_object(
    'players', (select count(*) from public.players where lobby_id = v_round.lobby_id),
    'answered_step', (select count(distinct pa.player_id) from public.player_answers pa
                      where pa.round_id = p_round_id and pa.step = v_round.step),
    'correct', (select count(distinct pa.player_id) from public.player_answers pa
                join public.answer_grades g on g.answer_id = pa.id
                where pa.round_id = p_round_id and g.is_correct),
    -- fertig = in dieser Stufe getippt oder schon früher richtig gelegen
    'done', (select count(distinct pa.player_id) from public.player_answers pa
             left join public.answer_grades g on g.answer_id = pa.id
             where pa.round_id = p_round_id and (pa.step = v_round.step or g.is_correct))
  );
end;
$function$;

-- -------------------------------------------------------------------------
-- Antworten abgeben
-- -------------------------------------------------------------------------

create or replace function public._check_answer_allowed(p_round_id uuid)
 returns uuid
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
  return v_player_id;
end;
$function$;

revoke execute on function public._check_answer_allowed(uuid) from public, anon, authenticated;

create or replace function public._store_answer(p_round public.rounds, p_player_id uuid, p_option_id uuid, p_text text, p_correct boolean)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_id uuid;
begin
  insert into public.player_answers (round_id, player_id, option_id, step)
  values (p_round.id, p_player_id, p_option_id, p_round.step)
  on conflict (round_id, player_id, step) do nothing
  returning id into v_id;

  if v_id is null then
    raise exception 'Du hast bereits geantwortet';
  end if;

  insert into public.answer_grades (answer_id, answer_text, is_correct)
  values (v_id, p_text, p_correct);
end;
$function$;

revoke execute on function public._store_answer(public.rounds, uuid, uuid, text, boolean) from public, anon, authenticated;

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
  perform public._store_answer(v_round, v_player_id, null, v_text,
    public.check_text_answer(v_round.question_id, v_text));
end;
$function$;

-- -------------------------------------------------------------------------
-- Punkte (idempotent, nur Host)
-- -------------------------------------------------------------------------

create or replace function public.vergebe_punkte(p_round_id uuid)
 returns void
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

  select * into v_round from public.rounds where id = p_round_id for update;
  if v_round.points_awarded_at is not null then
    return;
  end if;
  select quiz_type into v_type from public.questions where id = v_round.question_id;

  update public.players p
  set score = p.score + public.points_for(v_type, s.first_step)
  from (
    select pa.player_id, min(pa.step) as first_step
    from public.player_answers pa
    join public.answer_grades g on g.answer_id = pa.id
    where pa.round_id = p_round_id and g.is_correct
    group by pa.player_id
  ) s
  where p.id = s.player_id;

  update public.rounds set points_awarded_at = now() where id = p_round_id;
end;
$function$;

-- -------------------------------------------------------------------------
-- Auflösung lesen (für alle, aber erst nach dem Auflösen)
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
        'player_id', pa.player_id,
        'step', pa.step,
        'option_id', pa.option_id,
        'text', coalesce(g.answer_text, qo.option_text),
        'is_correct', coalesce(g.is_correct, false),
        -- Punkte nur für den ersten richtigen Tipp eines Spielers
        'points', case when coalesce(g.is_correct, false) and pa.step = (
            select min(pa2.step) from public.player_answers pa2
            join public.answer_grades g2 on g2.answer_id = pa2.id
            where pa2.round_id = pa.round_id and pa2.player_id = pa.player_id and g2.is_correct)
          then public.points_for(v_q.quiz_type, pa.step) else 0 end
      ) order by pa.player_id, pa.step)
      from public.player_answers pa
      left join public.answer_grades g on g.answer_id = pa.id
      left join public.question_options qo on qo.id = pa.option_id
      where pa.round_id = p_round_id
    ), '[]'::jsonb)
  );
end;
$function$;

-- -------------------------------------------------------------------------
-- Admin: Fragen inkl. Lösungen lesen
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
    ) order by q.created_at desc)
    from public.questions q
  ), '[]'::jsonb);
end;
$function$;

-- Admin: Freitext-Bewertung ausprobieren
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
  return public.check_text_answer(p_question_id, p_text);
end;
$function$;

-- -------------------------------------------------------------------------
-- Rechte
-- -------------------------------------------------------------------------

revoke execute on function
  public.next_step(uuid), public.round_progress(uuid), public.submit_answer(uuid, uuid),
  public.submit_text_answer(uuid, text), public.vergebe_punkte(uuid), public.round_results(uuid),
  public.admin_questions(), public.admin_test_answer(uuid, text)
from public;
grant execute on function
  public.next_step(uuid), public.round_progress(uuid), public.submit_answer(uuid, uuid),
  public.submit_text_answer(uuid, text), public.vergebe_punkte(uuid), public.round_results(uuid),
  public.admin_questions(), public.admin_test_answer(uuid, text)
to anon, authenticated;

-- -------------------------------------------------------------------------
-- Bilder: öffentlicher Bucket, nur Admins schreiben
-- -------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('question-media', 'question-media', true, 5242880,
        array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do nothing;

create policy "Admins laden Fragenbilder hoch" on storage.objects
  for insert to authenticated with check (bucket_id = 'question-media' and public.is_admin());
create policy "Admins ändern Fragenbilder" on storage.objects
  for update to authenticated using (bucket_id = 'question-media' and public.is_admin());
create policy "Admins löschen Fragenbilder" on storage.objects
  for delete to authenticated using (bucket_id = 'question-media' and public.is_admin());

commit;
