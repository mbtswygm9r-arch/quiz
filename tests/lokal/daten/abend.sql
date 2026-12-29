\ir spieldaten.sql
update questions set display_text='Welches Album ist das?',image_url='/assets/bilder/raum.webp?n='||left(id::text,4)||'#pixel' where quiz_type='image';
-- erfundene Songs, aus denen das Songwissen entsteht
insert into song_metadata(title,artist,featured,album,album_type,release_year,deezer_rank)
select 'Songtitel '||a||j||t, n||case when t=2 then ' & Gast '||a||j else '' end, case when t=2 then array['Gast '||a||j] else '{}' end, (array['Erstes','Zweites','Drittes','Viertes'])[j]||' Album von '||n,'album',1996+3*j+a%2,500000
from (values(1,'MC Beispiel'),(2,'Testo'),(3,'Reimprobe'),(4,'Musterflow'),(5,'Die Platzhalter')) v(a,n), generate_series(1,4) j, generate_series(1,2) t;
do $$ begin perform set_config('request.jwt.claim.sub','99999999-0000-0000-0000-000000000009',false);perform admin_build_song_facts(); end $$;
