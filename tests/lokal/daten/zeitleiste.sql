-- erfundene Songs für den Modus Zeitleiste, damit Bilder nichts verraten
insert into questions(id,display_text,quiz_type,answer_mode,media_type,media_url,difficulty) select ('00000000-0000-0000-0001-'||lpad(n::text,12,'0'))::uuid,'Wie heißt dieser Song?','music_steps','text','apple','/clip.wav',1+n%5 from generate_series(1,150) n;
insert into song_metadata(question_id,title,artist,album,album_type,release_year) select ('00000000-0000-0000-0001-'||lpad(n::text,12,'0'))::uuid,case when n%9=0 then 'Beispielsong mit einem ziemlich langen Titel '||n else 'Beispielsong '||n end,case when n%7=0 then 'Beispielkünstler '||n||' & Noch Jemand' else 'Künstler '||n end,'Album '||n,'album',1992+(n*7)%34 from generate_series(1,150) n;
insert into questions(display_text,quiz_type,answer_mode) values('MC?','multiple_choice','choice');
insert into question_options(question_id,option_text,is_correct,sort_order) select id,o,o='Ja',0 from questions,unnest(array['Ja','Nein']) o where display_text='MC?';
