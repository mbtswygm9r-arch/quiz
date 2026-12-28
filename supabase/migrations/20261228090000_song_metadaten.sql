-- Metadaten zu Songs: Album, Erscheinungsjahr, Label, Beliebtheit, Streams ...
--
-- Eigene Tabelle statt Spalten in questions: questions ist für Spieler lesbar,
-- und Titel oder Album würden dort die Lösung verraten. Nur Admins haben Zugriff.
-- Die Zeile bleibt erhalten, wenn die Frage gelöscht wird (question_id wird dann
-- leer), damit andere Quizze die Daten weiter nutzen können.

begin;

create table public.song_metadata (
  id uuid primary key default gen_random_uuid(),
  question_id uuid unique references public.questions(id) on delete set null,
  title text not null,
  artist text not null,
  featured text[] not null default '{}',
  album text,
  album_type text,                    -- album, single, ep, compile
  release_date date,                  -- früheste gefundene Fassung
  release_year smallint check (release_year between 1950 and 2100),
  label text,
  genres text[] not null default '{}',
  duration_s smallint,
  explicit boolean,
  isrc text,                          -- weltweite Kennung der Aufnahme
  cover_url text,
  deezer_track_id bigint,
  deezer_rank int,                    -- aktuelle Beliebtheit, 0 bis 1 Mio.
  deezer_artist_fans int,
  spotify_track_id text,
  spotify_streams bigint,             -- Streams insgesamt am Tag streams_as_of
  spotify_streams_daily int,
  streams_as_of date,
  needs_review boolean not null default false, -- Treffer oder Jahr unsicher
  updated_at timestamptz not null default now()
);

create index song_metadata_year_idx on public.song_metadata (release_year);

alter table public.song_metadata enable row level security;

create policy "Nur Admins lesen und schreiben Song-Metadaten" on public.song_metadata
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

revoke all on public.song_metadata from anon;
grant select, insert, update, delete on public.song_metadata to authenticated;

commit;
