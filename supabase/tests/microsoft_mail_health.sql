-- Disposable fixture. Do not load mailbox identities or protected values.
create table public.sygilant_mail_connections(provider text,status text,action_required_code text,revoked_at timestamptz);
insert into public.sygilant_mail_connections values
('microsoft','active',null,null),('microsoft','action_required','microsoft_reauthentication_required',null),
('microsoft','action_required','other',null),('microsoft','unknown',null,null),
('microsoft','active',null,now()),('other','active',null,null);
do $mail$
declare actor uuid:=private.current_employee_id(); claims jsonb:=auth.jwt();
begin
  assert not has_function_privilege('anon','public.get_microsoft_mail_health()','execute');
  assert has_function_privilege('authenticated','public.get_microsoft_mail_health()','execute');
  assert not has_table_privilege('authenticated','public.sygilant_mail_connections','select');
  begin
    perform public.get_microsoft_mail_health();
    raise exception 'Admin read counts without maintenance permission';
  exception when insufficient_privilege then null; end;
  insert into public.permission_catalog(code) values('admin.maintenance.manage');
  insert into public.access_role_permissions(role_id,permission_code)
    select id,'admin.maintenance.manage' from public.access_roles where code='system_admin';
  assert public.get_microsoft_mail_health() = '{"active":1,"actionRequired":2,"reauthorizationRequired":1,"other":1}'::jsonb;
  perform set_config('request.jwt.claims',jsonb_set(claims,'{aal}','"aal1"')::text,true);
  begin
    perform public.get_microsoft_mail_health();
    raise exception 'Unverified admin read connection counts';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',claims::text,true);
  update public.employees set role='guard' where id=actor;
  begin
    perform public.get_microsoft_mail_health();
    raise exception 'Guard read connection counts';
  exception when insufficient_privilege then null; end;
  update public.employees set role='admin' where id=actor;
end
$mail$;
