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

-- Route p4p_calc through the manual monthly totals instead of v_logs.
-- p4p_alloc and all downstream caps, guarantees, pool allocation and money rules remain unchanged.
do $migration$
declare
  v_def text;
  v_old text := $old$
  create temporary table p4p_calc_month_activity on commit drop as
  select person_id,
         case when m = DATE '2026-10-01' and person_id = 'da0b6342-b0ef-4436-a073-3e252cd70b28'::uuid then coalesce(sum(points) filter (where status = 'approved'), 0)::numeric else coalesce(sum(counted_points) filter (where status = 'approved'), 0)::numeric end as pts,
         count(distinct (work_date, shift)) filter (where status = 'approved')::numeric as approved_days,
         count(*) filter (where status = 'pending')::integer as pending_count
  from public.v_logs
  where month = m
  group by person_id;
  create index on p4p_calc_month_activity (person_id);
  analyze p4p_calc_month_activity;
$old$;
  v_new text := $new$
  create temporary table p4p_calc_month_activity on commit drop as
  select p.id as person_id,
         d.source_row as staff_directory_id,
         coalesce(i.points, 0)::numeric as pts,
         coalesce(i.work_days, 0)::numeric as approved_days,
         0::integer as pending_count
  from public.staff_directory d
  join public.positions pos on pos.name=d.position
  left join public.units u on trim(u.name)=trim(d.unit_name)
  left join lateral (
    select pp.id from public.people pp
    where pp.staff_directory_id=d.source_row
       or (pp.staff_directory_id is null and pp.unit_id=u.id
           and pp.name=trim(d.prefix)||trim(d.first_name)||' '||trim(d.last_name))
    order by (pp.staff_directory_id=d.source_row) desc nulls last
    limit 1
  ) p on true
  left join public.p4p_manual_monthly_inputs i
    on i.staff_directory_id=d.source_row and i.month=m and i.unit_id=u.id
  where d.active and d.source_row<>2;
  create index on p4p_calc_month_activity (person_id);
  create index on p4p_calc_month_activity (staff_directory_id);
  analyze p4p_calc_month_activity;
$new$;
begin
  v_def := pg_get_functiondef('public.p4p_calc(date)'::regprocedure);
  if position(v_old in v_def)=0 then
    raise exception 'ไม่พบส่วนอ่าน v_logs ใน p4p_calc ตามที่คาดไว้ จึงยกเลิก migration เพื่อป้องกันการแก้สูตรผิดพลาด';
  end if;
  v_def := replace(v_def, v_old, v_new);
  if position('ma.staff_directory_id = d.source_row' in v_def)=0 then
    v_def := replace(v_def,
      'left join pg_temp.p4p_calc_month_activity ma on ma.person_id = p.id',
      'left join pg_temp.p4p_calc_month_activity ma on ma.person_id = p.id or ma.staff_directory_id = d.source_row');
  end if;
  if position('ma.staff_directory_id = d.source_row' in v_def)=0 then
    raise exception 'ไม่สามารถปรับการเชื่อมโยงข้อมูลบุคลากรได้ จึงยกเลิก migration';
  end if;
  execute v_def;
end
$migration$;

grant select, insert, update on public.p4p_manual_monthly_inputs to authenticated;
