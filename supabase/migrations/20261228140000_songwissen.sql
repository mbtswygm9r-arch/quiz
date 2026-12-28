-- Neuer Fragetyp "song_facts" (Songwissen): Fragen aus den Song-Metadaten
--
-- Baut auf 20261228120000_fragen_melden.sql auf (muss vorher laufen).
--
-- Vier Arten, immer mit vier Antworten zum Antippen:
--   year      Aus welchem Jahr ist „X“ von Y?
--   album     Auf welchem Album ist „X“ von Y?
--   timeline  Wo gehört „X“ von Y in die Zeitleiste? (drei Songs mit Jahr liegen schon)
--   guest     Wer ist bei „X“ von Y außerdem dabei?
--
-- Die Fragen entstehen erst, wenn ein Admin admin_build_song_facts() aufruft
-- (Knopf im Backoffice). Erneutes Aufrufen gleicht sie mit den Metadaten ab.
-- Welcher Song und welche Lösung zu einer Frage gehören, steht in song_facts und
-- ist nur für Admins lesbar. Im Spiel laufen sie wie normale Auswahlfragen.

begin;

alter table public.questions drop constraint if exists questions_quiz_type_check;
alter table public.questions add constraint questions_quiz_type_check
  check (quiz_type in ('multiple_choice','image','music','music_steps','quote','song_facts'));

-- question_id leer: ein Admin hat die Frage gelöscht, sie wird nicht neu angelegt.
create table public.song_facts (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('year','album','timeline','guest')),
  song_id uuid references public.song_metadata(id) on delete set null,
  question_id uuid unique references public.questions(id) on delete set null,
  -- zuletzt erzeugter Stand: {text, options (die richtige zuerst), info,
  -- karten: die drei Songs der Zeitleiste}
  content jsonb not null,
  unique (kind, song_id)
);

alter table public.song_facts enable row level security;

create policy "Nur Admins lesen Songwissen" on public.song_facts
  for select to authenticated using (public.is_admin());

revoke all on public.song_facts from anon, authenticated;
grant select on public.song_facts to authenticated;

-- -------------------------------------------------------------------------
-- Welche Fragen soll es geben?
-- -------------------------------------------------------------------------

-- Auswahl: bekannte Songs, Schwerpunkt 1990 bis 2009 (150 je Art, dazu 50 neuere),
-- höchstens 5 je Künstler und Art. Alle Zufallswerte hängen an der Song-ID, damit
-- ein zweiter Lauf mit gleichen Daten dieselben Fragen ergibt.
create or replace function public._song_facts_soll()
 returns table (kind text, song_id uuid, content jsonb)
 language sql
 stable
 security definer
 set search_path to 'public', 'extensions'
