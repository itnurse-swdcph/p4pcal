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
      return { user: userData.user, authenticated }
    }
    const requireUnitAccess = async () => {
      if (!Number.isInteger(unitId) || unitId <= 0) throw new Error('กรุณาเลือกหน่วยงาน')
      if (String(body.pin || '') === unitPin) return null
      return await requireAdmin()
    }
    const getUnit = async () => {
      const { data, error } = await admin.from('units').select('id,name,parent_group').eq('id', unitId).maybeSingle()
      if (error || !data) throw new Error('ไม่พบหน่วยงานที่เลือก')
      return data
    }

    if (action === 'roster') {
      await requireUnitAccess()
      const unit = await getUnit()
      const month = String(body.month || '')
      if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('รูปแบบเดือนไม่ถูกต้อง')
      const monthDate = month + '-01'
      const [staff, positions, payGroups, setting, inputs, requests, closed, calc, submission] = await Promise.all([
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
        admin.from('p4p_month_submissions').select('id,status,submitted_at,review_note').eq('month', monthDate).eq('scope_type', 'unit').eq('unit_id', unitId).order('submitted_at', { ascending: false }).limit(1).maybeSingle(),
      ])
      for (const result of [staff, positions, payGroups, setting, inputs, requests, closed, calc, submission]) if (result.error) throw result.error
      const values = new Map((inputs.data || []).map((x: any) => [Number(x.staff_directory_id), x]))
      const payGroupIds = new Set((positions.data || []).filter((p: any) => (staff.data || []).some((x: any) => x.position === p.name)).map((p: any) => Number(p.pay_group)))
      return json({
        unit,
        staff: (staff.data || []).map((x: any) => ({ ...x, ...(values.get(Number(x.source_row)) || {}) })),
        positions: positions.data || [],
        pay_groups: payGroups.data || [],
        baht_per_point: setting.data?.baht_per_point || 0,
        requests: (requests.data || []).map((q: any) => {
          const person = (staff.data || []).find((item: any) => Number(item.source_row) === Number(q.staff_directory_id))
          return { ...q, staff_name: person ? `${person.prefix || ''}${person.first_name} ${person.last_name}` : 'ไม่พบรายชื่อ' }
        }),
        closed: Boolean(closed.data),
        submission: submission.data || null,
        calc_lines: (calc.data?.lines || []).filter((x: any) => Number(x.unit_id) === unitId),
        calc_groups: (calc.data?.groups || []).filter((x: any) => payGroupIds.has(Number(x.pay_group))),
      })
    }

    if (action === 'save_inputs') {
      await requireUnitAccess()
      const unit = await getUnit()
      const month = String(body.month || '')
      const entries = Array.isArray(body.entries) ? body.entries : []
      if (!/^\d{4}-\d{2}-01$/.test(month) || entries.length > 1000) throw new Error('ข้อมูลเดือนหรือจำนวนรายชื่อไม่ถูกต้อง')
      const { data: closedMonth, error: closedError } = await admin.from('p4p_closed_months').select('month').eq('month', month).maybeSingle()
      if (closedError) throw closedError
      if (closedMonth) throw new Error('งวดนี้ปิดแล้ว ไม่สามารถบันทึกได้')
      const { data: currentSubmission, error: submissionError } = await admin.from('p4p_month_submissions').select('status').eq('month', month).eq('scope_type', 'unit').eq('unit_id', unitId).order('submitted_at', { ascending: false }).limit(1).maybeSingle()
      if (submissionError) throw submissionError
      if (['submitted','resubmitted','reviewed'].includes(String(currentSubmission?.status || ''))) throw new Error('หน่วยงานส่งคะแนนแล้ว กรุณารอผู้ดูแลส่งกลับก่อนแก้ไข')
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

    if (action === 'submit_unit') {
      const actor = await requireUnitAccess()
      const unit = await getUnit()
      const month = String(body.month || '')
      if (!/^\d{4}-\d{2}-01$/.test(month)) throw new Error('รูปแบบเดือนไม่ถูกต้อง')
      const { data: closedMonth, error: closedError } = await admin.from('p4p_closed_months').select('month').eq('month', month).maybeSingle()
      if (closedError) throw closedError
      if (closedMonth) throw new Error('งวดนี้ปิดแล้ว')
      const [{ data: staff, error: staffError }, { data: inputs, error: inputsError }, { data: existing, error: existingError }] = await Promise.all([
        admin.from('staff_directory').select('source_row').eq('active', true).eq('unit_name', unit.name),
        admin.from('p4p_manual_monthly_inputs').select('staff_directory_id').eq('unit_id', unitId).eq('month', month),
        admin.from('p4p_month_submissions').select('id,status').eq('month', month).eq('scope_type', 'unit').eq('unit_id', unitId).order('submitted_at', { ascending: false }).limit(1).maybeSingle(),
      ])
      for (const result of [staffError, inputsError, existingError]) if (result) throw result
      const filled = new Set((inputs || []).map((x: any) => Number(x.staff_directory_id)))
      const missing = (staff || []).filter((x: any) => !filled.has(Number(x.source_row)))
      if (missing.length) throw new Error('กรุณาบันทึกวันทำการและคะแนนของบุคลากรให้ครบทุกคนก่อนส่ง')
      if (['submitted','resubmitted','reviewed'].includes(String(existing?.status || ''))) throw new Error('หน่วยงานส่งคะแนนแล้ว')
      const payload = {
        month, scope_type: 'unit', unit_id: unitId, group_name: unit.parent_group || '',
        status: existing?.status === 'returned' || existing?.status === 'reopened' ? 'resubmitted' : 'submitted', review_note: null,
        submitted_by: actor?.user?.id || null, submitted_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      }
      let result
      if (existing?.id) result = await admin.from('p4p_month_submissions').update(payload).eq('id', existing.id).select('id,status').single()
      else result = await admin.from('p4p_month_submissions').insert(payload).select('id,status').single()
      if (result.error) throw result.error
      return json({ success: true, submission: result.data })
    }

    if (action === 'add_person') {
      await requireUnitAccess()
      const unit = await getUnit()
      const personMonth = String(body.month || '')
      if (!/^\d{4}-\d{2}-01$/.test(personMonth)) throw new Error('รูปแบบเดือนไม่ถูกต้อง')
      const { data: activeSubmission, error: activeSubmissionError } = await admin.from('p4p_month_submissions').select('status').eq('month', personMonth).eq('scope_type', 'unit').eq('unit_id', unitId).order('submitted_at', { ascending: false }).limit(1).maybeSingle()
      if (activeSubmissionError) throw activeSubmissionError
      if (['submitted','resubmitted','reviewed'].includes(String(activeSubmission?.status || ''))) throw new Error('หน่วยงานส่งคะแนนแล้ว กรุณารอผู้ดูแลส่งกลับก่อนเพิ่มรายชื่อ')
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
      await requireUnitAccess()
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
      await requireUnitAccess()
      await getUnit()
      const month = String(body.month || '')
      if (!/^\d{4}-\d{2}-01$/.test(month)) throw new Error('รูปแบบเดือนไม่ถูกต้อง')
      const { data, error } = await admin.from('p4p_payment_memos').select('*')
        .eq('unit_id', unitId).eq('month', month).order('updated_at', { ascending: false })
      if (error) throw error
      return json({ memos: data || [] })
    }

    if (action === 'memo_signers') {
      await requireUnitAccess()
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
      await requireUnitAccess()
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

    if (action === 'admin_dashboard') {
      await requireAdmin()
      const month = String(body.month || '')
      if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('รูปแบบเดือนไม่ถูกต้อง')
      const monthDate = month + '-01'
      const [units, staff, submissions, requests, closed, calc] = await Promise.all([
        admin.from('units').select('id,name,parent_group').order('name'),
        admin.from('staff_directory').select('source_row,unit_name,prefix,first_name,last_name,position,active').eq('active', true),
        admin.from('p4p_month_submissions').select('id,unit_id,scope_type,status,submitted_at').eq('month', monthDate).eq('scope_type', 'unit').order('submitted_at', { ascending: false }),
        admin.from('p4p_ineligible_fund_requests').select('id,unit_id,staff_directory_id,requested_amount,approved_amount,reason,status,request_at').eq('month', monthDate).order('request_at', { ascending: false }),
        admin.from('p4p_closed_months').select('month,result,closed_at').eq('month', monthDate).maybeSingle(),
        admin.rpc('p4p_calc', { p_month: monthDate }),
      ])
      for (const result of [units, staff, submissions, requests, closed, calc]) if (result.error) throw result.error
      const latest = new Map<number, any>()
      for (const item of submissions.data || []) if (!latest.has(Number(item.unit_id))) latest.set(Number(item.unit_id), item)
      const staffById = new Map((staff.data || []).map((person: any) => [Number(person.source_row), person]))
      const unitById = new Map((units.data || []).map((item: any) => [Number(item.id), item]))
      return json({
        month: monthDate,
        closed: Boolean(closed.data),
        closed_at: closed.data?.closed_at || null,
        units: (units.data || []).map((item: any) => ({
          ...item,
          active_staff_count: (staff.data || []).filter((person: any) => person.unit_name === item.name).length,
          submission: latest.get(Number(item.id)) || null,
        })),
        requests: (requests.data || []).map((q: any) => {
          const person: any = staffById.get(Number(q.staff_directory_id))
          const unit: any = unitById.get(Number(q.unit_id))
          return { ...q, unit_name: unit?.name || '', staff_name: person ? `${person.prefix || ''}${person.first_name} ${person.last_name}` : 'ไม่พบรายชื่อ' }
        }),
        calculation: calc.data,
      })
    }

    if (action === 'admin_return_unit') {
      const { user } = await requireAdmin()
      const month = String(body.month || '')
      const id = Number(body.unit_id)
      const reason = String(body.reason || '').trim()
      if (!/^\d{4}-\d{2}-01$/.test(month) || !Number.isInteger(id) || id <= 0 || reason.length < 5)
        throw new Error('กรุณาเลือกหน่วยงานและระบุเหตุผลส่งกลับอย่างน้อย 5 ตัวอักษร')
      const { data: existing, error } = await admin.from('p4p_month_submissions').select('id,status').eq('month', month).eq('scope_type', 'unit').eq('unit_id', id).order('submitted_at', { ascending: false }).limit(1).maybeSingle()
      if (error) throw error
      if (!existing || !['submitted','resubmitted','reviewed'].includes(String(existing.status)))
        throw new Error('หน่วยงานนี้ยังไม่มีรายการส่งคะแนนที่ส่งกลับได้')
      const { error: updateError } = await admin.from('p4p_month_submissions').update({ status: 'returned', review_note: reason, updated_at: new Date().toISOString() }).eq('id', existing.id)
      if (updateError) throw updateError
      return json({ success: true, returned_by: user.id })
    }

    if (action === 'admin_review_fund_request') {
      const { user } = await requireAdmin()
      const id = String(body.request_id || '')
      const decision = String(body.decision || '')
      if (!id || !['approved','rejected'].includes(decision)) throw new Error('คำสั่งพิจารณาคำขอไม่ถูกต้อง')
      const { data: requestRow, error: requestError } = await admin.from('p4p_ineligible_fund_requests')
        .select('id,status,requested_amount').eq('id', id).maybeSingle()
      if (requestError || !requestRow) throw new Error('ไม่พบคำขอใช้เงิน')
      if (requestRow.status !== 'pending') throw new Error('คำขอนี้ได้รับการพิจารณาแล้ว')
      const approvedAmount = decision === 'approved' ? Number(body.approved_amount ?? requestRow.requested_amount) : null
      if (decision === 'approved' && (!Number.isFinite(approvedAmount) || approvedAmount <= 0 || approvedAmount > Number(requestRow.requested_amount)))
        throw new Error('ยอดอนุมัติต้องมากกว่า 0 และไม่เกินยอดที่ขอ')
      const { error } = await admin.from('p4p_ineligible_fund_requests').update({
        status: decision, approved_amount: approvedAmount, reviewed_by: user.id,
        reviewed_at: new Date().toISOString(), review_comment: String(body.comment || '').trim() || null,
      }).eq('id', id)
      if (error) throw error
      return json({ success: true })
    }

    if (action === 'admin_close_month') {
      const { authenticated } = await requireAdmin()
      const month = String(body.month || '')
      const note = String(body.note || '').trim()
      if (!/^\d{4}-\d{2}-01$/.test(month) || note.length < 5)
        throw new Error('กรุณาระบุเดือนและหมายเหตุการรับรองอย่างน้อย 5 ตัวอักษร')
      const [{ data: units, error: unitError }, { data: staff, error: staffError }, { data: submissions, error: submissionError }, { data: pending, error: requestError }, { data: savedInputs, error: inputError }] = await Promise.all([
        admin.from('units').select('id,name'),
        admin.from('staff_directory').select('source_row,unit_name').eq('active', true),
        admin.from('p4p_month_submissions').select('unit_id,status,submitted_at').eq('month', month).eq('scope_type', 'unit').order('submitted_at', { ascending: false }),
        admin.from('p4p_ineligible_fund_requests').select('id').eq('month', month).eq('status', 'pending'),
        admin.from('p4p_manual_monthly_inputs').select('staff_directory_id').eq('month', month),
      ])
      for (const error of [unitError, staffError, submissionError, requestError, inputError]) if (error) throw error
      const latest = new Map<number, any>()
      for (const row of submissions || []) if (!latest.has(Number(row.unit_id))) latest.set(Number(row.unit_id), row)
      const activeUnitNames = new Set((staff || []).map((row: any) => String(row.unit_name || '').trim()))
      const missing = (units || []).filter((item: any) => activeUnitNames.has(String(item.name).trim()) && !['submitted','resubmitted','reviewed'].includes(String(latest.get(Number(item.id))?.status || '')))
      if (missing.length) throw new Error('ยังมีหน่วยงานส่งคะแนนไม่ครบ ' + missing.length + ' หน่วยงาน')
      const savedIds = new Set((savedInputs || []).map((row: any) => Number(row.staff_directory_id)))
      const missingInputs = (staff || []).filter((row: any) => !savedIds.has(Number(row.source_row)))
      if (missingInputs.length) throw new Error('ยังมีบุคลากรที่ไม่ได้บันทึกคะแนนและวันทำการ ' + missingInputs.length + ' คน')
      if ((pending || []).length) throw new Error('ยังมีคำขอใช้เงินผู้ไม่มีสิทธิ์รอพิจารณา ' + pending.length + ' รายการ')
      const { data, error } = await authenticated.rpc('p4p_admin_close_month', { p_month: month, p_note: note })
      if (error) throw error
      return json({ success: true, calculation: data })
    }

    if (action === 'admin_update_pay_group') {
      await requireAdmin()
      const id = Number(body.id)
      const fields = ['guarantee','fixed_pay','full_amount','cap_mult'] as const
      const values: Record<string, number> = {}
      for (const field of fields) {
        if (body[field] === '' || body[field] === null || body[field] === undefined) throw new Error('กรุณากรอกค่าตั้งค่าให้ครบ')
        const value = Number(body[field])
        if (!Number.isFinite(value) || value < 0 || value > 100000000) throw new Error('ค่าตั้งค่ากลุ่มตำแหน่งไม่ถูกต้อง')
        values[field] = value
      }
      if (!Number.isInteger(id) || id <= 0) throw new Error('ไม่พบกลุ่มตำแหน่ง')
      const { error } = await admin.from('pay_groups').update(values).eq('id', id)
      if (error) throw error
      return json({ success: true })
    }

    if (action === 'admin_roster') {
      await requireAdmin()
      const [staff, unitRows, positions] = await Promise.all([
        admin.from('staff_directory').select('source_row,prefix,first_name,last_name,position,unit_name,active').order('first_name').order('last_name'),
        admin.from('units').select('id,name,parent_group').order('name'),
        admin.from('positions').select('name,pay_group,guarantee,rate').order('name'),
        admin.from('pay_groups').select('id,name,guarantee,fixed_pay,full_amount,cap_mult').order('id'),
      ])
      if (staff.error) throw staff.error
      if (unitRows.error) throw unitRows.error
      if (positions.error) throw positions.error
      if (payGroups.error) throw payGroups.error
      return json({ staff: staff.data || [], units: unitRows.data || [], positions: positions.data || [], pay_groups: payGroups.data || [] })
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
