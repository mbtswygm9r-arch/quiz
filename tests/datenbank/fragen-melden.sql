-- Daten: spieldaten
-- Schlechte Fragen melden: einmal je Spieler, nur Admins sehen und löschen
begin;
do $$ declare l lobbies; r rounds; q uuid; j jsonb; begin
 perform set_config('request.jwt.claim.sub','aaaaaaaa-0000-0000-0000-000000000001',true);
 perform create_lobby('FFFF1'); perform join_lobby('FFFF1','Anna'); l:=start_lobby('FFFF1',null,null,'{"multiple_choice":1}');
 select * into r from rounds where lobby_id=l.id; q:=r.question_id;
 perform flag_question(r.id,true); perform flag_question(r.id,true);
 assert (select count(*) from question_flags)=1,'doppelt';
 perform flag_question(r.id,false); assert not exists(select 1 from question_flags),'zurück'; perform flag_question(r.id,true);
 begin perform admin_flagged_questions(); assert false; exception when raise_exception then null; end;
 begin perform admin_clear_flags(q); assert false; exception when raise_exception then null; end;
 begin perform admin_delete_question(q); assert false; exception when raise_exception then null; end;
 perform set_config('request.jwt.claim.sub','bbbbbbbb-0000-0000-0000-000000000002',true);
 begin perform flag_question(r.id,true); assert false; exception when raise_exception then assert sqlerrm like '%Lobby%'; end;
 perform set_config('request.jwt.claim.sub','99999999-0000-0000-0000-000000000009',true);
 j:=admin_flagged_questions(); assert j->0->>'flags'='1' and j->0->>'players'='1',j::text;
 begin perform admin_delete_question(q); assert false; exception when raise_exception then assert sqlerrm like '%laufenden%',sqlerrm; end;
 update lobbies set status='finished' where id=l.id;
 perform submit_answer(r.id,null) where false;
 perform admin_delete_question(q);
 assert not exists(select 1 from questions where id=q) and not exists(select 1 from question_flags) and not exists(select 1 from rounds where question_id=q);
 raise notice 'SQL MELDEN OK'; end $$;
insert into question_flags values((select id from questions limit 1),'cccccccc-0000-0000-0000-000000000003',now());
select set_config('request.jwt.claim.sub','bbbbbbbb-0000-0000-0000-000000000002',true) \gset
set local role authenticated;
do $$ begin
 assert (select count(*) from question_flags)=0,'fremde Meldungen sind sichtbar';
 begin insert into question_flags values(gen_random_uuid(),gen_random_uuid(),now()); raise exception 'OFFEN';
 exception when insufficient_privilege then null; end;
end $$;
rollback;
