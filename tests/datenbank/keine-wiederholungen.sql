-- Daten: spieldaten
-- Keine Wiederholungen: 6 Zitate, je Spiel 2: nach drei Spielen muss jedes genau einmal dran gewesen sein
do $$ declare l lobbies; k int; i int; r rounds; begin
for k in 1..6 loop
 perform set_config('request.jwt.claim.sub','99999999-0000-0000-0000-00000000000a',true);
 l:=create_lobby('WD'||k||'AA'); perform join_lobby(l.code,'Test A'); l:=start_lobby(l.code,2,20,'{"quote":2,"multiple_choice":3}');
 loop select * into r from rounds where lobby_id=l.id and status='active'; exit when r.id is null; perform next_question(l.id,r.id); end loop;
 assert (select count(*) from rounds where lobby_id=l.id)=5,'Anzahl';
 if k%3=0 then assert (select min(c)=k/3 and max(c)=k/3 and count(*)=6 from (select count(*) c from rounds x1 join questions q on q.id=x1.question_id where quiz_type='quote' group by q.id) x),'Wiederholung in Spiel '||k; end if;
end loop; raise notice 'keinwdh ok'; end $$;