as $function$
  with zerlegt as materialized (
    select m.*, m.featured[1] as gast, strpos(lower(m.artist), lower(m.featured[1])) as pos,
           -- "RIN, Schmyt & Miksu" mit Gast Schmyt: Hauptkünstler ist RIN
           case when strpos(lower(m.artist), lower(m.featured[1])) > 1
             then regexp_replace(left(m.artist, strpos(lower(m.artist), lower(m.featured[1])) - 1),
                    '[\s,&(]+((feat|ft|vs)\.?|featuring|mit|x)?[\s,&]*$', '', 'i')
             else m.artist end as haupt
    from public.song_metadata m
  ),
  -- Feste Duos wie Creutzfeld & Jakob: derselbe "Gast" bei fast allen Songs
  duos as materialized (
    select z.haupt, z.gast
    from zerlegt z
    where z.pos > 1
    group by z.haupt, z.gast
    having count(*) >= 4
       and count(*) >= 0.75 * (select count(*) from zerlegt a where a.haupt = z.haupt)
  ),
  roh as materialized (
    select m.id, btrim(m.title) as title, m.featured, m.release_year as jahr,
           coalesce(m.deezer_rank, 0) as rang, m.album_type, d.gast is not null as duo,
           case when d.gast is not null then left(m.artist, m.pos + length(m.gast) - 1) else m.haupt end as artist,
           -- "Album (Deluxe Edition)" auf den Namen kürzen
           btrim(regexp_replace(coalesce(m.album, ''), '\s*[(\[].*$', '')) as album,
           -- Zusammenstellungen und Live-Alben sagen nichts über das Jahr des Songs
           m.album is null or m.album_type = 'compile'
             or m.album ~* '\m(best|beste|bravo|hits|live|unplugged|remix|remixes|sampler|soundtrack|raritäten|jahre|instrumentals?|collection|classics|anniversary|early years)\M' as sammlung,
           m.title ~* '\m(remix|live|version|edit|instrumental|skit|intro|outro|freestyle|colors)\M|[(\[]' as variante
    from zerlegt m
    left join duos d on d.haupt = m.haupt and d.gast = m.gast and m.pos > 1
    where not m.needs_review and m.release_year >= 1990 and btrim(m.title) <> '' and btrim(m.artist) <> ''
  ),
  songs as materialized (
    select r.*, public.normalize_answer(r.title) as n_title, public.normalize_answer(r.album) as n_album,
           public.normalize_answer(r.artist) as n_artist,
           -- ältere Songs werden seltener gestreamt, deshalb die niedrigere Grenze
           r.rang >= case when r.jahr <= 2009 then 100000 else 300000 end as bekannt,
           '„' || r.title || '“ von ' || r.artist as name
    from roh r
  ),
  -- Alben, auf die man sich verlassen kann: ein Künstler, mindestens zwei Songs im Bestand
  alben as materialized (
    select s.n_album, min(s.album) as album, min(s.n_artist) as n_artist
    from songs s
    where s.album_type = 'album' and not s.sammlung and s.n_album <> ''
    group by s.n_album
    having count(distinct s.n_artist) = 1 and count(*) >= 2
  ),
  -- Jahr nur, wenn alle Songs des Albums höchstens ein Jahr auseinanderliegen
  -- (sonst stammt ein Teil der Jahre von einer Neuauflage) und der Song nur einmal vorkommt
  datiert as materialized (
    select s.*
    from songs s
    where s.bekannt and not s.sammlung and not s.variante
      and not exists (select 1 from songs t where t.n_artist = s.n_artist and t.n_album = s.n_album
                                              and abs(t.jahr - s.jahr) > 1)
      and not exists (select 1 from songs t where t.id <> s.id and t.n_artist = s.n_artist and t.n_title = s.n_title)
  ),
  -- mögliche falsche Gäste: Einzelnamen mit mindestens drei Songs
  namen as materialized (
    select min(s.artist) as artist, s.n_artist, min(s.jahr) as von, max(s.jahr) as bis
    from songs s
    where s.artist !~ '[,&]' and s.n_artist <> ''
    group by s.n_artist
    having count(*) >= 3
  ),
  alle as (
    -- Jahr: vier Jahre im Abstand von drei, die richtige Stelle ist zufällig
    select 'year' as kind, s.id, s.artist, s.jahr, s.rang,
           'Aus welchem Jahr ist ' || s.name || '?' as text,
           array[s.jahr::text] || array(
             select (s.jahr + 3 * (i - k.stelle))::text from generate_series(0, 3) i where i <> k.stelle) as options,
           null::text as info, null::jsonb as karten
    from datiert s
    cross join lateral (
      select i as stelle from generate_series(0, 3) i
      where s.jahr - 3 * i >= 1987 and s.jahr + 3 * (3 - i) <= extract(year from now())
      order by md5(s.id::text || 'year' || i) limit 1) k

    union all
    -- Einsortieren: drei Songs liegen nach Jahr geordnet, wohin gehört der vierte?
    -- Mindestens 2 Jahre Abstand zum gesuchten Song, die richtige Stelle ist zufällig.
    select 'timeline', s.id, s.artist, s.jahr, s.rang,
           'Wo gehört ' || s.name || ' in die Zeitleiste?',
           array[l.plaetze[k.stelle + 1]] || array(
             select l.plaetze[i + 1] from generate_series(0, 3) i where i <> k.stelle),
           z.vor || s.title || ' (' || s.jahr || ')' || z.nach,
           z.karten
    from datiert s
    cross join (select array['Ganz vorn', 'Nach dem 1. Song', 'Nach dem 2. Song', 'Ganz hinten'] as plaetze) l
    cross join lateral (
      -- je Künstler und je Jahr höchstens ein Song, damit die Plätze eindeutig sind
      select array_agg(to_jsonb(y) order by y.wurf) filter (where y.jahr < s.jahr) as aelter,
             array_agg(to_jsonb(y) order by y.wurf) filter (where y.jahr > s.jahr) as juenger
      from (
        select distinct on (e.jahr) e.title, e.artist, e.jahr, md5(s.id::text || e.id::text) as wurf
        from (
          select distinct on (d.n_artist) d.id, d.title, d.artist, d.jahr
          from datiert d
          where abs(d.jahr - s.jahr) between 2 and 10 and d.n_artist <> s.n_artist and d.n_title <> s.n_title
          order by d.n_artist, md5(d.id::text || s.id::text)
        ) e
        order by e.jahr, md5(s.id::text || e.id::text)
      ) y
    ) a
    cross join lateral (
      select i as stelle from generate_series(0, 3) i
      where coalesce(cardinality(a.aelter), 0) >= i and coalesce(cardinality(a.juenger), 0) >= 3 - i
      order by md5(s.id::text || 'timeline' || i) limit 1) k
    cross join lateral (
      select jsonb_agg(x - 'wurf' order by x ->> 'jahr') as karten,
             coalesce(string_agg((x ->> 'title') || ' (' || (x ->> 'jahr') || ') · ', '' order by x ->> 'jahr')
               filter (where (x ->> 'jahr')::int < s.jahr), '') as vor,
             coalesce(string_agg(' · ' || (x ->> 'title') || ' (' || (x ->> 'jahr') || ')', '' order by x ->> 'jahr')
               filter (where (x ->> 'jahr')::int > s.jahr), '') as nach
      from unnest(a.aelter[1:k.stelle] || a.juenger[1:3 - k.stelle]) x) z

    union all
    -- Album: drei andere Alben desselben Künstlers; der Albumname darf den Titel nicht verraten
    select 'album', s.id, s.artist, s.jahr, s.rang,
           'Auf welchem Album ist ' || s.name || '?',
           array[b.album] || a.andere,
           null, null
    from songs s
    join alben b on b.n_album = s.n_album and b.n_artist = s.n_artist
    cross join lateral (
      select array(select o.album from alben o
                   where o.n_artist = s.n_artist and o.n_album <> s.n_album
                   order by md5(s.id::text || o.n_album) limit 3) as andere) a
    where s.bekannt and not s.variante and s.n_title <> '' and cardinality(a.andere) = 3
      and strpos(s.n_album, s.n_title) = 0 and strpos(s.n_title, s.n_album) = 0
      and not exists (select 1 from songs t where t.id <> s.id and t.n_artist = s.n_artist and t.n_title = s.n_title)

    union all
    -- Gast: genau einer, die falschen waren zur selben Zeit aktiv und sind nicht namensverwandt
    select 'guest', s.id, s.artist, s.jahr, s.rang,
           'Wer ist bei ' || s.name || ' außerdem dabei?',
           array[g.gast] || a.andere,
           null, null
    from songs s
    cross join lateral (select s.featured[1] as gast, public.normalize_answer(s.featured[1]) as n_gast) g
    cross join lateral (
      select array(select n.artist from namen n
                   where n.von <= s.jahr + 3 and n.bis >= s.jahr - 3
                     and not string_to_array(n.n_artist, ' ') && string_to_array(s.n_artist || ' ' || g.n_gast, ' ')
                   order by md5(s.id::text || n.n_artist) limit 3) as andere) a
    where s.bekannt and not s.duo and not s.variante and cardinality(s.featured) = 1 and cardinality(a.andere) = 3
      and g.n_gast <> '' and strpos(s.n_artist, g.n_gast) = 0 and strpos(s.n_title, g.n_gast) = 0
  ),
  je_kuenstler as (
    select a.*, row_number() over (partition by a.kind, a.jahr <= 2009, lower(a.artist) order by a.rang desc, a.id) as nr
    from alle a
  ),
  auswahl as (
    select k.*, row_number() over (partition by k.kind, k.jahr <= 2009 order by k.rang desc, k.id) as platz
    from je_kuenstler k
    where k.nr <= 5
  )
  select w.kind, w.id, jsonb_build_object('text', w.text, 'options', to_jsonb(w.options), 'info', w.info, 'karten', w.karten)
  from auswahl w
  where w.platz <= case when w.jahr <= 2009 then 150 else 50 end;
