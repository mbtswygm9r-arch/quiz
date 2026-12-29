-- Wiedereinstieg mit anderem Handy oder Browser, und Nachzügler
--
-- Bisher gehörte ein Platz fest zu dem Browser, der beigetreten ist. Akku leer, Seite erst in WhatsApp und
-- dann in Safari geöffnet, privates Fenster geschlossen: Der Platz samt Punkten war verloren. Jetzt kann man
-- ihn mit demselben Namen übernehmen (p_uebernehmen, die Seite fragt vorher nach).
-- Außerdem kann man in ein laufendes Quiz noch einsteigen, mit 0 Punkten. In der Zeitleiste geht das nicht,
-- dort gehört zu jedem Platz eine Startkarte.
--
-- Der neue Parameter hat einen Standardwert, die bisherigen Aufrufe laufen unverändert weiter.

begin;

drop function public.join_lobby(text, text);

create function public.join_lobby(p_code text, p_display_name text, p_uebernehmen boolean default false)
 returns table(lobby_id uuid, player_id uuid)
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_lobby public.lobbies;
  v_player_id uuid;
  v_name text := left(btrim(coalesce(p_display_name, '')), 30);
begin
  if auth.uid() is null then
    raise exception 'Nicht angemeldet';
  end if;
  if v_name = '' then
    raise exception 'Bitte Namen eingeben';
  end if;

  -- gesperrt, damit zwei gleichzeitige Beitritte nicht denselben Namen bekommen
  select * into v_lobby from public.lobbies where code = upper(btrim(p_code)) for update;
  if v_lobby.id is null then
    raise exception 'Lobby nicht gefunden';
  end if;

  select p.id into v_player_id from public.players p
  where p.lobby_id = v_lobby.id and p.user_id = auth.uid();

  if v_player_id is null then
    if v_lobby.status = 'finished' then
      raise exception 'Das Quiz ist schon vorbei';
    end if;
    select p.id into v_player_id from public.players p
    where p.lobby_id = v_lobby.id and public.name_key(p.display_name) = public.name_key(v_name);
    if v_player_id is not null then
      if not coalesce(p_uebernehmen, false) then
        raise exception 'Den Namen gibt es hier schon. Nimm bitte einen anderen.';
      end if;
      update public.players p set user_id = auth.uid() where p.id = v_player_id;
    elsif v_lobby.status <> 'waiting' and v_lobby.timeline_target is not null then
      raise exception 'Das Quiz läuft bereits';
    else
      insert into public.players (lobby_id, user_id, display_name)
      values (v_lobby.id, auth.uid(), v_name)
      returning id into v_player_id;
    end if;
  end if;

  return query select v_lobby.id, v_player_id;
end;
$function$;

revoke execute on function public.join_lobby(text, text, boolean) from public, anon;
grant execute on function public.join_lobby(text, text, boolean) to authenticated;

commit;
