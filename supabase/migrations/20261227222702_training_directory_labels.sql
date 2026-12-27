begin;

-- Keep the directory's own permission check, removal filter, ordering and ACL.
-- Invite-only delegates use this reader directly, without the Sygilant wrapper.
do $directory$
declare
  reader regprocedure := 'public.get_admin_user_directory()'::regprocedure;
  definition text := pg_get_functiondef(reader);
  anchor constant text := 'jsonb_agg(private.admin_user_record(employee.id) order by';
begin
  if not exists (
       select from pg_proc where oid = reader and prosecdef
       and md5(replace(prosrc, E'\r\n', E'\n')) = '5516538c16559932b0987d7c6d18f72d'
     )
     or cardinality(string_to_array(definition, anchor)) is distinct from 2
     or position('isTraining' in definition) > 0 then
    raise exception 'Unexpected admin directory definition; review training labels before applying.';
  end if;

  execute replace(definition, anchor, $row$jsonb_agg(
    private.admin_user_record(employee.id) || jsonb_build_object(
      'isTraining', exists (
        select 1 from private.training_accounts training where training.employee_id = employee.id
      )
    ) order by$row$);
end
$directory$;

commit;
