-- Errores automáticos: se agrupan por huella y solo se guarda una fila por error.
begin;
select no_plan();
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'equipo@example.com'),
  ('00000000-0000-0000-0000-0000000000f2', 'lector@example.com');
update public.profiles set role = 'staff' where id = '00000000-0000-0000-0000-0000000000e1';

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', true);
select lives_ok($$ select public.log_app_error('TypeError: x is undefined', E'TypeError\n at foo (a.js:1:2)', '/album/1', 'web', '0.1.0') $$, 'user logs an error');
select lives_ok($$ select public.log_app_error('TypeError: x is undefined', E'TypeError\n at foo (a.js:1:2)', '/album/2', 'web', '0.1.0') $$, 'same error again');
select lives_ok($$ select public.log_app_error('RangeError: otra cosa', null, '/', 'web', '0.1.0') $$, 'a different error');
select throws_ok($$ insert into public.app_errors (fingerprint, message) values ('x', 'y') $$, '42501', null, 'cannot write the table directly');
select is((select count(*)::int from public.app_errors), 0, 'regular users cannot read errors');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', true);
select is((select count(*)::int from public.app_errors), 2, 'team sees two distinct errors');
select is((select occurrences from public.app_errors where message like 'TypeError%'), 2, 'repeats are counted, not duplicated');
select is((select screen from public.app_errors where message like 'TypeError%'), '/album/2', 'keeps the latest screen');

set local role anon;
select set_config('request.jwt.claim.sub', '', true);
select throws_ok($$ select public.log_app_error('spam') $$, '42501', null, 'logged-out visitors cannot log');

select * from finish();
rollback;