$function$;

-- -------------------------------------------------------------------------
-- Fragen anlegen, ändern, entfernen
-- -------------------------------------------------------------------------

-- Von Hand geänderte Fragen bleiben, solange sich die Metadaten dazu nicht ändern.
-- Gibt nur Zahlen zurück, damit nichts verraten wird.
create or replace function public.admin_build_song_facts()
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  r record;
  v_fact public.song_facts;
  v_question_id uuid;
  v_seen uuid[] := '{}';
  v_weg uuid[];
  v_neu int := 0;
  v_geaendert int := 0;
begin
  if not public.is_admin() then
    raise exception 'Nur für Admins';
  end if;
  perform pg_advisory_xact_lock(hashtext('admin_build_song_facts'));
  -- abgebrochene Spiele bleiben auf "running", deshalb zählt nur die letzte Stunde
  if exists (select 1 from public.lobbies l join public.rounds n on n.lobby_id = l.id
             where l.status = 'running' and n.started_at > now() - interval '1 hour') then
    raise exception 'Gerade läuft ein Spiel. Bitte danach noch einmal versuchen.';
  end if;

  for r in select * from public._song_facts_soll() loop
    select * into v_fact from public.song_facts f where f.kind = r.kind and f.song_id = r.song_id;
    if v_fact.id is not null then
      v_seen := v_seen || v_fact.id;
      continue when v_fact.question_id is null or v_fact.content = r.content;
      v_question_id := v_fact.question_id;
      update public.questions set display_text = r.content ->> 'text' where id = v_question_id;
      update public.song_facts set content = r.content where id = v_fact.id;
      v_geaendert := v_geaendert + 1;
    else
      insert into public.questions (display_text, quiz_type, answer_mode)
      values (r.content ->> 'text', 'song_facts', 'choice') returning id into v_question_id;
      insert into public.song_facts (kind, song_id, question_id, content)
      values (r.kind, r.song_id, v_question_id, r.content) returning * into v_fact;
      v_seen := v_seen || v_fact.id;
      insert into public.question_options (question_id, option_text, sort_order)
      select v_question_id, '', n from generate_series(0, 3) n;
      v_neu := v_neu + 1;
    end if;

    -- Optionen an Ort und Stelle ändern: gespielte hängen an Spielerantworten.
    -- Jahre und Plätze stehen der Reihe nach, alles andere zufällig, aber bei jedem Lauf gleich.
    update public.question_options o
    set option_text = s.option_text, is_correct = s.is_correct
    from (
      select x.option_text, x.n = 1 as is_correct,
             row_number() over (order by case when r.kind = 'year' then x.option_text end,
                                         array_position(array['Ganz vorn', 'Nach dem 1. Song', 'Nach dem 2. Song', 'Ganz hinten'], x.option_text),
                                         md5(r.song_id::text || x.option_text)) as platz
      from jsonb_array_elements_text(r.content -> 'options') with ordinality x(option_text, n)
    ) s
    join (select id, row_number() over (order by sort_order, id) as platz
          from public.question_options where question_id = v_question_id) p on p.platz = s.platz
    where o.id = p.id;
  end loop;

  -- Was die Metadaten nicht mehr hergeben, verschwindet samt alten Runden. Die
  -- Punktestände bleiben. Von Admins gelöschte bleiben gemerkt, solange es den Song gibt.
  select array_agg(f.question_id) into v_weg
  from public.song_facts f where f.question_id is not null and not f.id = any (v_seen);
  delete from public.song_facts f
  where (f.question_id is not null and not f.id = any (v_seen)) or (f.question_id is null and f.song_id is null);
  delete from public.rounds where question_id = any (v_weg);
  delete from public.questions where id = any (v_weg);

  return jsonb_build_object(
    'neu', v_neu, 'geaendert', v_geaendert, 'entfernt', coalesce(cardinality(v_weg), 0),
    'arten', coalesce((select jsonb_object_agg(k.kind, k.n) from (
      select kind, count(*) as n from public.song_facts where question_id is not null group by kind) k), '{}'::jsonb));
