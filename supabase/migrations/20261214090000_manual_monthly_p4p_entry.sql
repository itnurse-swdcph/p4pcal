-- Manual monthly P4P entry. Keeps legacy activity logs and closed snapshots untouched.
create table if not exists public.p4p_manual_monthly_inputs (
  id uuid primary key default gen_random_uuid(),
  month date not null,
  unit_id integer not null references public.units(id),
  staff_directory_id integer not null references public.staff_directory(source_row),
  work_days numeric(6,2) not null default 0 check (work_days >= 0),
  points numeric(12,2) not null default 0 check (points >= 0),
  entered_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(month, staff_directory_id)
);
create index if not exists p4p_manual_monthly_inputs_unit_month_idx
  on public.p4p_manual_monthly_inputs(unit_id, month);

alter table public.p4p_manual_monthly_inputs enable row level security;
drop policy if exists p4p_manual_inputs_select on public.p4p_manual_monthly_inputs;
create policy p4p_manual_inputs_select on public.p4p_manual_monthly_inputs
for select to authenticated
using (
  public.my_role() = 'admin'
  or (public.my_role() in ('head','group_head') and unit_id in (select public.my_units()))
);
drop policy if exists p4p_manual_inputs_insert on public.p4p_manual_monthly_inputs;
create policy p4p_manual_inputs_insert on public.p4p_manual_monthly_inputs
for insert to authenticated
with check (
  entered_by = auth.uid()
  and (public.my_role() = 'admin'
    or (public.my_role() in ('head','group_head') and unit_id in (select public.my_units())))
  and exists (
    select 1 from public.staff_directory d
    join public.units u on trim(u.name)=trim(d.unit_name)
    where d.source_row=staff_directory_id and u.id=unit_id and d.active
  )
);
drop policy if exists p4p_manual_inputs_update on public.p4p_manual_monthly_inputs;
create policy p4p_manual_inputs_update on public.p4p_manual_monthly_inputs
for update to authenticated
using (
  public.my_role() = 'admin'
  or (public.my_role() in ('head','group_head') and unit_id in (select public.my_units()))
)
with check (
  entered_by = auth.uid()
  and (public.my_role() = 'admin'
    or (public.my_role() in ('head','group_head') and unit_id in (select public.my_units())))
  and exists (
    select 1 from public.staff_directory d
    join public.units u on trim(u.name)=trim(d.unit_name)
    where d.source_row=staff_directory_id and u.id=unit_id and d.active
  )
);

create or replace function public.p4p_manual_inputs_touch_updated_at()
returns trigger language plpgsql set search_path=public as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists p4p_manual_inputs_touch_updated_at on public.p4p_manual_monthly_inputs;
create trigger p4p_manual_inputs_touch_updated_at
before update on public.p4p_manual_monthly_inputs
for each row execute function public.p4p_manual_inputs_touch_updated_at();

-- IMPORTANT: Do not replace the production p4p_calc source in this migration.
-- The manual input table is additive only. A separately reviewed calculation adapter
-- must be validated against the complete p4p_calc and p4p_alloc contracts before cutover.

grant select, insert, update on public.p4p_manual_monthly_inputs to authenticated;
