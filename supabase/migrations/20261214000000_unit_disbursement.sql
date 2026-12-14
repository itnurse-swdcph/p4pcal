-- Unit PIN disbursement feeds explicit monthly inputs through the existing
-- allocator, caps, pool sharing, closed-month snapshots, and finance calculations.
alter table public.p4p_ineligible_fund_requests alter column request_by drop not null;
alter table public.p4p_payment_memos alter column created_by drop not null;

CREATE OR REPLACE FUNCTION public.p4p_calc(p_month date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
 SET statement_timeout TO '30s'
AS $function$
declare
  m date := date_trunc('month', p_month)::date;
  prev date := (date_trunc('month', p_month) - interval '1 month')::date;
  g public.pay_groups;
  res jsonb;
  groups jsonb := '[]'::jsonb;
  lines jsonb := '[]'::jsonb;
  persons jsonb;
  cx numeric;
  stored jsonb;
  pend int;
  calendar_work_days numeric := 0;
begin
  if not coalesce(public.my_role() in ('committee','admin','head'), false)
     and coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' then
    raise exception 'ไม่มีสิทธิ์ดูผลการคำนวณ';
  end if;

  select result into stored from public.p4p_closed_months where month = m;
  if stored is not null and coalesce(current_setting('p4p.force_recalculate', true), 'off') <> 'on' then
    res := public.p4p_report_lines_internal(m);
    if public.my_role() = 'head' then
      return stored || jsonb_build_object(
        'closed', true,
        'groups', '[]'::jsonb,
        'lines', (select coalesce(jsonb_agg(x.value), '[]'::jsonb)
          from jsonb_array_elements(coalesce(res->'lines','[]'::jsonb)) x
          where coalesce((x.value->>'unit_id')::integer,-1) in (select public.my_units()))
      );
    end if;
    return stored || jsonb_build_object(
      'closed', true,
      'groups', coalesce(res->'groups',stored->'groups'),
      'lines', coalesce(res->'lines',stored->'lines')
    );
  end if;

  select count(*)::numeric
    into calendar_work_days
  from generate_series(m, (m + interval '1 month - 1 day')::date, interval '1 day') as day_series(day_date)
  left join public.p4p_calendar_overrides o on o.calendar_date = day_series.day_date
  where coalesce(o.is_working_day, extract(isodow from day_series.day_date) between 1 and 5);


  -- Build the expensive monthly v_logs result once and reuse it for every pay group/person.

  create temporary table p4p_calc_month_activity on commit drop as
  with activity as (
    select person_id,
      case when m = DATE '2026-10-01' and person_id = 'da0b6342-b0ef-4436-a073-3e252cd70b28'::uuid
        then coalesce(sum(points) filter (where status = 'approved'), 0)::numeric
        else coalesce(sum(counted_points) filter (where status = 'approved'), 0)::numeric end as pts,
      count(distinct (work_date, shift)) filter (where status = 'approved')::numeric as approved_days,
      count(*) filter (where status = 'pending')::integer as pending_count
    from public.v_logs where month = m group by person_id
  )
  select p.id as person_id, d.source_row as staff_directory_id,
    case when mi.staff_directory_id is not null then mi.points else coalesce(a.pts, 0) end::numeric as pts,
    case when mi.staff_directory_id is not null then mi.work_days else coalesce(a.approved_days, 0) end::numeric as approved_days,
    case when mi.staff_directory_id is not null then 0 else coalesce(a.pending_count, 0) end::integer as pending_count
  from public.staff_directory d
  join public.positions pos on pos.name = d.position
  left join public.units u on trim(u.name) = trim(d.unit_name)
  left join lateral (
    select pp.id
    from public.people pp
    where pp.staff_directory_id = d.source_row
       or (pp.staff_directory_id is null and pp.unit_id = u.id
           and pp.name = trim(d.prefix) || trim(d.first_name) || ' ' || trim(d.last_name))
    order by (pp.staff_directory_id = d.source_row) desc nulls last
    limit 1
  ) p on true
  left join activity a on a.person_id = p.id
  left join public.p4p_manual_monthly_inputs mi
    on mi.month = m and mi.unit_id = u.id and mi.staff_directory_id = d.source_row
  where d.active and d.source_row <> 2;
  create index on p4p_calc_month_activity (person_id);
  create index on p4p_calc_month_activity (staff_directory_id);
  analyze p4p_calc_month_activity;

  for g in select * from public.pay_groups order by id loop

    cx := 0;
    select coalesce(extra,0) into cx
    from public.p4p_carry where pay_group = g.id and month = prev;

    select coalesce(jsonb_agg(jsonb_build_object(
      'id', coalesce(p.id::text, 'dir:' || d.source_row::text),
      'eligible', (coalesce(e.eligible, true) and coalesce(wd.work_days, 0) >= 1 and coalesce(ma.pts, 0) > 0),
      'work_days', coalesce(wd.work_days, 0),
      'eligibility_reason', case
        when not coalesce(e.eligible, true) then coalesce(nullif(e.note,''), 'กำหนดไม่มีสิทธิ์โดยผู้ดูแลระบบ')
        when coalesce(wd.work_days, 0) >= 1 and coalesce(ma.pts, 0) > 0 then 'ผ่านเกณฑ์: มีกิจกรรมที่รับรองแล้วอย่างน้อย 1 วัน'
        when coalesce(ma.pts, 0) <= 0 then 'ไม่ผ่านเกณฑ์: คะแนนรวมเท่ากับ 0'
        else 'ไม่ผ่านเกณฑ์: ยังไม่มีกิจกรรมที่รับรอง'
      end,
      'quality_pass', true,
      'points', coalesce(ma.pts, 0),
      'guarantee', case
        when m = DATE '2026-10-01' and d.unit_name = 'งานการพยาบาลไตเทียม' and g.id = 1
          then (g.guarantee + 10) - (case
            when coalesce(d.org_role, '') ilike '%หัวหน้ากลุ่มงาน%' or d.position = 'หัวหน้ากลุ่มงานการพยาบาล' then 240
            when coalesce(d.org_role, '') ilike '%หัวหน้างาน%' or d.position = 'หัวหน้าหอผู้ป่วย/หัวหน้างาน' then 120
            else 0 end)
        when coalesce(d.org_role, '') ilike '%หัวหน้ากลุ่มงาน%' or d.position = 'หัวหน้ากลุ่มงานการพยาบาล' then g.guarantee - 240
        when coalesce(d.org_role, '') ilike '%หัวหน้างาน%' or d.position = 'หัวหน้าหอผู้ป่วย/หัวหน้างาน' then g.guarantee - 120
        else g.guarantee end,
      'pool_excess_cap', case
        when m = DATE '2026-10-01' and d.unit_name = 'งานการพยาบาลไตเทียม' and g.id = 1 then 10
        else null end,
      'cap', case
        when m = DATE '2026-10-01'
          and d.unit_name in (
            'งานการพยาบาลไตเทียม'
          )
          and coalesce(d.position, '') ilike '%พยาบาล%'
          then 1600 - (case
            when coalesce(d.org_role, '') ilike '%หัวหน้ากลุ่มงาน%' or d.position = 'หัวหน้ากลุ่มงานการพยาบาล' then 240
            when coalesce(d.org_role, '') ilike '%หัวหน้างาน%' or d.position = 'หัวหน้าหอผู้ป่วย/หัวหน้างาน' then 120
            else 0 end)
        
        when m = DATE '2026-10-01' then (g.guarantee + 10) - (case
          when coalesce(d.org_role, '') ilike '%หัวหน้ากลุ่มงาน%' or d.position = 'หัวหน้ากลุ่มงานการพยาบาล' then 240
          when coalesce(d.org_role, '') ilike '%หัวหน้างาน%' or d.position = 'หัวหน้าหอผู้ป่วย/หัวหน้างาน' then 120
          else 0 end)
        else (g.guarantee * g.cap_mult) - (case
          when coalesce(d.org_role, '') ilike '%หัวหน้ากลุ่มงาน%' or d.position = 'หัวหน้ากลุ่มงานการพยาบาล' then 240
          when coalesce(d.org_role, '') ilike '%หัวหน้างาน%' or d.position = 'หัวหน้าหอผู้ป่วย/หัวหน้างาน' then 120
          else 0 end)
      end
    ) order by d.first_name, d.last_name), '[]'::jsonb)
    into persons
    from public.staff_directory d
    join public.positions pos on pos.name = d.position
    left join public.units u on trim(u.name) = trim(d.unit_name)
    left join lateral (
      select pp.*
      from public.people pp
      where pp.staff_directory_id = d.source_row
         or (pp.staff_directory_id is null and pp.unit_id = u.id
             and pp.name = trim(d.prefix) || trim(d.first_name) || ' ' || trim(d.last_name))
      order by (pp.staff_directory_id = d.source_row) desc nulls last
      limit 1
    ) p on true
    left join public.person_eligibility e on e.person_id = p.id and e.month = m
    left join pg_temp.p4p_calc_month_activity ma on ma.staff_directory_id = d.source_row or ma.person_id = p.id
    left join lateral (
      select least(
        calendar_work_days,
        greatest(0, coalesce(ma.approved_days, 0))
      )::numeric as work_days
    ) wd on true
    where d.active and pos.pay_group = g.id and d.source_row <> 2;

    res := public.p4p_alloc(g, persons, cx, 0, m);
    groups := groups || jsonb_build_array((res - 'lines') || jsonb_build_object(
      'pay_group', g.id, 'name', g.name, 'guarantee', g.guarantee, 'full_amount', g.full_amount,
      'carry_extra_in', cx, 'carry_quality_in', 0
    ));
    lines := lines || (res->'lines');
  end loop;

  select coalesce(jsonb_agg(l.v || jsonb_build_object(
    'name', coalesce(p.name, trim(d.prefix) || trim(d.first_name) || ' ' || trim(d.last_name)),
    'position', coalesce(p.position, d.position),
    'unit_id', coalesce(p.unit_id, u.id),
    'unit_name', u.name,
    'pay_group', pos.pay_group,
    'staff_directory_id', d.source_row,
    'other_notes', coalesce(notes.other_notes, '')
  ) order by pos.pay_group, u.name, coalesce(p.name, d.first_name)), '[]'::jsonb)
  into lines
  from jsonb_array_elements(lines) l(v)
  left join public.people p on p.id::text = l.v->>'id'
  left join public.staff_directory d on
    (l.v->>'id') = 'dir:' || d.source_row::text
    or p.staff_directory_id = d.source_row
    or (p.staff_directory_id is null and trim(d.prefix) || trim(d.first_name) || ' ' || trim(d.last_name) = p.name
        and trim(d.unit_name) = (select uu.name from public.units uu where uu.id = p.unit_id))
  left join public.units u on u.id = coalesce(p.unit_id, (select uu.id from public.units uu where trim(uu.name) = trim(d.unit_name) limit 1))
  left join public.positions pos on pos.name = coalesce(p.position, d.position)
  left join lateral (
    select coalesce(
      (select nullif(ml.other_notes, '') from public.p4p_monthly_leave ml
       where ml.staff_directory_id = d.source_row and ml.month = m limit 1),
      (select nullif(gml.other_notes, '') from public.p4p_group_monthly_leave gml
       where gml.staff_directory_id = d.source_row and gml.group_name = d.nursing_group and gml.month = m limit 1),
      ''
    ) as other_notes
  ) notes on true;


  -- October 2569: dialysis uses the normal group common pool for the first
  -- 10 points above its 1,210 threshold; only remaining excess points share
  -- the approved unit-request fund. Other units keep their existing behavior.
  with base as (
    select t.v, t.ord,
      coalesce((t.v->>'eligible')::boolean,false) as eligible,
      coalesce((t.v->>'unit_id')::integer,-1)=13
        and coalesce((t.v->>'pay_group')::integer,-1)=1
        and m=DATE '2026-10-01' as dialysis_special,
      greatest(0,coalesce((t.v->>'counted')::numeric,0)-coalesce((t.v->>'guarantee')::numeric,0)) as own_excess,
      greatest(0,coalesce((t.v->>'counted')::numeric,0)-coalesce((t.v->>'guarantee')::numeric,0)-10) as dialysis_unit_points,
      coalesce((
        select sum(least(r.approved_total,r.available_amount))
        from (
          select q.staff_directory_id, sum(q.approved_amount)::numeric as approved_total,
            max(coalesce((source.v->>'ineligible_amount')::numeric,0))::numeric as available_amount
          from public.p4p_ineligible_fund_requests q
          join jsonb_array_elements(lines) as source(v)
            on (source.v->>'staff_directory_id')::integer=q.staff_directory_id
           and (source.v->>'unit_id')::integer=q.unit_id
           and source.v->>'pay_group'=t.v->>'pay_group'
           and coalesce((source.v->>'eligible')::boolean,false)=false
          where q.month=m and q.unit_id=(t.v->>'unit_id')::integer and q.status='approved'
          group by q.staff_directory_id
        ) r
      ),0)::numeric as approved_total,
      coalesce((select sum(greatest(0,coalesce((z->>'counted')::numeric,0)-coalesce((z->>'guarantee')::numeric,0)))
        from jsonb_array_elements(lines) z
        where coalesce((z->>'eligible')::boolean,false)
          and (z->>'unit_id')::integer=(t.v->>'unit_id')::integer
          and z->>'pay_group'=t.v->>'pay_group'),0)::numeric as unit_excess,
      coalesce((select sum(greatest(0,coalesce((z->>'counted')::numeric,0)-coalesce((z->>'guarantee')::numeric,0)-10))
        from jsonb_array_elements(lines) z
        where coalesce((z->>'eligible')::boolean,false)
          and (z->>'unit_id')::integer=13 and z->>'pay_group'='1'),0)::numeric as dialysis_unit_weight,
      coalesce((select sum(least(q.approved_amount,coalesce((z->>'ineligible_amount')::numeric,0)))
        from public.p4p_ineligible_fund_requests q
        join jsonb_array_elements(lines) z
          on (z->>'staff_directory_id')::integer=q.staff_directory_id
         and (z->>'unit_id')::integer=q.unit_id
         and z->>'pay_group'='1'
         and coalesce((z->>'eligible')::boolean,false)=false
        where q.month=m and q.unit_id=13 and q.status='approved'),0)::numeric as dialysis_unit_pool
    from jsonb_array_elements(lines) with ordinality as t(v,ord)
  ), shares as (
    select *,
      case
        when eligible and dialysis_special and dialysis_unit_points>0 and dialysis_unit_weight>0
          then trunc(dialysis_unit_points * (dialysis_unit_pool / dialysis_unit_weight), 2)
        when eligible and not dialysis_special and own_excess>0 and unit_excess>0 and approved_total>0
          then trunc(own_excess * trunc(approved_total / nullif(unit_excess,0), 2), 2)
        else 0
      end as fund_share
    from base
  )
  select coalesce(jsonb_agg(v || jsonb_build_object(
    'tier1_extra', trunc(coalesce((v->>'extra')::numeric,0),2),
    'tier2_extra', fund_share,
    'unit_fund_extra', fund_share,
    'extra', trunc(coalesce((v->>'extra')::numeric,0) + fund_share,2),
    'total', trunc(coalesce((v->>'total')::numeric,0) + fund_share,2)
  ) order by ord), '[]'::jsonb)
  into lines
  from shares;

  select coalesce(sum(pending_count), 0)::integer into pend from pg_temp.p4p_calc_month_activity;
  
  if public.my_role() = 'head' then
    return jsonb_build_object('month', m, 'closed', false, 'groups', '[]'::jsonb, 'lines', (select coalesce(jsonb_agg(x.value), '[]'::jsonb) from jsonb_array_elements(lines) x where coalesce((x.value->>'unit_id')::integer, -1) in (select public.my_units())), 'warnings', jsonb_build_object('quality_missing_units', '[]'::jsonb, 'pending_rows', pend));
  end if;
  return jsonb_build_object('month', m, 'closed', false, 'groups', groups, 'lines', lines,
    'warnings', jsonb_build_object('quality_missing_units', '[]'::jsonb, 'pending_rows', pend,
      'prev_closed', exists(select 1 from public.p4p_closed_months where month = prev),
      'any_closed', exists(select 1 from public.p4p_closed_months)));
end
$function$

