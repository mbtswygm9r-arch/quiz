-- Baseline: Stand der Datenbank im Supabase-Projekt deqgoakcxiijhcujzems
-- am 14.12.2026, ausgelesen aus dem Live-Schema (nur lesend).
--
-- Bisher wurde alles direkt in der Supabase-Konsole angelegt. Diese Datei
-- dokumentiert den Ausgangszustand, damit künftige Migrationen darauf
-- aufbauen können. Sie ist in der Live-DB bereits "umgesetzt" und darf dort
-- NICHT ausgeführt werden. Sie dient zum Nachvollziehen und zum Aufsetzen
-- einer frischen Test-DB.
--
-- Tabellenrechte: Supabase-Standard (anon, authenticated und service_role
-- haben alle Tabellenrechte, eingeschränkt wird über RLS).

-- =========================================================================
-- Tabellen
-- =========================================================================

create table public.lobbies (
  id uuid not null default gen_random_uuid(),
  code text not null,
  status text not null default 'waiting'::text,
  host_user_id uuid not null,
  created_at timestamp with time zone default now(),
  constraint lobbies_pkey primary key (id),
  constraint lobbies_code_key unique (code),
  constraint lobbies_status_check check (status = any (array['waiting'::text, 'running'::text, 'finished'::text]))
);

create table public.players (
  id uuid not null default gen_random_uuid(),
  lobby_id uuid not null,
  user_id uuid not null,
  display_name text not null,
  score integer not null default 0,
  joined_at timestamp with time zone default now(),
  constraint players_pkey primary key (id),
  constraint players_lobby_id_fkey foreign key (lobby_id) references public.lobbies(id) on delete cascade
);

create table public.questions (
  id uuid not null default gen_random_uuid(),
  display_text text not null,
  quiz_type text not null,
  created_at timestamp with time zone default now(),
  media_type text,
  media_url text,
  constraint questions_pkey primary key (id)
);

create table public.question_options (
  id uuid not null default gen_random_uuid(),
  question_id uuid not null,
  option_text text not null,
  is_correct boolean not null default false,
  sort_order integer not null default 0,
  constraint question_options_pkey primary key (id),
  constraint question_options_question_id_fkey foreign key (question_id) references public.questions(id) on delete cascade
);

-- existiert, wird vom Frontend bisher nicht genutzt
create table public.question_media (
  id uuid not null default gen_random_uuid(),
  question_id uuid not null,
  media_type text not null,
  media_url text not null,
  caption text,
  sort_order integer not null default 0,
  constraint question_media_pkey primary key (id),
  constraint question_media_question_id_fkey foreign key (question_id) references public.questions(id) on delete cascade
);

create table public.rounds (
  id uuid not null default gen_random_uuid(),
  lobby_id uuid not null,
  question_id uuid not null,
  status text not null default 'active'::text,
  started_at timestamp with time zone default now(),
  revealed_at timestamp with time zone,
  constraint rounds_pkey primary key (id),
  constraint rounds_lobby_id_fkey foreign key (lobby_id) references public.lobbies(id) on delete cascade,
  constraint rounds_question_id_fkey foreign key (question_id) references public.questions(id),
  constraint rounds_status_check check (status = any (array['active'::text, 'finished'::text]))
);

create table public.player_answers (
  id uuid not null default gen_random_uuid(),
  round_id uuid not null,
  player_id uuid not null,
  option_id uuid not null,
  answered_at timestamp with time zone default now(),
  constraint player_answers_pkey primary key (id),
  constraint player_answers_round_id_fkey foreign key (round_id) references public.rounds(id) on delete cascade,
  constraint player_answers_player_id_fkey foreign key (player_id) references public.players(id) on delete cascade,
  constraint player_answers_option_id_fkey foreign key (option_id) references public.question_options(id)
);

-- =========================================================================
-- Indizes
-- =========================================================================

