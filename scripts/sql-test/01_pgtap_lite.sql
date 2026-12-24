-- Tiny subset of pgTAP (plan/ok/is/isnt/lives_ok/throws_ok/is_empty/finish) for the plain-Postgres runner.
create schema if not exists tap;
create table tap.results (n serial, ok boolean, description text, detail text);
grant usage on schema tap to public; grant all on all tables in schema tap to public; grant all on all sequences in schema tap to public;
create function public.plan(int) returns text language sql as $$ select '1..' || $1 $$;
create function public._tap(b boolean, d text, detail text default '') returns text language plpgsql security definer as $$
begin insert into tap.results (ok, description, detail) values (coalesce(b, false), d, detail);
return (case when coalesce(b,false) then 'ok' else 'not ok' end) || ' - ' || d || case when coalesce(b,false) then '' else ' ' || coalesce(detail,'') end; end $$;
create function public.ok(boolean, text) returns text language sql as $$ select public._tap($1, $2) $$;
create function public.is(anyelement, anyelement, text) returns text language sql as $$
  select public._tap($1 is not distinct from $2, $3, format('got %s expected %s', $1, $2)) $$;
create function public.isnt(anyelement, anyelement, text) returns text language sql as $$
  select public._tap($1 is distinct from $2, $3, format('got %s', $1)) $$;
create function public.lives_ok(text, text) returns text language plpgsql as $$
begin execute $1; return public._tap(true, $2);
exception when others then return public._tap(false, $2, sqlstate || ' ' || sqlerrm); end $$;
create function public.throws_ok(text, text, text, text) returns text language plpgsql as $$
begin execute $1; return public._tap(false, $4, 'no exception');
exception when others then
  return public._tap(sqlstate = $2 and ($3 is null or sqlerrm = $3), $4, sqlstate || ' ' || sqlerrm); end $$;
create function public.is_empty(text, text) returns text language plpgsql as $$
declare n int; begin execute 'select count(*) from (' || $1 || ') s' into n; return public._tap(n = 0, $2, n || ' rows');
exception when others then return public._tap(false, $2, sqlstate || ' ' || sqlerrm); end $$;
create function public.finish() returns setof text language sql as $$
  select format('# %s/%s passed', count(*) filter (where ok), count(*)) from tap.results $$;
grant execute on function public.plan(int), public._tap(boolean, text, text), public.ok(boolean, text),
  public.is(anyelement, anyelement, text), public.isnt(anyelement, anyelement, text), public.lives_ok(text, text),
  public.throws_ok(text, text, text, text), public.is_empty(text, text), public.finish() to public;
