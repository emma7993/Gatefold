-- Feedback and reports still save when email notification is unavailable.
begin;
select no_plan();
select has_trigger('public', 'beta_feedback', 'beta_feedback_notify', 'feedback trigger exists');
select has_trigger('public', 'reports', 'reports_notify', 'reports trigger exists');
select lives_ok($$ insert into public.beta_feedback (message, area) values ('Prueba de aviso', 'other') $$, 'feedback saves without pg_net/secret');
select is((select count(*)::int from public.beta_feedback where message = 'Prueba de aviso'), 1, 'row is there');
select * from finish();
rollback;