create index idx_lobbies_code on public.lobbies using btree (code);
create index idx_players_lobby_id on public.players using btree (lobby_id);
create index idx_players_user_id on public.players using btree (user_id);
create index idx_question_options_question_id on public.question_options using btree (question_id);
create index idx_question_media_question_id on public.question_media using btree (question_id);
create index idx_rounds_lobby_id on public.rounds using btree (lobby_id);
create index idx_rounds_status on public.rounds using btree (status);
create index idx_player_answers_round_id on public.player_answers using btree (round_id);
create index idx_player_answers_player_id on public.player_answers using btree (player_id);

-- =========================================================================
-- Row Level Security
-- =========================================================================

alter table public.lobbies enable row level security;
alter table public.players enable row level security;
alter table public.questions enable row level security;
alter table public.question_options enable row level security;
alter table public.question_media enable row level security;
alter table public.rounds enable row level security;
alter table public.player_answers enable row level security;

-- lobbies
create policy "Jeder kann Lobbies lesen" on public.lobbies
  for select to public using (true);
create policy "Authentifizierte können Lobbies erstellen" on public.lobbies
  for insert to public with check (auth.uid() is not null);
create policy "Host kann Lobby aktualisieren" on public.lobbies
  for update to public using (auth.uid() = host_user_id);

-- players
-- Hinweis: INSERT prüft nur, dass jemand angemeldet ist (nicht user_id = auth.uid()).
create policy "Jeder kann Players lesen" on public.players
  for select to public using (true);
create policy "Authentifizierte können Players erstellen" on public.players
  for insert to public with check (auth.uid() is not null);

-- questions
-- Hinweis: Übergangslösung, jeder Besucher (anon und authenticated) darf schreiben.
create policy "Jeder kann Questions lesen" on public.questions
  for select to public using (true);
create policy "Admins können Fragen verwalten" on public.questions
  for all to anon using (true) with check (true);
create policy "Authenticated können Fragen verwalten" on public.questions
  for all to authenticated using (true) with check (true);

-- question_options
-- Hinweis: wie questions, frei beschreibbar; is_correct ist für alle lesbar.
create policy "Jeder kann Question Options lesen" on public.question_options
  for select to public using (true);
create policy "Admins können Optionen verwalten" on public.question_options
  for all to anon using (true) with check (true);
create policy "Authenticated können Optionen verwalten" on public.question_options
  for all to authenticated using (true) with check (true);

-- question_media
create policy "Jeder kann Question Media lesen" on public.question_media
  for select to public using (true);

-- rounds
create policy "Jeder kann Rounds lesen" on public.rounds
  for select to public using (true);

-- player_answers
-- Hinweis: INSERT prüft nur, dass jemand angemeldet ist (nicht, ob player_id dem Aufrufer gehört).
create policy "Jeder kann Player Answers lesen" on public.player_answers
  for select to public using (true);
create policy "Spieler können eigene Antworten erstellen" on public.player_answers
  for insert to public with check (auth.uid() is not null);

-- =========================================================================
-- Funktionen (RPC), alle SECURITY DEFINER, EXECUTE für anon/authenticated
-- =========================================================================

create or replace function public.create_lobby(p_code text)
 returns public.lobbies
 language sql
 security definer
 set search_path to 'public'
as $function$
  insert into public.lobbies (code, host_user_id)
  values (p_code, auth.uid())
  returning *;
$function$;

create or replace function public.start_lobby(p_code text)
 returns public.lobbies
 language sql
 security definer
 set search_path to 'public'
as $function$
  -- Lobby updaten
  update public.lobbies 
  set status = 'running' 
  where code = p_code;
  
  -- Erste Runde anlegen
  insert into public.rounds (lobby_id, question_id, status, started_at)
  select 
    l.id,
    (select id from public.questions order by created_at limit 1),
    'active',
    now()
  from public.lobbies l
  where l.code = p_code;
  
  -- Lobby zurückgeben
  select * from public.lobbies where code = p_code;
$function$;

create or replace function public.next_question(p_lobby_id uuid)
 returns public.rounds
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_finished_count int;
  v_next_question_id uuid;
  v_result public.rounds;
