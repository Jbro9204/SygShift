do $test$
declare
  payload jsonb;
begin
  foreach payload in array array[public.get_active_announcement_banner(), public.get_active_announcement_banners(),public.get_employee_action_center()] loop
    assert payload::text not like '%@example.com%';
    assert payload::text like '%Requests Center%';
  end loop;
  assert private.employee_notice_copy('We are migrating to a new application. There should had been an email from staff@example.com and help@example.com.')
    = 'We are moving to SygShift. Sign in using your welcome email. If it is missing, open Profile → Requests Center and ask for sign-in help.';
  assert private.employee_notice_copy('Use https://docs.example.com/alex@example.com at home.') = 'Use https://docs.example.com/alex@example.com at home.';
  assert private.employee_notice_copy('Email <mailto:x+y@example.com> or x.y@example.com.') = 'Email <Requests Center> or Requests Center.';
  assert not has_function_privilege('authenticated','private.employee_notice_copy(text)','execute');
  assert not has_function_privilege('anon','private.employee_notice_card(jsonb)','execute');
end;
$test$;
