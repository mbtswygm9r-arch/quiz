-- Spieler können schlechte Fragen melden, Admins prüfen und löschen sie
--
-- Baut auf 20261228100000_zitate.sql auf (muss vorher laufen).
--
-- Eine Meldung pro Person und Frage. Spieler sehen nur ihre eigenen Meldungen,
-- geschrieben wird nur über flag_question().

begin;

create table public.question_flags (
  question_id uuid not null references public.questions(id) on delete cascade,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (question_id, user_id)
);

alter table public.question_flags enable row level security;

create policy "Spieler sehen eigene Meldungen" on public.question_flags
  for select to authenticated using (user_id = auth.uid());

revoke all on public.question_flags from anon, authenticated;
grant select on public.question_flags to authenticated;

-- Melden (p_on true) oder zurücknehmen (false), nur für Mitspieler der Runde
create or replace function public.flag_question(p_round_id uuid, p_on boolean)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_question_id uuid;
begin
  select r.question_id into v_question_id
  from public.rounds r
  join public.players p on p.lobby_id = r.lobby_id and p.user_id = auth.uid()
  where r.id = p_round_id
  limit 1;
  if v_question_id is null then
    raise exception 'Du bist nicht in dieser Lobby';
  end if;

  if p_on then
    insert into public.question_flags (question_id, user_id)
    values (v_question_id, auth.uid())
    on conflict do nothing;
  else
    delete from public.question_flags
    where question_id = v_question_id and user_id = auth.uid();
  end if;
end;
$function$;

-- Gemeldete Fragen mit Zahl der Meldungen und Zahl der Spieler, die sie hatten.
-- Bewusst ohne Fragetext: das Backoffice zeigt ihn erst auf Klick.
create or replace function public.admin_flagged_questions()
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
    select jsonb_agg(jsonb_build_object(
      'question_id', f.question_id,
      'flags', f.flags,
      'players', (select count(distinct p.user_id)
                  from public.rounds r
                  join public.players p on p.lobby_id = r.lobby_id
                  where r.question_id = f.question_id)
    ) order by f.flags desc, f.last_at desc)
    from (
      select question_id, count(*) as flags, max(created_at) as last_at
      from public.question_flags
      group by question_id
    ) f
  ), '[]'::jsonb);
end;
$function$;

-- Frage ist in Ordnung: Meldungen verwerfen
create or replace function public.admin_clear_flags(p_question_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if not public.is_admin() then
    raise exception 'Nur für Admins';
  end if;
  delete from public.question_flags where question_id = p_question_id;
end;
$function$;

-- Frage samt ihren alten Runden löschen. Bisher ging das nur bei nie gespielten
-- Fragen. Die Punktestände der Spieler bleiben, sie stehen in players.score.
create or replace function public.admin_delete_question(p_question_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if not public.is_admin() then
    raise exception 'Nur für Admins';
  end if;
  -- abgebrochene Spiele bleiben auf "running", deshalb zählt nur die letzte Stunde
  if exists (
    select 1
    from public.rounds r
    join public.lobbies l on l.id = r.lobby_id
    where r.question_id = p_question_id
      and l.status = 'running'
      and exists (select 1 from public.rounds n
                  where n.lobby_id = l.id and n.started_at > now() - interval '1 hour')
  ) then
    raise exception 'Die Frage kommt in einem laufenden Spiel vor. Bitte erst das Spiel beenden.';
  end if;

  delete from public.rounds where question_id = p_question_id;
  delete from public.questions where id = p_question_id;
end;
$function$;

revoke execute on function
  public.flag_question(uuid, boolean),
  public.admin_flagged_questions(),
  public.admin_clear_flags(uuid),
  public.admin_delete_question(uuid)
from public, anon;
grant execute on function
  public.flag_question(uuid, boolean),
  public.admin_flagged_questions(),
  public.admin_clear_flags(uuid),
  public.admin_delete_question(uuid)
to authenticated;

commit;
