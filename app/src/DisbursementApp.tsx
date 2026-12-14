import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Building2, ClipboardList, Printer, Wallet, Users, LogOut, Save, Plus, FileText, Shield } from 'lucide-react'
import PaymentMemo from './PaymentMemo'

const monthNow = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit' }).format(new Date())
const money = (v: number) => Number(v || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const nfmt = (v: number) => Number(v || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 })
const months = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม']
const monthThai = (m: string) => { const [y, mo] = m.split('-').map(Number); return months[mo - 1] + ' พ.ศ. ' + (y + 543) }

export default function DisbursementApp({ sb }: any) {
  const [units, setUnits] = useState<any[]>([])
  const [unitId, setUnitId] = useState('')
  const [pin, setPin] = useState('')
  const [unit, setUnit] = useState<any>(null)
  const [month, setMonth] = useState(monthNow())
  const [rows, setRows] = useState<any[]>([])
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false)
  const [positions, setPositions] = useState<any[]>([])
  const [payGroups, setPayGroups] = useState<any[]>([])
  const [calcLines, setCalcLines] = useState<any[]>([])
  const [calcGroups, setCalcGroups] = useState<any[]>([])
  const [monthClosed, setMonthClosed] = useState(false)
  const [submission, setSubmission] = useState<any>(null)
  const [requests, setRequests] = useState<any[]>([])
  const [adminDashboard, setAdminDashboard] = useState<any>(null)
  const [closeNote, setCloseNote] = useState('')
  const [adminPayGroups, setAdminPayGroups] = useState<any[]>([])
  const [tab, setTab] = useState('scores')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [adminOpen, setAdminOpen] = useState(false)
  const [adminUser, setAdminUser] = useState('')
  const [adminPassword, setAdminPassword] = useState('')
  const [admin, setAdmin] = useState<any>(null)
  const [adminStaff, setAdminStaff] = useState<any[]>([])
  const [adminUnitRows, setAdminUnitRows] = useState<any[]>([])
  const [newStaff, setNewStaff] = useState<any>({ prefix: 'นางสาว', first_name: '', last_name: '', position: '', staff_type: 'ข้าราชการ' })
  const [request, setRequest] = useState<any>({ staff_directory_id: '', amount: '', reason: '' })
  const [memo, setMemo] = useState<any>({ doc_no: '', memo_date: new Date().toISOString().slice(0,10), body: '' })

  useEffect(() => { sb.from('units').select('id,name,parent_group').order('name').then(({data}: any) => setUnits(data || [])) }, [sb])
  const invoke = async (action: string, payload: any = {}) => {
    const { data, error: e } = await sb.functions.invoke('p4p-disbursement', { body: { action, unit_id: Number(unitId || unit?.id), pin, ...payload } })
    if (e) throw new Error(e.message || 'เชื่อมต่อระบบไม่สำเร็จ')
    if (data?.error) throw new Error(data.error)
    return data
  }
  const enter = async () => {
    if (!unitId || (!admin && pin !== '1234')) { setError(admin ? 'กรุณาเลือกหน่วยงาน' : 'กรุณาเลือกหน่วยงานและใส่รหัสผ่าน 1234'); return }
    setBusy(true); setError('')
    try {
      const data = await invoke('roster', { month })
      setUnit(units.find((x: any) => Number(x.id) === Number(unitId)) || adminUnitRows.find((x: any) => Number(x.id) === Number(unitId)))
      setRows((data.staff || []).map((x: any) => ({ ...x, work_days: String(x.work_days ?? ''), points: String(x.points ?? '') })))
      setHasUnsavedChanges(false)
      setPositions(data.positions || []); setPayGroups(data.pay_groups || [])
      setCalcLines(data.calc_lines || []); setCalcGroups(data.calc_groups || []); setRequests(data.requests || []); setMonthClosed(Boolean(data.closed)); setSubmission(data.submission || null)
      setTab('scores')
    } catch (e: any) { setError(e.message || 'เข้าสู่หน่วยงานไม่สำเร็จ') }
    finally { setBusy(false) }
  }
  const refresh = async (nextMonth = month) => {
    if (!unit) return
    setBusy(true); setError('')
    try {
      const data = await invoke('roster', { month: nextMonth })
      setRows((data.staff || []).map((x: any) => ({ ...x, work_days: String(x.work_days ?? ''), points: String(x.points ?? '') })))
      setHasUnsavedChanges(false)
      setPositions(data.positions || []); setPayGroups(data.pay_groups || [])
      setCalcLines(data.calc_lines || []); setCalcGroups(data.calc_groups || []); setRequests(data.requests || []); setMonthClosed(Boolean(data.closed)); setSubmission(data.submission || null)
    } catch (e: any) { setError(e.message || 'โหลดข้อมูลไม่สำเร็จ') }
    finally { setBusy(false) }
  }
  useEffect(() => { if (unit) void refresh(month) }, [month])

  const position = (name: string) => positions.find((x: any) => String(x.name).trim() === String(name || '').trim()) || {}
  const calculated = useMemo(() => rows.map((r: any) => {
    const pos = position(r.position)
    const pg = payGroups.find((x: any) => Number(x.id) === Number(pos.pay_group)) || {}
    const legacy = calcLines.find((x: any) => Number(x.staff_directory_id) === Number(r.source_row))
    const calcGroup = calcGroups.find((x: any) => Number(x.pay_group) === Number(pg.id)) || {}
    const monthlyGuarantee = Number(pg.guarantee || pos.guarantee || 0)
    const adjustedGuarantee = Number(legacy?.guarantee ?? monthlyGuarantee)
    const roleGuarantee = Math.max(0, monthlyGuarantee - adjustedGuarantee)
    const countedPoints = Number(legacy?.counted ?? 0)
    return {
      ...r,
      insurance: monthlyGuarantee,
      insurance_pay: Number(calcGroup.fixed || pg.fixed_pay || 0),
      roleGuarantee,
      points: Number(r.points || 0),
      total: countedPoints + roleGuarantee,
      excess: Math.max(0, countedPoints - adjustedGuarantee),
      rate: Number(calcGroup.rate_per_point || 0),
      eligible: Boolean(legacy?.eligible),
      eligibility_reason: String(legacy?.eligibility_reason || ''),
      ineligible_amount: Number(legacy?.ineligible_amount || 0),
      base: Number(legacy?.activity || 0),
      extra: Number(legacy?.extra || 0),
      payout: Number(legacy?.total || 0),
      pay_group: Number(pg.id || 0),
    }
  }), [rows, positions, payGroups, calcLines, calcGroups])


  const updateRow = (id: number, key: string, value: string) => {
    setHasUnsavedChanges(true)
    setRows(old => old.map(r => Number(r.source_row) === Number(id) ? { ...r, [key]: value } : r))
  }
  const save = async () => {
    setBusy(true); setError(''); setMessage('')
    try {
      await invoke('save_inputs', { month: month + '-01', entries: rows.map((r: any) => ({ staff_directory_id: r.source_row, work_days: Number(r.work_days || 0), points: Number(r.points || 0) })) })
      await refresh()
      setHasUnsavedChanges(false)
      setMessage('บันทึกคะแนนและวันทำการของเดือนนี้แล้ว')
    } catch (e: any) { setError(e.message || 'บันทึกไม่สำเร็จ') }
    finally { setBusy(false) }
  }
  const addPerson = async () => {
    setBusy(true); setError('')
    try {
      await invoke('add_person', { month: month + '-01', person: newStaff })
      setAddOpen(false); setNewStaff({ prefix: 'นางสาว', first_name: '', last_name: '', position: '', staff_type: 'ข้าราชการ' })
      await refresh(); setHasUnsavedChanges(true); setMessage('เพิ่มรายชื่อแล้ว กรุณากรอกคะแนนและบันทึกข้อมูล')
    } catch (e: any) { setError(e.message || 'เพิ่มรายชื่อไม่สำเร็จ') }
    finally { setBusy(false) }
  }
  const submitRequest = async () => {
    setBusy(true); setError('')
    try {
      await invoke('fund_request', { month: month + '-01', ...request })
      setRequest({ staff_directory_id: '', amount: '', reason: '' })
      await refresh(); setMessage('ส่งคำขอใช้เงินผู้ไม่มีสิทธิ์แล้ว')
    } catch (e: any) { setError(e.message || 'ส่งคำขอไม่สำเร็จ') }
    finally { setBusy(false) }
  }
  const total = calculated.reduce((n: number, r: any) => n + Number(r.payout || 0), 0)
  const adminCalculation = adminDashboard?.calculation || {}
  const adminLines = adminCalculation.lines || []
  const adminTotal = adminLines.reduce((sum: number, line: any) => sum + Number(line.total || 0), 0)
  const activeAdminUnits = (adminDashboard?.units || []).filter((row: any) => Number(row.active_staff_count) > 0)
  const adminReady = activeAdminUnits.length > 0 && activeAdminUnits.every((row: any) => ['submitted','resubmitted','reviewed'].includes(String(row.submission?.status || '')))
  const adminHasPendingRequests = (adminDashboard?.requests || []).some((row: any) => row.status === 'pending')
  const updateAdminPayGroup = (id: number, field: string, value: string) => setAdminPayGroups(old => old.map((row: any) => Number(row.id) === Number(id) ? { ...row, [field]: value } : row))
  const submitUnit = async () => {
    setBusy(true); setError(''); setMessage('')
    try {
      await invoke('submit_unit', { month: month + '-01' })
      await refresh()
      setMessage('ส่งคะแนนให้ผู้ดูแลรับรองแล้ว')
    } catch (e: any) { setError(e.message || 'ส่งคะแนนไม่สำเร็จ') }
    finally { setBusy(false) }
  }
  const loadAdminDashboard = async () => {
    try {
      const { data, error: e } = await sb.functions.invoke('p4p-disbursement', { body: { action: 'admin_dashboard', month } })
      if (e || data?.error) throw new Error(data?.error || e?.message || 'โหลดสถานะงวดไม่สำเร็จ')
      setAdminDashboard(data)
    } catch (e: any) { setError(e.message || 'โหลดสถานะงวดไม่สำเร็จ') }
  }
  const closeMonth = async () => {
    setBusy(true); setError(''); setMessage('')
    try {
      const data = await adminAction('admin_close_month', { month: month + '-01', note: closeNote })
      if (!data) return
      if (data?.calculation) setAdminDashboard((old: any) => ({ ...old, closed: true, calculation: data.calculation }))
      setCloseNote('')
      setMessage('ผู้ดูแลรับรองคะแนนและปิดงวดคำนวณเรียบร้อยแล้ว')
      await loadAdminDashboard()
    } catch (e: any) { setError(e.message || 'ปิดงวดไม่สำเร็จ') }
    finally { setBusy(false) }
  }
  const loadMemoHistory = async () => (await invoke('memo_history', { month: month + '-01' })).memos || []
  const loadMemoSigners = async () => (await invoke('memo_signers')).signers || []
  const saveMemo = async (data: any) => {
    const result = await invoke('save_memo', { month: month + '-01', id: data.id, memo: data })
    return { data: { id: result.id, payload: data.payload }, error: null }
  }
  const print = () => window.print()
  const logout = () => { setUnit(null); setUnitId(''); setPin(''); setRows([]); setRequests([]); setSubmission(null) }
  const adminLogin = async () => {
    const username = adminUser.trim().toLowerCase()
    const { error: signError } = await sb.auth.signInWithPassword({ email: username + '@p4p.invalid', password: adminPassword })
    if (signError) { setError('เข้าสู่ระบบผู้ดูแลไม่สำเร็จ'); return }
    const { data: auth } = await sb.auth.getUser()
    const { data: profile } = await sb.from('profiles').select('role,username,full_name').eq('user_id', auth?.user?.id).maybeSingle()
    if (profile?.role !== 'admin') { await sb.auth.signOut(); setError('บัญชีนี้ไม่มีสิทธิ์ผู้ดูแลระบบ'); return }
    setAdmin(profile); setAdminOpen(false); setError('')
    const { data: adminData } = await sb.functions.invoke('p4p-disbursement', { body: { action: 'admin_roster' } })
    if (adminData?.error) { setError(adminData.error); return }
    setAdminStaff(adminData?.staff || []); setAdminUnitRows(adminData?.units || []); setPositions(adminData?.positions || [])
    setAdminPayGroups(adminData?.pay_groups || [])
    await loadAdminDashboard()
  }
  const adminAction = async (action: string, payload: any = {}) => {
    try {
      const { data, error: e } = await sb.functions.invoke('p4p-disbursement', { body: { action, ...payload } })
      if (e || data?.error) throw new Error(data?.error || e?.message || 'บันทึกข้อมูลผู้ดูแลไม่สำเร็จ')
      if (action === 'admin_roster') { setAdminStaff(data.staff || []); setAdminUnitRows(data.units || []); setAdminPayGroups(data.pay_groups || []) }
      if (action === 'admin_dashboard') setAdminDashboard(data)
      if (action === 'admin_review_fund_request' || action === 'admin_return_unit') await loadAdminDashboard()
      if (action === 'admin_update_pay_group') {
        const { data: refreshed } = await sb.functions.invoke('p4p-disbursement', { body: { action: 'admin_roster' } })
        if (refreshed?.pay_groups) setAdminPayGroups(refreshed.pay_groups)
      }
      const { data: all } = await sb.from('units').select('id,name,parent_group').order('name')
      if (all) setUnits(all)
      setMessage(action === 'admin_close_month' ? 'ปิดงวดเรียบร้อยแล้ว' : 'บันทึกข้อมูลแล้ว'); setError('')
      return data
    } catch (e: any) { setError(e.message); return null }
  }

  if (!unit) return <main className="auth-page"><span className="auth-orb auth-orb-one"/><span className="auth-orb auth-orb-two"/><section className="auth-card">
    <div className="brand-mark"><img className="brand-mark-icon" src="https://raw.githubusercontent.com/itnurse-swdcph/p4pcal/main/icon.png" alt="P4P"/><div className="brand-caption">NURSING DEPARTMENT</div></div>
    <div className="auth-heading"><p className="hospital-name">กลุ่มการพยาบาล · โรงพยาบาลสมเด็จพระยุพราชสว่างแดนดิน</p><p className="eyebrow">P4P · ระบบเบิกจ่าย</p><h1>เข้าสู่ระบบหน่วยงาน</h1><p>เลือกหน่วยงานเพื่อกรอกคะแนนและคำนวณค่าตอบแทน</p></div>
    <div className="auth-form"><label className="field-label">หน่วยงาน</label><select className="inp" value={unitId} onChange={e => setUnitId(e.target.value)}><option value="">เลือกหน่วยงาน</option>{units.map((u: any) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
      <label className="field-label">รหัสผ่านหน่วยงาน</label><input className="inp" type="password" inputMode="numeric" value={pin} onChange={e => setPin(e.target.value)} onKeyDown={e => e.key === 'Enter' && void enter()} placeholder="รหัสผ่าน 4 หลัก"/>
      {error && <p role="alert" className="form-message">{error}</p>}<button className="btn auth-submit" disabled={busy || !unitId || pin.length !== 4} onClick={() => void enter()}>{busy ? 'กำลังเข้าสู่ระบบ…' : 'เข้าสู่ระบบ'}</button>
      <button className="auth-switch" onClick={() => { setAdminOpen(v => !v); setError('') }}><Shield size={15}/> เข้าสู่ระบบผู้ดูแล</button>
      {adminOpen && <div className="space-y-2"><input className="inp" placeholder="ชื่อผู้ใช้ผู้ดูแล" value={adminUser} onChange={e => setAdminUser(e.target.value)}/><input className="inp" type="password" placeholder="รหัสผ่านผู้ดูแล" value={adminPassword} onChange={e => setAdminPassword(e.target.value)}/><button className="btn sec w-full" onClick={() => void adminLogin()}>เข้าสู่ระบบผู้ดูแล</button></div>}
      {admin && <section className="card mt-4 space-y-3 text-left"><div className="flex items-center justify-between"><h2 className="font-bold">ศูนย์ผู้ดูแลระบบ</h2><button className="btn sec" onClick={async()=>{await sb.auth.signOut();setAdmin(null);setAdminDashboard(null)}}>ออกจากระบบผู้ดูแล</button></div>
        <div className="grid gap-2 rounded-xl bg-stone-50 p-3 sm:grid-cols-[1fr_auto]"><div><label className="field-label">เปิดทำงานแทนหน่วยงาน</label><select className="inp" value={unitId} onChange={e=>setUnitId(e.target.value)}><option value="">เลือกหน่วยงาน</option>{adminUnitRows.map((u:any)=><option key={u.id} value={u.id}>{u.name}</option>)}</select><p className="mt-1 text-xs text-stone-600">ผู้ดูแลใช้หน้ากรอกคะแนน คำขอ และเอกสารของหน่วยงานได้โดยไม่ต้องใช้รหัสหน่วยงาน</p></div><button className="btn self-end" disabled={busy||!unitId} onClick={()=>void enter()}>เปิดหน้าหน่วยงาน</button></div>
        <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]"><label className="field-label">งวดที่ตรวจสอบ<input className="inp mt-1" type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label><button className="btn sec self-end" onClick={()=>void loadAdminDashboard()}>โหลดสถานะงวด</button>{adminDashboard?.closed&&<span className="self-center rounded-full bg-emerald-100 px-3 py-2 text-sm text-emerald-900">ปิดงวดแล้ว</span>}</div>
        {adminDashboard && <div className="space-y-3">
          <div className="overflow-x-auto border rounded-xl"><table className="w-full text-sm"><thead><tr><th>หน่วยงาน</th><th>จำนวนบุคลากร</th><th>สถานะการส่งคะแนน</th><th>วันที่ส่ง</th><th>การแก้ไข</th></tr></thead><tbody>{adminDashboard.units.map((u:any)=><tr key={u.id}><td>{u.name}</td><td>{u.active_staff_count}</td><td>{u.active_staff_count===0?'ไม่มีบุคลากร':({submitted:'ส่งแล้ว',resubmitted:'ส่งแก้ไขแล้ว',reviewed:'ตรวจแล้ว',returned:'ส่งกลับแก้ไข'}[u.submission?.status as string]||'ยังไม่ส่ง')}</td><td>{u.submission?.submitted_at?new Date(u.submission.submitted_at).toLocaleString('th-TH'):'-'}</td><td>{['submitted','resubmitted','reviewed'].includes(String(u.submission?.status||''))&&!adminDashboard.closed?<button className="btn sec" onClick={()=>void adminAction('admin_return_unit',{month:month+'-01',unit_id:u.id,reason:'กรุณาตรวจสอบคะแนนและวันทำการ แล้วส่งอีกครั้ง'})}>ส่งกลับแก้ไข</button>:'-'}</td></tr>)}</tbody></table></div>
          <div><h3 className="font-semibold">คำขอใช้เงินผู้ไม่มีสิทธิ์</h3><div className="overflow-x-auto border rounded-xl"><table className="w-full text-sm"><thead><tr><th>หน่วยงาน</th><th>บุคลากร</th><th>ยอดที่ขอ</th><th>สถานะ</th><th>เหตุผล</th><th>พิจารณา</th></tr></thead><tbody>{adminDashboard.requests.map((q:any)=><tr key={q.id}><td>{q.unit_name}</td><td>{q.staff_name}</td><td>{money(q.requested_amount)} บาท</td><td>{q.status}</td><td>{q.reason}</td><td>{q.status==='pending'?<div className="flex gap-1"><button className="btn" onClick={()=>void adminAction('admin_review_fund_request',{request_id:q.id,decision:'approved',approved_amount:q.requested_amount})}>อนุมัติ</button><button className="btn sec" onClick={()=>void adminAction('admin_review_fund_request',{request_id:q.id,decision:'rejected'})}>ไม่อนุมัติ</button></div>:'-'}</td></tr>)}</tbody></table></div></div>
          <div className="rounded-xl border border-teal-200 bg-teal-50 p-3 space-y-2"><div className="flex flex-wrap justify-between gap-2"><h3 className="font-semibold">ผลคำนวณรวมทั้งหน่วยงาน</h3><div className="flex items-center gap-2"><strong>{money(adminTotal)} บาท</strong><button className="btn sec" disabled={!adminDashboard.closed} onClick={print}>พิมพ์สรุปทุกหน่วยงาน</button></div></div><div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><th>กลุ่มค่าตอบแทน</th><th>อัตราเงินต่อแต้ม</th><th>เงินประกัน/คน</th><th>จำนวนผู้มีสิทธิ์</th></tr></thead><tbody>{(adminCalculation.groups||[]).map((g:any)=><tr key={g.pay_group}><td>{g.name}</td><td>{money(g.rate_per_point)} บาท</td><td>{money(g.fixed)} บาท</td><td>{g.n_eligible}</td></tr>)}</tbody></table></div>
          {!adminDashboard.closed && <div className="grid gap-2 sm:grid-cols-[1fr_auto]"><input className="inp" placeholder="หมายเหตุการรับรองคะแนนและปิดงวด" value={closeNote} onChange={e=>setCloseNote(e.target.value)}/><button className="btn" disabled={busy||!adminReady||adminHasPendingRequests||closeNote.trim().length<5} onClick={()=>void closeMonth()}>รับรองคะแนนและคำนวณปิดงวด</button></div>}
          {!adminDashboard.closed && <p className="text-xs text-stone-600">{!adminReady?'รอให้ทุกหน่วยงานบันทึกและส่งคะแนน':adminHasPendingRequests?'มีคำขอใช้เงินรอพิจารณา ต้องอนุมัติหรือไม่อนุมัติก่อนปิดงวด':'ข้อมูลครบ ผู้ดูแลสามารถรับรองและคำนวณปิดงวดได้'}</p>}</div>
        </div>}
        <h3 className="font-semibold">ตั้งค่ากลุ่มตำแหน่งที่สูตรเดิมใช้</h3><p className="text-xs text-stone-600">ปรับแต้มประกัน เงินประกัน จำนวนเงินเต็ม และเพดานคะแนน ระบบจะนำไปคำนวณงวดที่ยังไม่ปิด</p><div className="overflow-x-auto border rounded-xl"><table className="w-full text-sm"><thead><tr><th>กลุ่มตำแหน่ง</th><th>แต้มประกัน</th><th>เงินประกัน</th><th>จำนวนเงินเต็ม</th><th>เพดานคูณ</th><th></th></tr></thead><tbody>{adminPayGroups.map((pg:any)=><tr key={pg.id}><td>{pg.name}</td><td><input className="inp w-24" type="number" value={pg.guarantee} onChange={e=>updateAdminPayGroup(pg.id,'guarantee',e.target.value)}/></td><td><input className="inp w-28" type="number" step="0.01" value={pg.fixed_pay} onChange={e=>updateAdminPayGroup(pg.id,'fixed_pay',e.target.value)}/></td><td><input className="inp w-28" type="number" step="0.01" value={pg.full_amount} onChange={e=>updateAdminPayGroup(pg.id,'full_amount',e.target.value)}/></td><td><input className="inp w-24" type="number" step="0.01" value={pg.cap_mult} onChange={e=>updateAdminPayGroup(pg.id,'cap_mult',e.target.value)}/></td><td><button className="btn sec" onClick={()=>void adminAction('admin_update_pay_group',pg)}>บันทึก</button></td></tr>)}</tbody></table></div>
        <h3 className="font-semibold">จัดการหน่วยงานและทะเบียนบุคลากร</h3>
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]"><input className="inp" id="new-unit-name" placeholder="ชื่อหน่วยงานใหม่"/><input className="inp" id="new-unit-group" placeholder="กลุ่มงาน"/><button className="btn" onClick={()=>{const name=(document.getElementById('new-unit-name') as HTMLInputElement).value;const parent_group=(document.getElementById('new-unit-group') as HTMLInputElement).value;void adminAction('admin_add_unit',{name,parent_group})}}>เพิ่มหน่วยงาน</button></div>
        <div className="space-y-2">{adminUnitRows.map((u:any)=><div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]" key={u.id}><input className="inp" defaultValue={u.name} id={'unit-name-'+u.id}/><input className="inp" defaultValue={u.parent_group} id={'unit-group-'+u.id}/><button className="btn sec" onClick={()=>void adminAction('admin_update_unit',{unit_id:u.id,name:(document.getElementById('unit-name-'+u.id) as HTMLInputElement).value,parent_group:(document.getElementById('unit-group-'+u.id) as HTMLInputElement).value})}>บันทึก</button></div>)}</div>
        <h3 className="font-semibold">ทะเบียนบุคลากร</h3><div className="overflow-x-auto max-h-[28rem] overflow-y-auto"><table className="w-full text-sm"><thead className="sticky top-0"><tr><th>ชื่อ-สกุล</th><th>หน่วยงาน</th><th>ตำแหน่ง</th><th>สถานะ</th><th>จัดการ</th></tr></thead><tbody>{adminStaff.map((p:any)=><tr key={p.source_row}><td>{p.prefix}{p.first_name} {p.last_name}</td><td><select className="inp" id={'staff-unit-'+p.source_row} defaultValue={p.unit_name||''}>{adminUnitRows.map((u:any)=><option key={u.id}>{u.name}</option>)}</select></td><td><select className="inp" id={'staff-pos-'+p.source_row} defaultValue={p.position}>{positions.map((pos:any)=><option key={pos.name}>{pos.name}</option>)}</select></td><td>{p.active?'ใช้งาน':'ไม่ใช้งาน'}</td><td className="flex gap-1"><button className="btn sec" onClick={()=>void adminAction('admin_update_staff',{source_row:p.source_row,unit_name:(document.getElementById('staff-unit-'+p.source_row) as HTMLSelectElement).value,position:(document.getElementById('staff-pos-'+p.source_row) as HTMLSelectElement).value,active:p.active})}>บันทึก</button><button className="btn sec" onClick={()=>void adminAction('admin_update_staff',{source_row:p.source_row,unit_name:p.unit_name,position:p.position,active:!p.active})}>{p.active?'ระงับ':'เปิดใช้งาน'}</button></td></tr>)}</tbody></table></div>
      </section>}
    </div></section>{adminDashboard?.closed && createPortal(<div className="hidden print:block"><h1>สรุปหลักฐานการจ่ายเงินทุกหน่วยงาน</h1><p>ประจำเดือน {monthThai(month)}</p><table className="unit-report-table w-full text-sm"><thead><tr><th>ลำดับ</th><th>หน่วยงาน</th><th>จำนวนบุคลากร</th><th>จำนวนเงินรวม</th></tr></thead><tbody>{adminDashboard.units.filter((u:any)=>Number(u.active_staff_count)>0).map((u:any,i:number)=><tr key={u.id}><td>{i+1}</td><td>{u.name}</td><td>{u.active_staff_count}</td><td>{money(adminLines.filter((line:any)=>Number(line.unit_id)===Number(u.id)).reduce((sum:number,line:any)=>sum+Number(line.total||0),0))}</td></tr>)}</tbody><tfoot><tr><th colSpan={3}>รวมทั้งสิ้น</th><th>{money(adminTotal)}</th></tr></tfoot></table><h2>อัตราเงินต่อแต้มแยกตามกลุ่ม</h2><table className="unit-report-table w-full text-sm"><thead><tr><th>กลุ่มค่าตอบแทน</th><th>เงินต่อแต้ม</th><th>เงินประกัน/คน</th></tr></thead><tbody>{(adminCalculation.groups||[]).map((g:any)=><tr key={g.pay_group}><td>{g.name}</td><td>{money(g.rate_per_point)}</td><td>{money(g.fixed)}</td></tr>)}</tbody></table></div>,document.body)}<p className="auth-footnote">P4P Nursing · ระบบบันทึกคะแนนและเบิกจ่าย</p></main>

  return <div className="min-h-screen">
    <aside className="app-sidebar print:hidden"><div className="sidebar-brand"><img src="https://raw.githubusercontent.com/itnurse-swdcph/p4pcal/main/icon.png" alt="P4P"/><div className="sidebar-brand-copy"><strong>P4P Disbursement</strong><span>{unit.name}</span></div></div>
      <nav className="sidebar-navigation">
        {[['scores','คะแนนและเงิน',ClipboardList],['funds','ขอใช้เงินผู้ไม่มีสิทธิ์',Wallet],['documents','พิมพ์เอกสาร',Printer]].map(([key,label,Icon]: any) => <button key={key} className={'sidebar-link ' + (tab===key?'active':'')} onClick={() => setTab(key)}><Icon size={18}/><span>{label}</span></button>)}
      </nav><div className="sidebar-bottom"><button className="sidebar-link" onClick={logout}><LogOut size={18}/><span>ออกจากหน่วยงาน</span></button></div></aside>
    <div className="p4p-main"><header className="app-topbar print:hidden"><div><span className="topbar-eyebrow">P4P DISBURSEMENT</span><h1>{unit.name}</h1></div><div className="topbar-actions">{admin && <button className="btn sec" onClick={()=>{setUnit(null);setRows([]);setRequests([]);setSubmission(null);void loadAdminDashboard()}}>กลับหน้าผู้ดูแล</button>}<label className="flex items-center gap-2">เดือน <input className="inp" type="month" value={month} onChange={e => setMonth(e.target.value)}/></label><button className="btn sec" onClick={() => void refresh()} disabled={busy}>รีเฟรช</button></div></header>
      <main className="app-content space-y-4">
        {monthClosed && <p role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">งวดนี้ปิดแล้ว ระบบแสดงข้อมูลสำหรับตรวจสอบและพิมพ์เท่านั้น</p>}
        {submission && <p role="status" className={'rounded-xl border p-3 text-sm ' + (submission.status==='returned'?'border-amber-300 bg-amber-50 text-amber-950':'border-blue-200 bg-blue-50 text-blue-950')}>สถานะส่งคะแนน: {submission.status==='returned'?'ส่งกลับแก้ไข':submission.status==='submitted'?'ส่งให้ผู้ดูแลแล้ว':submission.status==='resubmitted'?'ส่งแก้ไขแล้ว':'ตรวจสอบแล้ว'}{submission.review_note?' · '+submission.review_note:' · หากต้องแก้ข้อมูลให้ติดต่อผู้ดูแลส่งกลับก่อน'}</p>}{error && <p role="alert" className="form-message">{error}</p>}{message && <p role="status" className="form-message success">{message}</p>}
        {tab==='scores' && <><section className="grid gap-3 sm:grid-cols-3"><div className="card"><div className="text-sm text-stone-600">บุคลากรในหน่วยงาน</div><strong className="text-2xl">{rows.length}</strong></div><div className="card"><div className="text-sm text-stone-600">จำนวนเงินรวม</div><strong className="text-2xl text-teal-800">{money(total)} บาท</strong></div><div className="card"><div className="text-sm text-stone-600">อัตราเงินต่อแต้ม</div><strong className="text-xl">ตามผลจัดสรรกลุ่มตำแหน่ง</strong></div></section>
          <section className="card space-y-3"><div className="flex flex-wrap justify-between gap-2"><div><h2 className="text-lg font-bold flex gap-2 items-center"><Users size={20}/>บันทึกคะแนนรายบุคคล</h2><p className="text-sm text-stone-600">{monthThai(month)} · กรอกวันทำการและคะแนนปฏิบัติงาน แล้วกดบันทึกเมื่อพร้อม</p></div><div className="flex gap-2"><button className="btn sec" onClick={() => setAddOpen(true)}><Plus size={16} className="inline"/> เพิ่มรายชื่อ</button><button className="btn" onClick={() => void save()} disabled={busy || monthClosed || (!admin && ['submitted','resubmitted','reviewed'].includes(String(submission?.status||'')))}><Save size={16} className="inline"/> บันทึกข้อมูล</button><button className="btn sec" onClick={() => void submitUnit()} disabled={busy || monthClosed || hasUnsavedChanges || ['submitted','resubmitted','reviewed'].includes(String(submission?.status||''))}>ส่งให้ผู้ดูแลรับรอง</button></div></div>
          <div className="overflow-x-auto border rounded-xl"><table className="w-full text-sm"><thead><tr><th>ชื่อ-สกุล</th><th>ตำแหน่ง</th><th>วันทำการ</th><th>แต้มประกัน/เดือน</th><th>เงินประกัน/เดือน</th><th>แต้มการันตี</th><th>แต้มปฏิบัติงาน</th><th>รวมผลคะแนน</th><th>แต้มส่วนต่าง</th><th>บาท/แต้ม</th><th>เงินส่วนต่าง</th><th>เงินปฏิบัติงาน</th><th>จำนวนเงินที่ได้รับ</th></tr></thead><tbody>{calculated.map((r: any) => <tr key={r.source_row}><td className="whitespace-nowrap font-semibold">{r.prefix}{r.first_name} {r.last_name}</td><td>{r.position}</td><td><input className="inp w-24" type="number" min="0" max="31" value={r.work_days} onChange={e => updateRow(r.source_row,'work_days',e.target.value)}/></td><td className="text-right">{nfmt(r.insurance)}</td><td className="text-right">{money(r.insurance_pay)}</td><td className="text-right">{nfmt(r.roleGuarantee)}</td><td><input className="inp w-28" type="number" min="0" value={r.points} onChange={e => updateRow(r.source_row,'points',e.target.value)}/></td><td className="text-right">{nfmt(r.total)}</td><td className="text-right">{nfmt(r.excess)}</td><td className="text-right">{money(r.rate)}</td><td className="text-right">{money(r.extra)}</td><td className="text-right">{money(r.base)}</td><td className="text-right font-bold">{money(r.payout)}</td></tr>)}</tbody><tfoot><tr><th colSpan={3}>รวม</th><th>{nfmt(calculated.reduce((n:number,x:any)=>n+x.insurance,0))}</th><th>{money(calculated.reduce((n:number,x:any)=>n+x.insurance_pay,0))}</th><th>{nfmt(calculated.reduce((n:number,x:any)=>n+x.roleGuarantee,0))}</th><th>{nfmt(calculated.reduce((n:number,x:any)=>n+Number(x.points||0),0))}</th><th>{nfmt(calculated.reduce((n:number,x:any)=>n+x.total,0))}</th><th>{nfmt(calculated.reduce((n:number,x:any)=>n+x.excess,0))}</th><th></th><th>{money(calculated.reduce((n:number,x:any)=>n+x.extra,0))}</th><th>{money(calculated.reduce((n:number,x:any)=>n+x.base,0))}</th><th>{money(total)}</th></tr></tfoot></table></div></section>
          {addOpen && <section className="card space-y-3"><h3 className="font-bold">เพิ่มรายชื่อบุคลากรในหน่วยงาน</h3><div className="grid gap-2 sm:grid-cols-2"><select className="inp" value={newStaff.prefix} onChange={e=>setNewStaff({...newStaff,prefix:e.target.value})}><option>นางสาว</option><option>นาง</option><option>นาย</option></select><input className="inp" placeholder="ชื่อ" value={newStaff.first_name} onChange={e=>setNewStaff({...newStaff,first_name:e.target.value})}/><input className="inp" placeholder="นามสกุล" value={newStaff.last_name} onChange={e=>setNewStaff({...newStaff,last_name:e.target.value})}/><select className="inp" value={newStaff.position} onChange={e=>setNewStaff({...newStaff,position:e.target.value})}><option value="">เลือกตำแหน่ง</option>{positions.map((p:any)=><option key={p.name}>{p.name}</option>)}</select><select className="inp" value={newStaff.staff_type} onChange={e=>setNewStaff({...newStaff,staff_type:e.target.value})}><option>ข้าราชการ</option><option>พนักงานราชการ</option><option>พนักงานกระทรวงสาธารณสุข</option><option>ลูกจ้างประจำ</option><option>ลูกจ้างชั่วคราว</option></select></div><button className="btn" disabled={busy||!newStaff.first_name||!newStaff.last_name||!newStaff.position} onClick={()=>void addPerson()}>เพิ่มรายชื่อ</button></section>}
        </>}
        {tab==='funds' && <section className="card space-y-3"><h2 className="text-lg font-bold">รายชื่อผู้ไม่มีสิทธิ์และคำขอใช้เงิน</h2><p className="text-sm text-stone-600">ตรวจดูรายชื่อ เหตุผล และยอดเงินผู้ไม่มีสิทธิ์ก่อนส่งคำขอตามแนวทางเดิม</p><div className="overflow-x-auto border rounded-xl"><table className="w-full text-sm"><thead><tr><th>บุคลากร</th><th>ตำแหน่ง</th><th>เหตุผลไม่มีสิทธิ์</th><th>ยอดเงินตามสิทธิ์</th></tr></thead><tbody>{calculated.filter((x:any)=>!x.eligible).map((x:any)=><tr key={x.source_row}><td>{x.prefix}{x.first_name} {x.last_name}</td><td>{x.position}</td><td>{x.eligibility_reason||'ไม่ผ่านเกณฑ์สิทธิ์ในงวดนี้'}</td><td>{money(x.ineligible_amount||x.insurance_pay)} บาท</td></tr>)}</tbody></table></div><h3 className="font-semibold">ส่งคำขอใช้เงิน</h3><div className="grid gap-2 sm:grid-cols-3"><select className="inp" value={request.staff_directory_id} onChange={e=>setRequest({...request,staff_directory_id:e.target.value})}><option value="">เลือกบุคลากร</option>{calculated.filter((x:any)=>!x.eligible).map((x:any)=><option key={x.source_row} value={x.source_row}>{x.prefix}{x.first_name} {x.last_name}</option>)}</select><input className="inp" type="number" min="0.01" placeholder="จำนวนเงิน" value={request.amount} onChange={e=>setRequest({...request,amount:e.target.value})}/><input className="inp" placeholder="เหตุผลประกอบคำขอ" value={request.reason} onChange={e=>setRequest({...request,reason:e.target.value})}/></div><button className="btn" disabled={busy||monthClosed||!request.staff_directory_id||!request.amount||!request.reason} onClick={()=>void submitRequest()}>ส่งคำขอใช้เงิน</button><div className="overflow-x-auto border rounded-xl"><table className="w-full text-sm"><thead><tr><th>บุคลากร</th><th>ยอดที่ขอ</th><th>สถานะ</th><th>เหตุผล</th></tr></thead><tbody>{requests.map((q:any)=><tr key={q.id}><td>{q.staff_name}</td><td>{money(q.requested_amount)} บาท</td><td>{q.status}</td><td>{q.reason}</td></tr>)}</tbody></table></div></section>}
        {tab==='documents' && <section className="card space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-bold">เอกสารของหน่วยงาน</h2><p className="text-sm text-stone-600">{unit.name} · {monthThai(month)}</p></div><button className="btn" onClick={print}><Printer size={16} className="inline"/> พิมพ์หลักฐานการจ่ายเงิน</button></div>
          <PaymentMemo sb={sb} profile={{unit_id:unit.id,staff_group:unit.name,nursing_group:unit.parent_group}} unitName={unit.name} groupName={unit.parent_group || ''} month={month} amount={total} loadHistoryExternal={loadMemoHistory} loadSignersExternal={loadMemoSigners} saveExternal={saveMemo}/>
          {createPortal(<div className="hidden print:block"><h2>หลักฐานการจ่ายค่าตอบแทนตามผลการปฏิบัติงานของเจ้าหน้าที่ที่ปฏิบัติงานให้กับหน่วยบริการในสังกัดกระทรวงสาธารณสุข/แบบสรุปผลการปฏิบัติงาน</h2><p>{unit.name} ประจำเดือน {monthThai(month)}</p>
            <table className="unit-report-table w-full text-xs"><thead><tr><th>ลำดับ</th><th>ชื่อ-สกุล</th><th>ตำแหน่งที่ปฏิบัติงาน</th><th>แต้มประกัน/เดือน</th><th>จำนวนเงินประกันต่อเดือน</th><th>แต้มการันตี</th><th>แต้มการปฏิบัติงาน</th><th>รวมผลการปฏิบัติงาน</th><th>แต้มที่ได้มากกว่าแต้มประกัน</th><th>จำนวนเงิน/แต้ม</th><th>จำนวนเงินที่ได้มากกว่าแต้มประกัน</th><th>จำนวนเงินตามผลงาน</th><th>จำนวนเงินที่ได้รับ</th><th>ลายมือชื่อผู้รับเงิน</th><th>วัน/เดือน/ปีที่ได้รับเงิน</th></tr></thead><tbody>
            {calculated.filter((r:any)=>Number(r.work_days)>0).map((r:any,i:number)=><tr key={r.source_row}><td>{i+1}</td><td>{r.prefix}{r.first_name} {r.last_name}</td><td>{r.position}</td><td>{nfmt(r.insurance)}</td><td>{money(r.insurance_pay)}</td><td>{nfmt(r.roleGuarantee)}</td><td>{nfmt(r.points)}</td><td>{nfmt(r.total)}</td><td>{nfmt(r.excess)}</td><td>{money(r.rate)}</td><td>{money(r.extra)}</td><td>{money(r.base)}</td><td>{money(r.payout)}</td><td></td><td></td></tr>)}
            <tr><td colSpan={3}>รวม</td><td>{nfmt(calculated.filter((r:any)=>Number(r.work_days)>0).reduce((n:number,r:any)=>n+r.insurance,0))}</td><td>{money(calculated.filter((r:any)=>Number(r.work_days)>0).reduce((n:number,r:any)=>n+r.insurance_pay,0))}</td><td>{nfmt(calculated.filter((r:any)=>Number(r.work_days)>0).reduce((n:number,r:any)=>n+r.roleGuarantee,0))}</td><td>{nfmt(calculated.filter((r:any)=>Number(r.work_days)>0).reduce((n:number,r:any)=>n+Number(r.points||0),0))}</td><td>{nfmt(calculated.filter((r:any)=>Number(r.work_days)>0).reduce((n:number,r:any)=>n+r.total,0))}</td><td>{nfmt(calculated.filter((r:any)=>Number(r.work_days)>0).reduce((n:number,r:any)=>n+r.excess,0))}</td><td>{money(calculated.filter((r:any)=>Number(r.work_days)>0).reduce((n:number,r:any)=>n+r.extra,0))}</td><td></td><td>{money(calculated.filter((r:any)=>Number(r.work_days)>0).reduce((n:number,r:any)=>n+r.extra,0))}</td><td>{money(calculated.filter((r:any)=>Number(r.work_days)>0).reduce((n:number,r:any)=>n+r.base,0))}</td><td>{money(calculated.filter((r:any)=>Number(r.work_days)>0).reduce((n:number,r:any)=>n+r.payout,0))}</td><td></td><td></td></tr></tbody></table>
          </div>, document.body)}
        </section>}

      </main></div>
  </div>
}