insert into auth.users values('99999999-0000-0000-0000-000000000009','admin@test',now(),false);
insert into public.admins values('admin@test') on conflict do nothing;
do $$ begin perform set_config('request.jwt.claim.sub','99999999-0000-0000-0000-000000000009',false);
perform admin_save_quote(null,'Testzeile Nummer '||n||' steht hier und reimt sich nicht',array['Kool Savas','Savas'],array['Sido','Bushido','Azad'],'Testsong '||n) from generate_series(1,3) n; end $$;
insert into questions(display_text,quiz_type,answer_mode) values('MC?','multiple_choice','choice');
insert into question_options(question_id,option_text,is_correct,sort_order) select id,o,o='Ja',0 from questions,unnest(array['Ja','Nein']) o where quiz_type='multiple_choice';
