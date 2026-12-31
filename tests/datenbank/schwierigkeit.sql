-- Daten: schwierigkeit
-- Schwierigkeit: Filter fürs Songraten in start_lobby
select set_config('request.jwt.claim.sub','aaaaaaaa-0000-0000-0000-000000000001',false);
do $$ declare l lobbies; r rounds; n int; lv int[]; begin
 perform create_lobby('AAAA1'); l:=start_lobby('AAAA1',null,null,'{"music_steps":50,"multiple_choice":2}',array[1,5]);
 assert l.question_count=10, 'Anzahl '||l.question_count;
 n:=1; loop select * into r from rounds where lobby_id=l.id and status='active'; r:=next_question(l.id,r.id); exit when r.id is null; n:=n+1; end loop;
 assert n=10,'gespielt '||n;
 select array_agg(distinct q.difficulty order by q.difficulty) into lv from rounds x join questions q on q.id=x.question_id where x.lobby_id=l.id and q.quiz_type='music_steps';
 assert lv='{1,5}', lv::text;
 perform create_lobby('AAAA2'); l:=start_lobby('AAAA2',null,null,'{"music_steps":50}'); assert l.question_count=25 and l.song_levels is null,'ohne Filter '||l.question_count;
 perform create_lobby('AAAA3'); l:=start_lobby('AAAA3',100,null); assert l.question_count=28,'alt '||l.question_count;
 perform create_lobby('AAAA4'); l:=start_lobby('AAAA4',100,null,null,array[2]); assert l.question_count=7,'ohne mix '||l.question_count;
 perform create_lobby('AAAA5');
 begin perform start_lobby('AAAA5',1,null,null,array[6]); assert false; exception when raise_exception then raise notice 'ok 6 abgelehnt'; end;
 begin perform start_lobby('AAAA5',1,null,null,array[]::int[]); assert false; exception when raise_exception then raise notice 'ok leer abgelehnt'; end;
 begin update questions set difficulty=9; assert false; exception when check_violation then raise notice 'ok Check'; end;
 raise notice 'SQL ALLES OK'; end $$;
