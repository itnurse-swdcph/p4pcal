import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  try {
    const url = Deno.env.get('SUPABASE_URL')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
    const admin = createClient(url, serviceKey, { auth: { persistSession: false } })
    const body = await req.json()
    const action = String(body.action || '')
    const unitId = Number(body.unit_id || 0)
    const unitPin = Deno.env.get('P4P_UNIT_PIN') || '1234'
    const requirePin = () => {
      if (String(body.pin || '') !== unitPin) throw new Error('รหัสผ่านหน่วยงานไม่ถูกต้อง')
      if (!Number.isInteger(unitId) || unitId <= 0) throw new Error('กรุณาเลือกหน่วยงาน')
    }
    const getUnit = async () => {
      const { data, error } = await admin.from('units').select('id,name,parent_group').eq('id', unitId).maybeSingle()
      if (error || !data) throw new Error('ไม่พบหน่วยงานที่เลือก')
      return data
    }

    if (action === 'roster') {
      requirePin()
      const unit = await getUnit()
      const month = String(body.month || '')
      if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('รูปแบบเดือนไม่ถูกต้อง')
      const monthDate = month + '-01'
      const [staff, positions, payGroups, setting, inputs, requests, closed, calc] = await Promise.all([
        admin.from('staff_directory').select('source_row,prefix,first_name,last_name,position,org_role,staff_group,staff_type,unit_name,nursing_group,active')
          .eq('active', true).eq('unit_name', unit.name).order('first_name').order('last_name'),
        admin.from('positions').select('name,grp,rate,guarantee,pay_group,selectable').order('name'),
        admin.from('pay_groups').select('id,name,full_amount,fixed_pay,guarantee,cap_mult').order('id'),
        admin.from('unit_settings').select('baht_per_point').eq('unit_id', unitId).eq('month', monthDate).maybeSingle(),
        admin.from('p4p_manual_monthly_inputs').select('staff_directory_id,work_days,points').eq('unit_id', unitId).eq('month', monthDate),
        admin.from('p4p_ineligible_fund_requests').select('id,staff_directory_id,requested_amount,approved_amount,reason,status,request_at')
          .eq('unit_id', unitId).eq('month', monthDate).order('request_at', { ascending: false }),
        admin.from('p4p_closed_months').select('month').eq('month', monthDate).maybeSingle(),
        admin.rpc('p4p_calc', { p_month: monthDate }),
      ])
      for (const result of [staff, positions, payGroups, setting, inputs, requests, closed, calc]) if (result.error) throw result.error
      const values = new Map((inputs.data || []).map((x: any) => [Number(x.staff_directory_id), x]))
      const payGroupIds = new Set((positions.data || []).filter((p: any) => (staff.data || []).some((x: any) => x.position === p.name)).map((p: any) => Number(p.pay_group)))
      return json({
        unit,
        staff: (staff.data || []).map((x: any) => ({ ...x, ...(values.get(Number(x.source_row)) || {}) })),
        positions: positions.data || [],
        pay_groups: payGroups.data || [],
        baht_per_point: setting.data?.baht_per_point || 0,
        requests: (requests.data || []).map((q: any) => ({ ...q, staff_name: (staff.data || []).find((person: any) => Number(person.source_row) === Number(q.staff_directory_id)) ? ((staff.data || []).find((person: any) => Number(person.source_row) === Number(q.staff_directory_id)).prefix || '') + (staff.data || []).find((person: any) => Number(person.source_row) === Number(q.staff_directory_id)).first_name + ' ' + (staff.data || []).find((person: any) => Number(person.source_row) === Number(q.staff_directory_id)).last_name : 'ไม่พบรายชื่อ' })),
        closed: Boolean(closed.data),
        calc_lines: (calc.data?.lines || []).filter((x: any) => Number(x.unit_id) === unitId),
        calc_groups: (calc.data?.groups || []).filter((x: any) => payGroupIds.has(Number(x.pay_group))),
      })
    }

    if (action === 'save_inputs') {
      requirePin()
      const unit = await getUnit()
      const month = String(body.month || '')
      const entries = Array.isArray(body.entries) ? body.entries : []
      if (!/^\d{4}-\d{2}-01$/.test(month) || entries.length > 1000) throw new Error('ข้อมูลเดือนหรือจำนวนรายชื่อไม่ถูกต้อง')
      const ids = [...new Set(entries.map((x: any) => Number(x.staff_directory_id)))]
      const { data: allowed, error: allowError } = await admin.from('staff_directory').select('source_row')
        .eq('active', true).eq('unit_name', unit.name).in('source_row', ids)
      if (allowError) throw allowError
      const allowIds = new Set((allowed || []).map((x: any) => Number(x.source_row)))
      if (ids.some((id: number) => !allowIds.has(id))) throw new Error('มีรายชื่อที่อยู่นอกหน่วยงานนี้')
      const payload = entries.map((x: any) => {
        const workDays = Number(x.work_days)
        const points = Number(x.points)
        if (!Number.isFinite(workDays) || workDays < 0 || workDays > 31 || !Number.isFinite(points) || points < 0 || points > 1000000)
          throw new Error('วันทำการหรือแต้มต้องเป็นตัวเลขตั้งแต่ศูนย์ขึ้นไป')
        return { month, unit_id: unitId, staff_directory_id: Number(x.staff_directory_id), work_days: workDays, points }
      })
      if (payload.length) {
        const { error } = await admin.from('p4p_manual_monthly_inputs').upsert(payload, { onConflict: 'month,staff_directory_id' })
        if (error) throw error
      }
      return json({ success: true, saved: payload.length })
    }

    if (action === 'add_person') {
      requirePin()
      const unit = await getUnit()
      const p = body.person || {}
      const prefix = String(p.prefix || '').trim()
      const firstName = String(p.first_name || '').trim()
      const lastName = String(p.last_name || '').trim()
      const position = String(p.position || '').trim()
      const staffType = String(p.staff_type || '').trim()
      if (!prefix || !firstName || !lastName || !position || !staffType) throw new Error('กรุณากรอกคำนำหน้า ชื่อ นามสกุล ตำแหน่ง และประเภทบุคลากร')
      const { data: pos, error: positionError } = await admin.from('positions').select('pay_group').eq('name', position).maybeSingle()
      if (positionError || !pos) throw new Error('ไม่พบตำแหน่งในฐานข้อมูล')
      const { data: pg, error: groupError } = await admin.from('pay_groups').select('name').eq('id', pos.pay_group).maybeSingle()
      if (groupError || !pg) throw new Error('ไม่พบกลุ่มค่าตอบแทนของตำแหน่งนี้')
      const payload = {
        prefix, first_name: firstName, last_name: lastName, position,
        org_role: 'เจ้าหน้าที่', staff_group: pg.name, staff_type: staffType,
        unit_name: unit.name, nursing_group: unit.parent_group || '',
        extra_unit_names: null, extra_nursing_group_names: null, active: true,
      }
      const { data, error } = await admin.from('staff_directory').insert(payload).select('source_row').single()
      if (error) throw error
      return json({ success: true, source_row: data.source_row })
    }

    if (action === 'fund_request') {
      requirePin()
      const unit = await getUnit()
      const staffId = Number(body.staff_directory_id)
      const amount = Number(body.amount)
      const reason = String(body.reason || '').trim()
      const month = String(body.month || '')
      if (!/^\d{4}-\d{2}-01$/.test(month) || !Number.isInteger(staffId) || amount <= 0 || !Number.isFinite(amount) || !reason)
        throw new Error('กรุณาระบุเดือน บุคลากร จำนวนเงิน และเหตุผล')
      const { data: staff, error: staffError } = await admin.from('staff_directory').select('source_row')
        .eq('source_row', staffId).eq('unit_name', unit.name).eq('active', true).maybeSingle()
      if (staffError || !staff) throw new Error('บุคลากรไม่ได้อยู่ในหน่วยงานนี้')
      const { data: closedMonth, error: closedError } = await admin.from('p4p_closed_months').select('month').eq('month', month).maybeSingle()
      if (closedError) throw closedError
      if (closedMonth) throw new Error('งวดนี้ปิดแล้ว ไม่สามารถส่งคำขอได้')
      const { data: calculation, error: calcError } = await admin.rpc('p4p_calc', { p_month: month })
      if (calcError) throw calcError
      const line = (calculation?.lines || []).find((x: any) => Number(x.staff_directory_id) === staffId && Number(x.unit_id) === unitId && !x.eligible)
      const available = Number(line?.ineligible_amount || 0)
      if (!line || available <= 0) throw new Error('ไม่พบยอดเงินของผู้ไม่มีสิทธิ์ในเดือนนี้')
      const { data: reservedRows, error: reservedError } = await admin.from('p4p_ineligible_fund_requests')
        .select('requested_amount,approved_amount,status').eq('month', month).eq('staff_directory_id', staffId)
      if (reservedError) throw reservedError
      const reserved = (reservedRows || []).reduce((sum: number, r: any) => sum + (r.status === 'approved' ? Number(r.approved_amount || 0) : r.status === 'pending' ? Number(r.requested_amount || 0) : 0), 0)
      if (Math.round(amount * 100) > Math.round(Math.max(0, available - reserved) * 100)) throw new Error('จำนวนเงินที่ขอเกินยอดคงเหลือ ' + available.toLocaleString('th-TH', { minimumFractionDigits: 2 }) + ' บาท')
      const { data, error } = await admin.from('p4p_ineligible_fund_requests').insert({
        month, unit_id: unitId, staff_directory_id: staffId, requested_amount: amount,
        reason, status: 'pending', request_by: null,
      }).select('id').single()
      if (error) throw error
      return json({ success: true, id: data.id })
    }

    if (action === 'memo_history') {
      requirePin()
      await getUnit()
      const month = String(body.month || '')
      if (!/^\\d{4}-\\d{2}-01$/.test(month)) throw new Error('รูปแบบเดือนไม่ถูกต้อง')
      const { data, error } = await admin.from('p4p_payment_memos').select('*')
        .eq('unit_id', unitId).eq('month', month).order('updated_at', { ascending: false })
      if (error) throw error
      return json({ memos: data || [] })
    }

    if (action === 'memo_signers') {
      requirePin()
      const unit = await getUnit()
      const [unitStaff, groupStaff] = await Promise.all([
        admin.from('staff_directory').select('prefix,first_name,last_name,position,org_role,unit_name,nursing_group,extra_unit_names,extra_nursing_group_names')
          .eq('active', true).eq('unit_name', unit.name),
        admin.from('staff_directory').select('prefix,first_name,last_name,position,org_role,unit_name,nursing_group,extra_unit_names,extra_nursing_group_names')
          .eq('active', true).eq('nursing_group', unit.parent_group || ''),
      ])
      if (unitStaff.error) throw unitStaff.error
      if (groupStaff.error) throw groupStaff.error
      const signers = [...(unitStaff.data || []), ...(groupStaff.data || [])]
      const unique = new Map(signers.map((x: any) => [String(x.prefix || '') + x.first_name + '|' + x.last_name, x]))
      return json({ signers: [...unique.values()].filter((x: any) => /หัวหน้างาน|หัวหน้ากลุ่มงาน|หัวหน้าพยาบาล|ภารกิจด้านการพยาบาล/.test(String(x.org_role || ''))) })
    }

    if (action === 'save_memo') {
      requirePin()
      const unit = await getUnit()
      const m = body.memo || {}
      const month = String(body.month || '')
      if (!/^\d{4}-\d{2}-01$/.test(month)) throw new Error('รูปแบบเดือนไม่ถูกต้อง')
      const payload = {
        unit_name: unit.name, group_name: unit.parent_group || '', unit_id: unitId, month,
        doc_no: String(m.doc_no || '') || null, memo_date: String(m.memo_date || '') || null,
        amount: Number(m.amount || 0), title: String(m.title || 'ขออนุมัติเบิกจ่ายเงินค่าตอบแทนตามผลการปฏิบัติงาน (ฉ.12)'),
        payload: m.payload && typeof m.payload === 'object' ? m.payload : { bodyText: String(m.body || '') },
      }
      const memoId = String(body.id || m.id || '')
      if (memoId) {
        const { data, error } = await admin.from('p4p_payment_memos').update({ ...payload, updated_by: null, updated_at: new Date().toISOString(), revision: undefined })
          .eq('id', memoId).eq('unit_id', unitId).select('id').single()
        if (error) throw error
        return json({ success: true, id: data.id })
      }
      const { data, error } = await admin.from('p4p_payment_memos').insert({ ...payload, created_by: null, updated_by: null }).select('id').single()
      if (error) throw error
      return json({ success: true, id: data.id })
    }

    const requireAdmin = async () => {
      const authHeader = req.headers.get('Authorization') || ''
      const authenticated = createClient(url, anonKey, {
        global: { headers: { Authorization: authHeader } },
        auth: { persistSession: false },
      })
      const { data: userData, error: userError } = await authenticated.auth.getUser()
      if (userError || !userData.user) throw new Error('กรุณาเข้าสู่ระบบผู้ดูแล')
      const { data: profile, error: profileError } = await authenticated.from('profiles')
        .select('role').eq('user_id', userData.user.id).maybeSingle()
      if (profileError || profile?.role !== 'admin') throw new Error('บัญชีนี้ไม่มีสิทธิ์ผู้ดูแลระบบ')
      return userData.user
    }

    if (action === 'admin_roster') {
      await requireAdmin()
      const [staff, unitRows, positions] = await Promise.all([
        admin.from('staff_directory').select('source_row,prefix,first_name,last_name,position,unit_name,active').order('first_name').order('last_name'),
        admin.from('units').select('id,name,parent_group').order('name'),
        admin.from('positions').select('name,pay_group,guarantee,rate').order('name'),
      ])
      if (staff.error) throw staff.error
      if (unitRows.error) throw unitRows.error
      if (positions.error) throw positions.error
      return json({ staff: staff.data || [], units: unitRows.data || [], positions: positions.data || [] })
    }

    if (action === 'admin_update_staff') {
      await requireAdmin()
      const sourceRow = Number(body.source_row)
      const unitName = String(body.unit_name || '').trim()
      const positionName = String(body.position || '').trim()
      const { data: unit, error: unitError } = await admin.from('units').select('name,parent_group').eq('name', unitName).maybeSingle()
      if (unitError || !unit) throw new Error('ไม่พบหน่วยงาน')
      const { data: position, error: positionError } = await admin.from('positions').select('pay_group').eq('name', positionName).maybeSingle()
      if (positionError || !position) throw new Error('ไม่พบตำแหน่ง')
      const { data: group, error: groupError } = await admin.from('pay_groups').select('name').eq('id', position.pay_group).maybeSingle()
      if (groupError || !group) throw new Error('ไม่พบกลุ่มค่าตอบแทน')
      const { error } = await admin.from('staff_directory').update({
        unit_name: unit.name, nursing_group: unit.parent_group || '',
        position: positionName, staff_group: group.name, active: Boolean(body.active),
      }).eq('source_row', sourceRow)
      if (error) throw error
      return json({ success: true })
    }

    if (action === 'admin_update_unit') {
      await requireAdmin()
      const id = Number(body.unit_id)
      const name = String(body.name || '').trim()
      const parent = String(body.parent_group || '').trim()
      if (!Number.isInteger(id) || id <= 0 || !name || !parent) throw new Error('กรุณากรอกชื่อหน่วยงานและกลุ่มงาน')
      const { data: current, error: currentError } = await admin.from('units').select('name').eq('id', id).maybeSingle()
      if (currentError || !current) throw new Error('ไม่พบหน่วยงาน')
      const { error } = await admin.from('units').update({ name, parent_group: parent }).eq('id', id)
      if (error) throw error
      const { error: staffError } = await admin.from('staff_directory').update({ unit_name: name, nursing_group: parent }).eq('unit_name', current.name)
      if (staffError) throw staffError
      return json({ success: true })
    }

    if (action === 'admin_add_unit') {
      await requireAdmin()
      const name = String(body.name || '').trim()
      const parent = String(body.parent_group || '').trim()
      if (!name || !parent) throw new Error('กรุณากรอกชื่อหน่วยงานและกลุ่มงาน')
      const { data, error } = await admin.from('units').insert({ name, parent_group: parent }).select('id').single()
      if (error) throw error
      return json({ success: true, id: data.id })
    }
    return json({ error: 'ไม่รู้จักคำสั่งที่ร้องขอ' }, 400)
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'เกิดข้อผิดพลาดในระบบ' }, 400)
  }
})