begin
  select count(*) into v_finished_count
  from public.rounds
  where lobby_id = p_lobby_id and status = 'finished';

  if v_finished_count >= 3 then
    update public.lobbies
    set status = 'finished'
    where id = p_lobby_id;

    return null;
  end if;

  select id into v_next_question_id
  from public.questions
  where id not in (
    select question_id from public.rounds
    where lobby_id = p_lobby_id
  )
  order by created_at
  limit 1;

  if v_next_question_id is null then
    update public.lobbies
    set status = 'finished'
    where id = p_lobby_id;

    return null;
  end if;

  update public.rounds
  set status = 'finished'
  where lobby_id = p_lobby_id and status = 'active';

  insert into public.rounds (lobby_id, question_id, status, started_at)
  values (p_lobby_id, v_next_question_id, 'active', now())
  returning * into v_result;

  return v_result;
end;
$function$;

create or replace function public.reveal_round(p_round_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  update public.rounds
  set revealed_at = now()
  where id = p_round_id;
end;
$function$;

create or replace function public.vergebe_punkte(p_round_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  update public.players p
  set score = p.score + 10
  from public.player_answers pa
  join public.question_options qo on qo.id = pa.option_id
  where pa.round_id = p_round_id
    and pa.player_id = p.id
    and qo.is_correct = true;
end;
$function$;

-- vom Frontend aktuell nicht genutzt
create or replace function public.join_lobby(p_code text, p_display_name text)
 returns table(lobby_id uuid, player_id uuid)
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_lobby_id uuid;
  v_player_id uuid;
begin
  select id into v_lobby_id from public.lobbies where code = p_code;
  
  if v_lobby_id is null then
    raise exception 'Lobby nicht gefunden';
  end if;
  
  insert into public.players (lobby_id, user_id, display_name)
  values (v_lobby_id, auth.uid(), p_display_name)
  returning id into v_player_id;
  
  return query select v_lobby_id, v_player_id;
end;
$function$;

-- vom Frontend aktuell nicht genutzt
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
  
  update public.rounds set status = 'finished'
  where lobby_id = v_lobby_id and status = 'active';
  
  update public.lobbies set status = 'finished' where id = v_lobby_id;
end;
$function$;

-- vom Frontend aktuell nicht genutzt (Session insertet direkt in player_answers)
create or replace function public.submit_answer(p_round_id uuid, p_option_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_player_id uuid;
  v_question_id uuid;
  v_is_correct boolean;
  v_already_answered boolean;
begin
  select id into v_player_id from public.players where user_id = auth.uid() order by joined_at desc limit 1;
  
  if v_player_id is null then
    raise exception 'Spieler nicht gefunden';
  end if;
  
  select question_id into v_question_id from public.rounds where id = p_round_id;
  
  if v_question_id is null then
    raise exception 'Runde nicht gefunden';
  end if;
  
  select exists (select 1 from public.player_answers where round_id = p_round_id and player_id = v_player_id) into v_already_answered;
  
  if v_already_answered then
    raise exception 'Du hast bereits eine Antwort abgegeben';
  end if;
  
  select is_correct into v_is_correct from public.question_options where id = p_option_id and question_id = v_question_id;
  
  if v_is_correct is null then
    raise exception 'Ungültige Antwortoption';
  end if;
  
  insert into public.player_answers (round_id, player_id, option_id)
  values (p_round_id, v_player_id, p_option_id);
end;
$function$;

grant execute on function
  public.create_lobby(text),
  public.start_lobby(text),
  public.next_question(uuid),
  public.reveal_round(uuid),
  public.vergebe_punkte(uuid),
  public.join_lobby(text, text),
  public.end_lobby(text),
  public.submit_answer(uuid, uuid)
to anon, authenticated;

-- =========================================================================
-- Realtime
-- =========================================================================

alter publication supabase_realtime add table
  public.lobbies,
  public.players,
  public.questions,
  public.question_options,
  public.rounds,
  public.player_answers;
