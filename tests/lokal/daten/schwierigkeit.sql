insert into questions(id,display_text,quiz_type,answer_mode,media_type,media_url,difficulty)
select ('10000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,'Song '||n,'music_steps','text','apple','/clip.wav',case when n<=20 then (n-1)%5+1 end from generate_series(1,25) n;
insert into question_answers(question_id,answer_text,artist) select id,'Mein Block','Sido' from questions where quiz_type='music_steps';
insert into questions(display_text,quiz_type,answer_mode) select 'T'||n,'multiple_choice','text' from generate_series(1,3) n;
