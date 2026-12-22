-- Functions use the server-only service_role key. Grant the minimum required table access explicitly.
grant usage on schema public to service_role;
grant select, insert, update, delete on table
  public.profiles,
  public.approval_logs,
  public.operation_logs,
  public.task_summaries
to service_role;
