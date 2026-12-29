insert into questions(id,display_text,quiz_type,answer_mode,media_type,media_url,image_url) values
('00000000-0000-0000-0000-000000000001','Song raten','music_steps','text','apple','/clip.wav',null),
('00000000-0000-0000-0000-000000000002','MC?','multiple_choice','choice',null,null,null),
('00000000-0000-0000-0000-000000000003','Freitext?','multiple_choice','text',null,null,null),
('00000000-0000-0000-0000-000000000004','Bild?','image','text','image',null,'/favicon.svg'),
('00000000-0000-0000-0000-000000000005','Musik?','music','choice','apple','/clip.wav',null);
insert into question_options(question_id,option_text,is_correct,sort_order) select q::uuid,o,o='Ja',case o when 'Ja' then 0 else 1 end from unnest(array['00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000005']) q, unnest(array['Ja','Nein']) o;
insert into question_answers(question_id,answer_text) select ('00000000-0000-0000-0000-00000000000'||n)::uuid,'Bushido' from unnest(array[1,3,4]) n;
