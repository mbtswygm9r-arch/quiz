-- Was Supabase mitbringt und die Migrationen voraussetzen: Rollen, Anmeldung, Dateispeicher, Echtzeit
do $$ declare rolle text; begin
 foreach rolle in array array['anon','authenticated','service_role'] loop
  if not exists(select 1 from pg_roles where rolname=rolle) then execute format('create role %I nologin',rolle); end if;
 end loop;
end $$;
create schema auth; create schema storage; create schema extensions;
grant usage on schema auth,extensions,storage,public to anon,authenticated;
create table auth.users(id uuid primary key default gen_random_uuid(),email text,email_confirmed_at timestamptz,is_anonymous boolean default false);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text); alter table storage.objects enable row level security;
create publication supabase_realtime;
alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;