end;
$function$;

-- -------------------------------------------------------------------------
-- Zeitleiste im Spiel
-- -------------------------------------------------------------------------

-- Die drei Songs mit Jahr, für Host und Mitspieler der Runde. Sie stehen nicht in
-- questions, weil sie dort Lösungen anderer Fragen verraten würden. Der gesuchte
-- Song kommt erst nach der Auflösung dazu. null = Frage ohne Zeitleiste.
create or replace function public.song_timeline(p_round_id uuid)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'public'
as $function$
declare
  v_round public.rounds;
begin
  select * into v_round from public.rounds where id = p_round_id;
  if not exists (select 1 from public.lobbies where id = v_round.lobby_id and host_user_id = auth.uid())
     and not exists (select 1 from public.players where lobby_id = v_round.lobby_id and user_id = auth.uid()) then
    raise exception 'Du bist nicht in dieser Lobby';
  end if;
  return (
    select case when v_round.revealed_at is null or m.id is null then f.content -> 'karten'
      else (select jsonb_agg(k order by (k ->> 'jahr')::int)
            from jsonb_array_elements(f.content -> 'karten' || jsonb_build_object(
              'title', m.title, 'artist', m.artist, 'jahr', m.release_year, 'neu', true)) k) end
    from public.song_facts f
    left join public.song_metadata m on m.id = f.song_id
    where f.question_id = v_round.question_id and f.kind = 'timeline');
end;
$function$;

-- -------------------------------------------------------------------------
-- Auflösung: wie in zitate, zusätzlich "info" (die ganze Zeitleiste)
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
    -- nach einer Änderung von Hand passt die Info nicht mehr, dann entfällt sie
    'info', (select f.content ->> 'info' from public.song_facts f
             where f.question_id = v_q.id and f.content -> 'options' ->> 0 = v_solution),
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

revoke execute on function public._song_facts_soll() from public, anon, authenticated;
revoke execute on function public.admin_build_song_facts(), public.song_timeline(uuid) from public, anon;
grant execute on function public.admin_build_song_facts(), public.song_timeline(uuid) to authenticated;

commit;
