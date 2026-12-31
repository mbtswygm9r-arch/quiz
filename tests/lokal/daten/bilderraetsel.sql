insert into questions(id,display_text,quiz_type,answer_mode,image_url) select ('00000000-0000-0000-0000-00000000000'||n)::uuid,'Welches Album ist das?','image','choice','/assets/bilder/raum.webp?n='||n||'#pixel' from generate_series(1,2) n;
insert into question_options(question_id,option_text,is_correct,sort_order) select id,o,o like 'Ja%',k from questions,unnest(array['Beispielkünstler – Ein ziemlich langer Albumtitel mit vielen Wörtern','Ja, dieses – Album','Dritter – Album','Vierter & Fünfter – Noch ein Album']) with ordinality x(o,k);

insert into questions(display_text,quiz_type,answer_mode) values('MC?','multiple_choice','choice'),('Z','quote','text');
