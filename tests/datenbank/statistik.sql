-- Statistik und Bestenliste über zwei Spiele
insert into auth.users values('99999999-0000-0000-0000-000000000009','admin@test',now(),false);
insert into public.admins values('admin@test') on conflict do nothing;
do $$
declare h uuid:=gen_random_uuid(); u uuid[]:=array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid()]; l lobbies; r rounds; p uuid[]; q uuid[]; j jsonb; i int; n int;
 procedure_dummy int;
begin
 for i in 1..4 loop insert into questions(display_text,quiz_type,answer_mode) values('F'||i,case when i<3 then 'multiple_choice' else 'song_facts' end,'choice'); end loop;
 insert into question_options(question_id,option_text,is_correct,sort_order) select id,o,o='Ja',0 from questions,unnest(array['Ja','Nein']) o;
 for n in 1..3 loop -- Spiel 1 echt, 2 mit Test-Name, 3 echt andere Schreibweise
  perform set_config('request.jwt.claim.sub',h::text,true);
  l:=create_lobby('AAAA'||n);
  perform set_config('request.jwt.claim.sub',u[1]::text,true); perform join_lobby(l.code,case n when 3 then ' fLO ' else 'Flo' end);
  perform set_config('request.jwt.claim.sub',u[2]::text,true); perform join_lobby(l.code,case n when 2 then 'Test Ben' else 'Testo' end);
  perform set_config('request.jwt.claim.sub',u[3]::text,true);
  begin perform join_lobby(l.code,'flo  '); raise exception 'DOPPELT ERLAUBT'; exception when others then assert sqlerrm like 'Den Namen%', sqlerrm; end;
  perform set_config('request.jwt.claim.sub',h::text,true);
  l:=start_lobby(l.code,4,40);
  for i in 1..4 loop
   select * into r from rounds where lobby_id=l.id and status='active';
   update rounds set started_at=now()+make_interval(secs=>i), ends_at=now()+make_interval(secs=>40-i) where id=r.id; -- Antwort nach i Sekunden
   perform set_config('request.jwt.claim.sub',u[1]::text,true);
   perform submit_answer(r.id,(select id from question_options where question_id=r.question_id and is_correct=(i<>2)));
   if i=2 then perform set_config('request.jwt.claim.sub',u[2]::text,true); perform submit_answer(r.id,(select id from question_options where question_id=r.question_id and is_correct)); end if;
   perform set_config('request.jwt.claim.sub',h::text,true);
   perform reveal_round(r.id); perform next_question(l.id,r.id);
  end loop;
  update game_results set finished_at=now()+make_interval(mins=>n) where lobby_id=l.id;
  j:=game_stats(l.id); raise notice '% %',n,j;
  assert (j->>'counted')::bool=(n<>2);
  assert (j#>>'{players,0,correct}')='3' and (j#>>'{players,0,streak}')='2' and (j#>>'{players,0,fastest_s}')::numeric=1 , 'stat';
  assert (j#>>'{players,1,correct}')='1' and (j#>>'{players,1,fastest_s}')::numeric=2;
 end loop;
 j:=leaderboard(); raise notice 'board %',j;
 assert j#>>'{players,0,name}'='fLO' and j#>>'{players,0,wins}'='2' and j#>>'{games}'='2';
 begin perform admin_games(); raise exception 'OFFEN'; exception when others then assert sqlerrm='Nur für Admins'; end;
 perform set_config('request.jwt.claim.sub','99999999-0000-0000-0000-000000000009',true);
 begin perform admin_rename_player('flo','testo'); raise exception 'MERGE'; exception when others then assert sqlerrm like 'Beide%'; end;
 perform admin_rename_player('FLO','Florian'); assert leaderboard()#>>'{players,0,name}'='Florian';
 -- alte Runden loeschen aendert nichts
 delete from rounds; assert leaderboard()#>>'{players,0,wins}'='2';
 perform admin_delete_game((admin_games()#>>'{0,lobby_id}')::uuid); assert leaderboard()->>'games'='1';
 raise notice 'ALLES OK';
end $$;
