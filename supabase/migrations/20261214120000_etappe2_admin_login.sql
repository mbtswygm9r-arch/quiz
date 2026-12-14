-- Etappe 2: Admin-Login
--
-- Fragen, Antwortoptionen und Medien sind nur noch für Admins schreibbar.
-- Admin ist, wer mit einer bestätigten E-Mail-Adresse angemeldet ist, die in
-- public.admins steht. Anonyme Nutzer (Host, Spieler) dürfen weiterhin alles
-- lesen, aber nichts mehr ändern.
--
-- Flos Konto entsteht beim ersten Login-Link (admin.html, "Login-Link per Mail");
-- danach lässt sich dort ein Passwort setzen. Admin-Adresse steht unten.

create table if not exists public.admins (
  email text primary key check (email = lower(email)),
  created_at timestamptz not null default now()
);

alter table public.admins enable row level security;
-- keine Policies: nur über is_admin() bzw. Service-Rolle/Konsole erreichbar

create or replace function public.is_admin()
 returns boolean
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select exists (
    select 1
    from auth.users u
    join public.admins a on a.email = lower(u.email)
    where u.id = auth.uid()
      and coalesce(u.is_anonymous, false) = false
      and u.email_confirmed_at is not null
  );
$function$;

revoke execute on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- questions
drop policy if exists "Admins können Fragen verwalten" on public.questions;
drop policy if exists "Authenticated können Fragen verwalten" on public.questions;
create policy "Nur Admins schreiben Fragen" on public.questions
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- question_options
drop policy if exists "Admins können Optionen verwalten" on public.question_options;
drop policy if exists "Authenticated können Optionen verwalten" on public.question_options;
create policy "Nur Admins schreiben Optionen" on public.question_options
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- question_media (bisher ohne Schreib-Policy)
create policy "Nur Admins schreiben Medien" on public.question_media
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Flos Admin-Adresse (kleingeschrieben)
insert into public.admins (email) values ('floschndr@gmail.com')
on conflict do nothing;
