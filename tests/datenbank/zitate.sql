-- Daten: zitate
-- Rapzitate: speichern, drei Stufen, Lösung bleibt verborgen, Punkte
do $$ declare l lobbies; r rounds; n int; o jsonb; o3 jsonb; w uuid; k uuid; q uuid; begin
 perform set_config('request.jwt.claim.sub','99999999-0000-0000-0000-000000000009',true);
 select id into q from questions where quiz_type='quote' limit 1;
 begin perform admin_save_quote(null,'testzeile nummer 1 steht hier und reimt sich nicht!',array['A'],array['B','C','D']); assert false; exception when raise_exception then assert sqlerrm like '%schon%',sqlerrm; end;
 begin perform admin_save_quote(null,'neu',array['A'],array['a','C','D']); assert false; exception when raise_exception then assert sqlerrm like '%verschieden%',sqlerrm; end;
 begin perform admin_save_quote(null,'neu',array['A'],array['B','C']); assert false; exception when raise_exception then assert sqlerrm like '%drei%',sqlerrm; end;
 perform admin_save_quote(q,'geändert',array['Azad'],array['Sido','Bushido','Curse'],'S');
 assert (select string_agg(option_text||is_correct,',' order by sort_order) from question_options where question_id=q)='Azadtrue,Sidofalse,Bushidofalse,Cursefalse','update';
 assert (select count(*) from question_options where question_id=q)=4;
 perform admin_save_quote(q,'geändert',array['Kool Savas','Savas'],array['Sido','Bushido','Azad'],'S');
 perform set_config('request.jwt.claim.sub','aaaaaaaa-0000-0000-0000-000000000001',true);
 begin perform admin_save_quote(null,'x',array['A'],array['B','C','D']); assert false; exception when raise_exception then assert sqlerrm like '%Admins%'; end;
 perform create_lobby('ZZZZ1'); perform join_lobby('ZZZZ1','Anna'); l:=start_lobby('ZZZZ1',null,null,'{"quote":3}');
 assert l.question_count=3; select * into r from rounds where lobby_id=l.id;
 assert r.step_count=3 and round(extract(epoch from r.ends_at-r.started_at))=40;
 assert quote_options(r.id)='[]','Stufe 1 leer';
 select id into k from question_options where question_id=r.question_id and is_correct;
 begin perform submit_answer(r.id,k); assert false; exception when raise_exception then null; end;
 perform submit_text_answer(r.id,'Curse');
 r:=next_step(r.id); assert round(extract(epoch from r.ends_at-now()))=20;
 begin perform submit_text_answer(r.id,'Savas'); assert false; exception when raise_exception then null; end;
 o:=quote_options(r.id); assert jsonb_array_length(o)=4; assert o::text not like '%correct%';
 select id into w from question_options where question_id=r.question_id and option_text='Sido'; perform submit_answer(r.id,w);
 r:=next_step(r.id); assert round(extract(epoch from r.ends_at-now()))=15;
 o3:=quote_options(r.id); assert jsonb_array_length(o3)=2 and o3::text like '%Kool Savas%' and o3::text not like '%Sido"%' , o3::text;
 begin perform submit_answer(r.id,w); assert false; exception when raise_exception then null; end;
 perform submit_answer(r.id,k); r:=reveal_round(r.id);
 assert (round_results(r.id)->>'solution') like 'Kool Savas – %', round_results(r.id)::text;
 assert (select score from players where lobby_id=l.id)=5,'5 Punkte';
 raise notice 'SQL ALLES OK'; end $$;
set role authenticated;
do $$ begin assert (select count(*) from question_options)=2,'nur die Optionen der Textfrage sind sichtbar'; end $$;
