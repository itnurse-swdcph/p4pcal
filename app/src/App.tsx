import { Fragment, createContext, useContext, useEffect, useMemo, useState } from 'react'
import { createClient } from '@supabase/supabase-js'
import PersonnelPage from './PersonnelPage'
import ManualP4PEntry from './ManualP4PEntry'
import ManualP4PCalculation from './ManualP4PCalculation'
import PaymentMemo from './PaymentMemo'
import P4PCommitteePage from './P4PCommitteePage'
import P4PAppealsPage from './P4PAppealsPage'
import P4PFundManagement from './P4PFundManagement'
import P4PSubmissionControl from './P4PSubmissionControl'
import NotificationBell from './NotificationBell'
import AppDialogHost, { appAlert, appConfirm } from './AppDialog'
import { createPortal } from 'react-dom'
import { DateCell, ShiftBadge, SubActivityEvidence } from './ActivityRows'
import { Eye, EyeOff, Printer, ShieldCheck, Menu, X, LayoutDashboard, ClipboardList, LibraryBig, ClipboardCheck, Users, Settings, LogOut, ChevronLeft, CalendarDays, Building2, Shield, ChevronDown, Paperclip, Coins, Calculator } from 'lucide-react'

declare const __P4P_BUILD_ID__: string
const CURRENT_BUILD_ID = typeof __P4P_BUILD_ID__ !== 'undefined' ? __P4P_BUILD_ID__ : 'unknown-build'
const shortBuildId = (id?: string | null) => (id && id !== 'unknown-build' ? String(id).slice(0, 7) : 'ไม่ทราบ')

// บังคับโหลดเวอร์ชันล่าสุด: ล้าง cache/service worker แล้วเปิด URL ใหม่ที่มีพารามิเตอร์ไม่ซ้ำ
// เพื่อให้ proxy/CDN ที่เก็บหน้าตาม URL มองเป็นคำขอใหม่และไปดึงหน้าหลักจากต้นทาง
async function forceRefreshApp(targetBuildId?: string | null) {
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations()
      await Promise.all(regs.map(r => r.unregister()))
    }
    if ('caches' in window) {
      const keys = await caches.keys()
      await Promise.all(keys.map(k => caches.delete(k)))
    }
  } catch (error) { console.debug('P4P cache cleanup skipped', error) }
  const url = new URL(window.location.href)
  url.searchParams.set('_v', (targetBuildId ? String(targetBuildId).slice(0, 12) + '-' : '') + Date.now().toString(36))
  window.location.replace(url.toString())
}

const DEFAULT_CFG = { url: 'https://foypareeazfzidwygolc.supabase.co', key: 'sb_publishable_8qxOgD-AHGnv9RWWAZTUQQ_I0MPIMv3' }
const PREFIXES = ['นาย', 'นาง', 'นางสาว', 'ว่าที่ร้อยตรี', 'ว่าที่ร้อยตรีหญิง']
const FOOTER_TEXT = '© 2026 Developed By Natnarinthorn | Nursing Informatics System'
const SHIFTS: [string, string][] = [['ดึก', 'เวรดึก (00.00-08.00)'], ['เช้า', 'เวรเช้า (08.00-16.00)'], ['บ่าย', 'เวรบ่าย (16.00-24.00)']]
// สายงานกิจกรรม = ค่า positions.grp ตรงกับ activities.eligible (ผู้ช่วยช่างทั่วไปใช้ชุดเดียวกับผู้ช่วยเหลือคนไข้)
const LINE_ORDER = ['พยาบาล', 'ผู้ช่วยเหลือคนไข้', 'พนักงานประจำตึก', 'พนักงานบริการ', 'พนักงานธุรการ', 'พนักงานเปล', 'Paramedic', 'EMT']
const LINE_LABEL: Record<string, string> = { 'พยาบาล': 'พยาบาล (รวมหัวหน้า)', 'ผู้ช่วยเหลือคนไข้': 'ผู้ช่วยเหลือคนไข้ / ผู้ช่วยช่าง' }
const NO_LINE = 'ยังไม่กำหนดสายงาน'
// ตัวนำหน้ารหัสกิจกรรมของแต่ละสายงาน (เลขรันต่อเนื่องต่อสายงาน เช่น NUR-094)
const LINE_CODE_PREFIX: Record<string, string> = { 'พยาบาล': 'NUR', 'ผู้ช่วยเหลือคนไข้': 'AID', 'พนักงานประจำตึก': 'WARD', 'พนักงานบริการ': 'SVC', 'พนักงานธุรการ': 'ADMIN', 'พนักงานเปล': 'STRETCHER', 'Paramedic': 'PMD', 'EMT': 'EMT' }
// รหัสผู้ใช้ที่ล็อกอิน ใช้ตัดสินว่าปุ่ม ส่ง/แก้ไข/ลบ ของแบบร่างเป็นของใคร (ฐานข้อมูลบังคับกฎซ้ำอีกชั้น)
const MeCtx = createContext<string | null>(null)
// ลำดับการรับรอง: เจ้าหน้าที่ → หัวหน้างาน → หัวหน้ากลุ่มงาน → รักษาการหัวหน้าพยาบาล
// บุคลากร 4 รายที่ควบหน้าที่หัวหน้างานและหัวหน้ากลุ่มงาน รับรองเจ้าหน้าที่ในหน่วยงานที่ตนดูแลได้
const DUAL_HEAD_GROUP_STAFF_IDS = [6, 21, 148, 165]
const approverLabel = (subjectLevel: number) => subjectLevel >= 3 ? 'ผู้ดูแลระบบ' : subjectLevel === 2 ? 'รักษาการหัวหน้าพยาบาล' : subjectLevel === 1 ? 'หัวหน้ากลุ่มงาน' : 'หัวหน้างาน'
const ApproverCtx = createContext<{ role: string; level: number; staffDirectoryId?: number; myUnits?: number[]; personUser: Record<string, string | null>; personUnit: Record<string, number | null>; personLevel: Record<string, number> } | null>(null)
function canDecideRow(ap: any, me: string | null, r: any) {
  if (!ap || !r || !me) return false
  const isOwnRecord = ap.personUser[r.person_id] === me
  // ผู้ดูแลระบบรับรองได้ทุกคนยกเว้นรายการของตนเอง; รักษาการหัวหน้าพยาบาล (ทะเบียนบุคลากรแถว 2) รับรองของตนเองได้
  if (isOwnRecord) return Number(ap.staffDirectoryId) === 2 || ['หัวหน้าพยาบาล', 'รักษาการหัวหน้าพยาบาล', 'หัวหน้าพยาบาล(รักษาการ)'].includes(String(ap.position || ap.orgRole || '').replace(/\\s/g, ''))
  if (ap.role === 'admin') return true
  if (ap.role !== 'head' && ap.role !== 'group_head') return false
  const sl = ap.personLevel[r.person_id] ?? 0
  const unitId = ap.personUnit?.[r.person_id]
  const dualRoleUnitHead = DUAL_HEAD_GROUP_STAFF_IDS.includes(Number(ap.staffDirectoryId)) &&
    sl === 0 && unitId != null && (ap.myUnits || []).map(Number).includes(Number(unitId))
  return dualRoleUnitHead || (ap.level === 1 && sl === 0) || (ap.level === 2 && sl === 1) || (ap.level === 3 && sl === 2)
}
const ROLE_TH: any = { staff: 'เจ้าหน้าที่', head: 'หัวหน้างาน', group_head: 'หัวหน้ากลุ่มงาน', committee: 'กรรมการ P4P', admin: 'ผู้ดูแลระบบ' }
const ROLES = ['ประธาน', 'เลขานุการ/กรรมการ', 'สมาชิก/ผู้เข้าร่วม']
const nf = (n: any, d = 2) => Number(n || 0).toLocaleString('th-TH', { maximumFractionDigits: d, minimumFractionDigits: d })
const truncateMoney2 = (value: number) => Math.floor((Math.max(0, Number(value) || 0) + 1e-8) * 100) / 100
// เงินประกันคงที่เมื่อคะแนนต่ำกว่าแต้มประกัน ตามเกณฑ์ใหม่ของแต่ละกลุ่มวิชาชีพ
const FIXED_INSURANCE_PAY_BY_GROUP: Record<number, number> = { 1: 2228, 2: 1782, 3: 891, 4: 446, 5: 446 }
const fixedInsurancePayForGroup = (groupId: any) => FIXED_INSURANCE_PAY_BY_GROUP[Number(groupId)] || 0
const basePayoutForMonth = (month: string, allocation: number, performancePoints: number, guarantee: number, eligible: boolean) => {
  if (!eligible) return 0
  // ทุกเดือนรวมถึงตุลาคม 2569 หักเงินกัน 3%: ต่ำกว่าแต้มประกันรับ 77% ของยอดหลังหัก,
  // ถึงหรือเกินแต้มประกันรับ 97% ของเงินรายหัว ส่วนเงินกันและส่วนต่างจัดสรรเป็นเงินเพิ่ม
  const ratio = performancePoints >= guarantee ? 0.97 : 0.97 * 0.77
  return truncateMoney2(allocation * ratio)
}
const today = () => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date())
  const part = (type: string) => parts.find(x => x.type === type)?.value || ''
  return `${part('year')}-${part('month')}-${part('day')}`
}
const formatThaiShortDate = (value: string) => { if (!value) return 'ไม่ได้ระบุวันที่'; const [y, m, d] = value.split('-').map(Number); const months = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']; if (!y || !m || !d || m < 1 || m > 12) return value; return `${d} ${months[m - 1]} ${y + 543}` }

const thaiBahtText = (value: number) => {
  const digits = ['ศูนย์','หนึ่ง','สอง','สาม','สี่','ห้า','หก','เจ็ด','แปด','เก้า'];
  const units = ['','สิบ','ร้อย','พัน','หมื่น','แสน','ล้าน'];
  const group = (n: number): string => {
    if (!n) return '';
    const str = String(n); let out = '';
    for (let i = 0; i < str.length; i++) {
      const d = Number(str[i]), pos = str.length - i - 1;
      if (!d) continue;
      if (pos === 0 && d === 1 && str.length > 1) out += 'เอ็ด';
      else if (pos === 1 && d === 2) out += 'ยี่';
      else if (pos === 1 && d === 1) out += '';
      else out += digits[d];
      out += units[pos];
    }
    return out;
  };
  const read = (n: number): string => n >= 1000000 ? read(Math.floor(n / 1000000)) + 'ล้าน' + group(n % 1000000) : group(n);
  const amount = Math.round(Math.max(0, Number(value) || 0) * 100) / 100;
  const baht = Math.floor(amount), satang = Math.round((amount - baht) * 100);
  return read(baht) + 'บาท' + (satang ? read(satang) + 'สตางค์' : 'ถ้วน');
};
// ช่วงวันที่ของเดือน (คำนวณแบบ UTC ไม่ขึ้นกับเขตเวลาของเครื่อง เพื่อไม่ให้ได้วันที่ผิดเช่น 2026-11-31)
const mRange = (m: string) => { const [y, mo] = String(m).split('-').map(Number); const last = new Date(Date.UTC(y, mo, 0)).getUTCDate(); const p = String(mo).padStart(2, '0'); return [`${y}-${p}-01`, `${y}-${p}-${String(last).padStart(2, '0')}`] }
// นับจำนวนเวร: 1 เวร = 1 คู่ (วันที่ + เวร); หลายกิจกรรมในเวรเดียวกันนับ 1 เวร
// เวรต่างกันในวันเดียวกันนับแยกกัน
const countWorkDays = (rows: any[]) => new Set((rows || []).filter((r: any) => r.work_date).map((r: any) => String(r.work_date).slice(0, 10) + '|' + String(r.shift || ''))).size
const countApprovedWorkDays = (rows: any[]) => countWorkDays((rows || []).filter((r: any) => r.status === 'approved'))
// วันทำการ = จำนวนเวรที่รับรองแล้ว แต่ไม่เกินวันทำการพื้นฐานของเดือน และไม่หักวันลา
const calculateNetWorkDays = (rows: any[], calendarWorkingDays: number | null, _leaveDays = 0) => {
  const approvedShifts = countApprovedWorkDays(rows)
  const baseline = calendarWorkingDays == null ? approvedShifts : Math.max(0, Number(calendarWorkingDays) || 0)
  return Math.min(approvedShifts, baseline)
}
const calculateCalendarWorkingDays = (month: string, overrides: any[] = []) => {
  const [year, monthNumber] = String(month || '').split('-').map(Number)
  if (!year || !monthNumber) return 0
  const exceptions = new Map((overrides || []).map((x: any) => [String(x.calendar_date).slice(0, 10), Boolean(x.is_working_day)]))
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
  let total = 0
  for (let day = 1; day <= lastDay; day++) {
    const date = `${year}-${String(monthNumber).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    const weekday = new Date(Date.UTC(year, monthNumber - 1, day)).getUTCDay()
    if (exceptions.has(date) ? exceptions.get(date) : weekday !== 0 && weekday !== 6) total++
  }
  return total
}
function useCalendarWorkingDays(sb: any, month: string) {
  const [workingDays, setWorkingDays] = useState<number | null>(null)
  useEffect(() => {
    let alive = true
    if (!month) { setWorkingDays(0); return () => { alive = false } }
    const [year, monthNumber] = month.split('-').map(Number)
    const start = `${year}-${String(monthNumber).padStart(2, '0')}-01`
    const end = new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10)
    setWorkingDays(null)
    sb.from('p4p_calendar_overrides').select('calendar_date,is_working_day').gte('calendar_date', start).lte('calendar_date', end)
      .then(({ data, error }: any) => { if (alive) setWorkingDays(calculateCalendarWorkingDays(month, error ? [] : (data || []))) })
    return () => { alive = false }
  }, [sb, month])
  return workingDays
}

export default function App() {
  const [cfg, setCfg] = useState(() => JSON.parse(localStorage.getItem('p4p_cfg') || 'null') || DEFAULT_CFG)
  const sb: any = useMemo(() => createClient(cfg.url, cfg.key), [cfg])
  const [session, setSession] = useState<any>(undefined)
  useEffect(() => {
    if (!sb) return
    let alive = true
    // อ่าน session จาก storage ก่อน ไม่เรียก getUser ซ้ำระหว่างเริ่มแอป เพราะทำให้ทุกการเปิดหน้าเว็บต้องรอ Auth API
    // หาก Auth API ตอบช้า/504 ให้ผู้ใช้เห็นหน้าล็อกอินและลองใหม่ได้ แทนการล้าง session ทิ้ง
    sb.auth.getSession().then(({ data, error }: any) => {
      if (!alive) return
      if (error) console.warn('อ่าน session ไม่สำเร็จ:', error.message)
      setSession(data?.session || null)
    }).catch((error: any) => {
      if (alive) { console.error('เริ่มต้น session ไม่สำเร็จ:', error); setSession(null) }
    })
    const { data } = sb.auth.onAuthStateChange((_e: any, s: any) => {
      if (alive) setSession(s)
    })
    return () => { alive = false; data.subscription.unsubscribe() }
  }, [sb])
  if (session === undefined) return <p className="p-8">กำลังโหลด…</p>
  if (!session) return <Login sb={sb} reset={() => {}} />
  return <Main sb={sb} session={session} />
}

function Shell({ children }: any) {
  return <main className="auth-page">
    <span className="auth-orb auth-orb-one" aria-hidden="true" />
    <span className="auth-orb auth-orb-two" aria-hidden="true" />
    <section className="auth-card">{children}</section>
    <p className="auth-footnote">{FOOTER_TEXT}</p>
  </main>
}
function Login({ sb }: any) {
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [username, setUsername] = useState('')
  const [pw, setPw] = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [showConfirmPw, setShowConfirmPw] = useState(false)
  const [busy, setBusy] = useState(false)
  const [staffQuery, setStaffQuery] = useState('')
  const [staffResults, setStaffResults] = useState<any[]>([])
  const [selectedStaff, setSelectedStaff] = useState<any>(null)
  const [msg, setMsg] = useState('')
  const [success, setSuccess] = useState(false)
  useEffect(() => {
    if (mode !== 'up' || staffQuery.trim().length < 2 || selectedStaff) { setStaffResults([]); return }
    let cancelled = false
    const timer = window.setTimeout(async () => {
      const { data, error } = await sb.functions.invoke('p4p-staff-search', { body: { q: staffQuery.trim() } })
      if (!cancelled) setStaffResults(!error && Array.isArray(data?.results) ? data.results : [])
    }, 250)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [sb, mode, staffQuery, selectedStaff])
  const usernameValid = /^[a-z0-9][a-z0-9._-]{2,29}$/.test(username.trim().toLowerCase())
  const passwordsMatch = pw === confirmPw
  const ok = !busy && usernameValid && pw.length >= (mode === 'in' ? 1 : 6) && (mode === 'in' || (!!selectedStaff && passwordsMatch))
  const go = async () => {
    if (!ok) return
    setMsg(''); setSuccess(false); setBusy(true)
    const cleanUsername = username.trim().toLowerCase()
    try {
      if (mode === 'in') {
        const { error } = await sb.auth.signInWithPassword({ email: cleanUsername + '@p4p.invalid', password: pw })
        if (error) {
          const status = Number(error.status || error.context?.status || 0)
          setMsg(status === 504 || /timeout|gateway|fetch failed|network/i.test(String(error.message || ''))
            ? 'ระบบยืนยันตัวตนของเซิร์ฟเวอร์ตอบกลับช้า (504) กรุณารอสักครู่แล้วกดเข้าสู่ระบบอีกครั้ง ข้อมูลบัญชีไม่ได้ถูกเปลี่ยนแปลง'
            : 'เข้าสู่ระบบไม่สำเร็จ กรุณาตรวจสอบชื่อผู้ใช้และรหัสผ่าน')
        }
      } else {
        const { data, error } = await sb.functions.invoke('p4p-register', {
          body: { username: cleanUsername, password: pw, staff_id: selectedStaff.source_row }
        })
        if (error) {
          let detail = ''
          try { detail = (await error.context?.json?.())?.error || '' } catch { /* use fallback below */ }
          setMsg(detail || 'ลงทะเบียนไม่สำเร็จ กรุณาลองใหม่อีกครั้ง')
        } else if (data?.error) {
          setMsg(data.error)
        } else {
          const { error: signInError } = await sb.auth.signInWithPassword({ email: cleanUsername + '@p4p.invalid', password: pw })
          if (signInError) setMsg('ลงทะเบียนสำเร็จแล้ว แต่เข้าสู่ระบบอัตโนมัติไม่สำเร็จ กรุณาเข้าสู่ระบบอีกครั้ง')
          else setSuccess(true)
        }
      }
    } catch {
      setMsg('เกิดข้อผิดพลาดในการเชื่อมต่อ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่')
    } finally { setBusy(false) }
  }
  const passwordField = (label: string, value: string, setter: (v: string) => void, visible: boolean, toggle: () => void, placeholder: string, enter = false) =>
    <div className="space-y-1">
      <label className="field-label">{label}</label>
      <div className="password-wrap">
        <input className="inp" type={visible ? 'text' : 'password'} autoComplete={label === 'รหัสผ่าน' ? (mode === 'in' ? 'current-password' : 'new-password') : 'new-password'} placeholder={placeholder} value={value} onChange={e => setter(e.target.value)} onKeyDown={e => e.key === 'Enter' && enter && ok && go()} />
        <button type="button" className="password-toggle" aria-label={visible ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'} title={visible ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'} onClick={toggle}>{visible ? <EyeOff size={18} /> : <Eye size={18} />}</button>
      </div>
    </div>
  return <Shell>
    <div className="brand-mark"><img className="brand-mark-icon" src="https://raw.githubusercontent.com/itnurse-swdcph/p4pcal/main/icon.png" alt="P4P Nursing logo" /><div className="brand-caption">NURSING DEPARTMENT</div></div>
    <div className="auth-heading"><p className="hospital-name">กลุ่มการพยาบาล<br />โรงพยาบาลสมเด็จพระยุพราชสว่างแดนดิน</p><p className="eyebrow">P4P · SMART NURSING WORKFLOW</p><h1>{mode === 'in' ? 'ยินดีต้อนรับ' : 'สร้างบัญชีผู้ใช้งาน'}</h1><p>{mode === 'in' ? 'เข้าสู่ระบบบันทึกกิจกรรมและคำนวณแต้ม P4P' : 'กรอกข้อมูลเพื่อเริ่มใช้งานระบบ P4P'}</p></div>
    <div className="auth-form">
      {mode === 'up' && <>
        <div className="space-y-1">
          <label className="field-label">ค้นหาชื่อ–นามสกุลบุคลากร</label>
          <input className="inp" type="search" autoComplete="off" placeholder="พิมพ์ชื่อหรือนามสกุลอย่างน้อย 2 ตัวอักษร" value={selectedStaff ? selectedStaff.prefix + selectedStaff.first_name + ' ' + selectedStaff.last_name : staffQuery} onChange={e => { setSelectedStaff(null); setStaffQuery(e.target.value); setMsg('') }} />
          {staffResults.length > 0 && <div className="unit-check-list" role="listbox" aria-label="ผลการค้นหาบุคลากร">
            {staffResults.map((person: any) => <button type="button" key={person.source_row} className="unit-check text-left w-full" onClick={() => { setSelectedStaff(person); setStaffQuery(''); setStaffResults([]); setMsg('') }}>
              <span className="font-semibold">{person.prefix}{person.first_name} {person.last_name}</span>
              <span className="block text-xs text-stone-600">{person.position} · {person.unit_name || person.nursing_group}</span>
              <span className="block text-xs text-stone-500">{person.org_role} · {person.staff_group}</span>
            </button>)}
          </div>}
          {staffQuery.trim().length >= 2 && !selectedStaff && !staffResults.length && <p className="field-hint">ไม่พบรายชื่อที่ตรงกัน หรือกำลังค้นหา หากไม่พบกรุณาติดต่อผู้ดูแลระบบ</p>}
          {selectedStaff && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 space-y-1 text-sm text-stone-800">
            <div className="flex items-start justify-between gap-2"><strong className="text-base">{selectedStaff.prefix}{selectedStaff.first_name} {selectedStaff.last_name}</strong><button type="button" className="text-xs underline" onClick={() => { setSelectedStaff(null); setStaffQuery('') }}>เปลี่ยนชื่อ</button></div>
            <p><b>ตำแหน่ง:</b> {selectedStaff.position}</p>
            <p><b>บทบาท:</b> {selectedStaff.org_role}</p>
            <p><b>กลุ่ม:</b> {selectedStaff.staff_group}</p>
            <p><b>ประเภทเจ้าหน้าที่:</b> {selectedStaff.staff_type}</p>
            <p><b>หน่วยงาน:</b> {selectedStaff.unit_name || 'ไม่ระบุในฐานข้อมูล'}</p>
            {selectedStaff.extra_unit_names && <p><b>หน่วยงานเพิ่มเติม:</b> {selectedStaff.extra_unit_names}</p>}
            <p><b>กลุ่มงาน:</b> {selectedStaff.nursing_group}</p>
            {selectedStaff.extra_nursing_group_names && <p><b>กลุ่มงานเพิ่มเติม:</b> {selectedStaff.extra_nursing_group_names}</p>}
            <p className="field-hint">ข้อมูลดึงจากฐานข้อมูลบุคลากร ไม่ต้องกรอกซ้ำ</p>
          </div>}
        </div>
      </>}
      <label className="field-label">ชื่อผู้ใช้ (Username)</label>
        <input className="inp" type="text" autoComplete="username" placeholder="เช่น nurse.somchai" value={username} onChange={e => setUsername(e.target.value)} onKeyDown={e => e.key === 'Enter' && mode === 'in' && ok && go()} />
        <p className="field-hint">ใช้ตัวอักษรภาษาอังกฤษ a–z ตัวเลข จุด ขีดกลาง หรือขีดล่าง 3–30 ตัว</p>{mode === 'up' && <p className="hrm-account-hint">คำแนะนำ: ตั้งชื่อผู้ใช้ (Username) และรหัสผ่านให้เหมือนกับที่ใช้เข้าสู่โปรแกรม HRM เพื่อให้จดจำได้ง่าย</p>}
      {passwordField('รหัสผ่าน', pw, setPw, showPw, () => setShowPw(v => !v), 'อย่างน้อย 6 ตัวอักษร', true)}
      {mode === 'up' && <>
        {passwordField('ยืนยันรหัสผ่าน', confirmPw, setConfirmPw, showConfirmPw, () => setShowConfirmPw(v => !v), 'กรอกรหัสผ่านอีกครั้ง', true)}
        {confirmPw && !passwordsMatch && <p className="field-error">รหัสผ่านทั้งสองช่องไม่ตรงกัน</p>}
      </>}
      <button className="btn auth-submit" disabled={!ok} onClick={go}>{busy ? 'กำลังดำเนินการ…' : mode === 'in' ? 'เข้าสู่ระบบ' : 'ลงทะเบียนและเข้าใช้งาน'}</button>
      {msg && <p role="alert" className="form-message">{msg}</p>}
      {success && <p role="status" className="form-message success">ลงทะเบียนสำเร็จ กำลังเข้าสู่ระบบ</p>}
    </div>
    <div className="auth-switch"><span>{mode === 'in' ? 'ยังไม่มีบัญชีใช่ไหม?' : 'มีบัญชีอยู่แล้ว?'}</span><button type="button" onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setMsg(''); setSuccess(false); setConfirmPw(''); setPw('') }}>{mode === 'in' ? 'ลงทะเบียนผู้ใช้ใหม่' : 'กลับไปเข้าสู่ระบบ'}</button></div>
    <div className="auth-security"><ShieldCheck size={15} /><span>ระบบภายในสำหรับบุคลากรทางการพยาบาล</span><span className="security-dot" /></div>
  </Shell>
}

function PersonalProfilePage({ sb, profile, role, units, groupOptions = [], positions, session, reload }: any) {
  const locked = role === 'admin'
  const [form, setForm] = useState<any>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [payGroups, setPayGroups] = useState<any[]>([])
  useEffect(() => { sb.from('pay_groups').select('id,name').order('id').then((r: any) => setPayGroups(r.data || [])) }, [sb])
  const groupNames = [...new Set([...(groupOptions || []), ...(units || []).map((u: any) => String(u.parent_group || '').trim())].filter(Boolean))].sort((a: string, b: string) => a.localeCompare(b, 'th'))
  const splitNames = (value: any) => String(value || '').split('|').map(x => x.trim()).filter(Boolean)
  const extraGroups = splitNames(form?.extra_nursing_group_names)
  const extraUnits = splitNames(form?.extra_unit_names)
  const groupUnits = (units || []).filter((u: any) => String(u.parent_group || '').trim() === String(form?.nursing_group || '').trim())
  const extraGroupUnits = (units || []).filter((u: any) => extraGroups.includes(String(u.parent_group || '').trim()))
  const setExtraGroups = (values: string[]) => {
    const validUnits = (units || []).filter((u: any) => values.includes(String(u.parent_group || '').trim())).map((u: any) => String(u.name || '').trim())
    setForm((old: any) => ({ ...old, extra_nursing_group_names: values.join(' | '), extra_unit_names: splitNames(old?.extra_unit_names).filter((name: string) => validUnits.includes(name)).join(' | ') }))
  }
  const setExtraUnits = (values: string[]) => setForm((old: any) => ({ ...old, extra_unit_names: values.join(' | ') }))
  const changePosition = (position: string) => {
    const selected = (positions || []).find((p: any) => String(p.name || '').trim() === position)
    const pg = payGroups.find((g: any) => Number(g.id) === Number(selected?.pay_group))
    setForm((old: any) => ({ ...old, position, staff_group: pg?.name || '' }))
  }
  useEffect(() => {
    if (!form || !positions?.length || !payGroups.length) return
    const selected = positions.find((p: any) => String(p.name || '').trim() === String(form.position || '').trim())
    const pg = payGroups.find((g: any) => Number(g.id) === Number(selected?.pay_group))
    if (pg?.name && form.staff_group !== pg.name) setForm((old: any) => ({ ...old, staff_group: pg.name }))
  }, [form?.position, form?.staff_group, positions, payGroups])
  useEffect(() => {
    if (!form || !units?.length) return
    const currentUnit = units.find((u: any) => String(u.name || '').trim() === String(form.unit_name || '').trim())
    if (currentUnit?.parent_group && form.nursing_group !== currentUnit.parent_group) {
      setForm((old: any) => ({ ...old, nursing_group: currentUnit.parent_group }))
    }
  }, [form?.unit_name, form?.nursing_group, units])
  useEffect(() => {
    let alive = true
    const load = async () => {
      if (locked) {
        setMessage('บัญชีผู้ดูแลระบบไม่สามารถแก้ไขทะเบียนบุคลากรผ่านเมนูนี้ได้')
        return
      }
      const sourceRow = profile.staff_directory_id
      if (!sourceRow) { setMessage('บัญชีนี้ยังไม่ได้เชื่อมกับทะเบียนบุคลากร กรุณาติดต่อผู้ดูแลระบบเพื่อผูกข้อมูลก่อน'); return }
      const { data: result, error } = await sb.rpc('get_my_staff_directory')
      if (!alive) return
      const data = result?.staff || result
      if (error || !data || data.error) { setMessage(data?.error || 'โหลดข้อมูลทะเบียนบุคลากรไม่สำเร็จ กรุณาติดต่อผู้ดูแลระบบ'); return }
      setForm(data)
    }
    void load()
    return () => { alive = false }
  }, [sb, profile.staff_directory_id, locked])
  const set = (key: string, value: any) => setForm((old: any) => ({ ...old, [key]: value }))
  const field = (key: string, label: string, options?: string[]) => <label className="block space-y-1" key={key}><span className="field-label">{label}</span>{options ? <select className="inp w-full" value={form?.[key] ?? ''} disabled={locked} onChange={e => set(key,e.target.value)}><option value="">เลือก{label}</option>{options.map(x => <option key={x} value={x}>{x}</option>)}</select> : <input className="inp w-full" value={form?.[key] ?? ''} disabled={locked} onChange={e => set(key,e.target.value)} />}</label>
  const save = async () => {
    if (!form || locked) return
    if (![form.prefix,form.first_name,form.last_name,form.position,form.staff_group,form.staff_type,form.unit_name,form.nursing_group].every(x => String(x ?? '').trim())) { setMessage('กรุณากรอกชื่อ ตำแหน่ง กลุ่มบุคลากร ประเภทบุคลากร หน่วยงาน และกลุ่มงานให้ครบ'); return }
    setBusy(true); setMessage('')
    const payload = { prefix: String(form.prefix).trim(), first_name: String(form.first_name).trim(), last_name: String(form.last_name).trim(), position: String(form.position).trim(), staff_group: String(form.staff_group).trim(), staff_type: String(form.staff_type).trim(), unit_name: String(form.unit_name).trim(), extra_unit_names: String(form.extra_unit_names ?? '').trim() || null, nursing_group: String(form.nursing_group).trim(), extra_nursing_group_names: String(form.extra_nursing_group_names ?? '').trim() || null }
    const { data, error } = await sb.rpc('update_my_staff_directory', { p_payload: payload })
    if (!error && data?.success) {
      setMessage('บันทึกข้อมูลบุคลากรเรียบร้อยแล้ว'); reload?.()
    } else setMessage('บันทึกไม่สำเร็จ: ' + (error?.message || 'ระบบไม่ยืนยันการบันทึก'))
    setBusy(false)
  }
  if (!form) return <div className="space-y-4"><div className="card space-y-2"><h2 className="text-lg font-bold">แก้ไขข้อมูลส่วนตัว</h2><p>{message || (locked ? 'บัญชีผู้ดูแลระบบสามารถจัดการชื่อผู้ใช้และรหัสผ่านได้ที่ส่วนข้อมูลบัญชี' : 'กำลังโหลดข้อมูล…')}</p></div><AccountCredentialsPanel sb={sb} profile={profile} onUpdated={(nextUsername: string) => {}} /></div>
  return <div className="card space-y-4"><div><h2 className="text-lg font-bold">แก้ไขข้อมูลส่วนตัว</h2><p className="text-sm text-stone-600">ข้อมูลนี้เชื่อมกับทะเบียนบุคลากรของระบบ P4P</p></div>
    {locked && <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">บัญชีผู้ดูแลระบบไม่สามารถแก้ไขข้อมูลบุคลากรผ่านเมนูนี้ได้</p>}
    <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
      {field('prefix','คำนำหน้า', ['นาย','นาง','นางสาว','ว่าที่ร้อยตรี','ว่าที่ร้อยตรีหญิง'])}
      {field('first_name','ชื่อ')}{field('last_name','นามสกุล')}
      <label className="block space-y-1"><span className="field-label">ตำแหน่ง</span><select className="inp w-full" value={form.position || ''} disabled={locked} onChange={e => changePosition(e.target.value)}><option value="">เลือกตำแหน่ง</option>{[...new Set([...(positions||[]).map((p:any)=>String(p.name||'').trim()),String(form.position||'')].filter(Boolean))].sort((a:string,b:string)=>a.localeCompare(b,'th')).map((x:string) => <option key={x} value={x}>{x}</option>)}</select></label>
      <label className="block space-y-1"><span className="field-label">กลุ่มบุคลากร (กำหนดอัตโนมัติตามตำแหน่ง)</span><input className="inp w-full bg-stone-100" value={form.staff_group || ''} readOnly disabled /></label>
      {field('staff_type','ประเภทบุคลากร')}
      <label className="block space-y-1"><span className="field-label">กลุ่มงาน</span><select className="inp w-full" value={form.nursing_group || ''} disabled={locked} onChange={e => { const group = e.target.value; const available = (units || []).filter((u:any) => String(u.parent_group || '').trim() === group); setForm((old:any) => ({ ...old, nursing_group: group, unit_name: available.some((u:any) => u.name === old?.unit_name) ? old.unit_name : '' })) }}><option value="">เลือกกลุ่มงานก่อน</option>{groupNames.map((x:string) => <option key={x} value={x}>{x}</option>)}</select></label>
      <label className="block space-y-1"><span className="field-label">หน่วยงาน</span><select className="inp w-full" value={form.unit_name || ''} disabled={locked || !form.nursing_group} onChange={e => set('unit_name',e.target.value)}><option value="">{form.nursing_group ? 'เลือกหน่วยงานในกลุ่มงาน' : 'กรุณาเลือกกลุ่มงานก่อน'}</option>{[...new Set(groupUnits.map((u:any)=>String(u.name||'').trim()).filter(Boolean))].sort((a:string,b:string)=>a.localeCompare(b,'th')).map((x:string) => <option key={x} value={x}>{x}</option>)}</select></label>
      <label className="block space-y-1"><span className="field-label">กลุ่มงานเพิ่มเติม</span><select className="inp w-full min-h-24" multiple value={extraGroups} disabled={locked} onChange={e => setExtraGroups(Array.from(e.target.selectedOptions, o => o.value))}>{groupNames.filter((x:string) => x !== form.nursing_group).map((x:string) => <option key={x} value={x}>{x}</option>)}</select><span className="field-hint">เลือกได้หลายกลุ่มงาน (กด Ctrl หรือ Cmd ค้างไว้เพื่อเลือกหลายรายการ)</span></label>
      <label className="block space-y-1"><span className="field-label">หน่วยงานเพิ่มเติม</span><select className="inp w-full min-h-24" multiple value={extraUnits} disabled={locked || extraGroups.length === 0} onChange={e => setExtraUnits(Array.from(e.target.selectedOptions, o => o.value))}><option value="" disabled>{extraGroups.length ? 'เลือกหน่วยงานในกลุ่มงานเพิ่มเติม' : 'กรุณาเลือกกลุ่มงานเพิ่มเติมก่อน'}</option>{[...new Set(extraGroupUnits.map((u:any) => String(u.name || '').trim()).filter(Boolean))].sort((a:string,b:string) => a.localeCompare(b,'th')).map((x:string) => <option key={x} value={x}>{x}</option>)}</select><span className="field-hint">แสดงเฉพาะหน่วยงานในกลุ่มงานเพิ่มเติมที่เลือกไว้</span></label>
    </div>
    <p className="text-xs text-stone-500">บทบาทการอนุมัติไม่สามารถเปลี่ยนจากหน้านี้ได้ เพื่อป้องกันการเปลี่ยนสิทธิ์ด้วยตนเอง</p>
    {message && <p role="status" className="text-sm">{message}</p>}
    {!locked && <button className="btn" onClick={save} disabled={busy}>{busy ? 'กำลังบันทึก…' : 'บันทึกข้อมูลบุคลากร'}</button>}
    {!locked && <AccountCredentialsPanel sb={sb} profile={profile} onUpdated={(nextUsername: string) => setProfile((old: any) => ({ ...old, username: nextUsername }))} />}
  </div>
}

function AccountCredentialsPanel({ sb, profile, onUpdated }: any) {
  const [username, setUsername] = useState(String(profile?.username || ''))
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [success, setSuccess] = useState(false)
  const valid = /^[a-z0-9][a-z0-9._-]{2,29}$/.test(username.trim().toLowerCase())
  const changed = username.trim().toLowerCase() !== String(profile?.username || '').toLowerCase() || !!newPassword
  const save = async () => {
    if (!valid || !changed || !currentPassword || (newPassword && (newPassword.length < 6 || newPassword !== confirmPassword))) return
    setBusy(true); setMessage(''); setSuccess(false)
    try {
      const { data, error } = await sb.functions.invoke('p4p-update-credentials', { body: { username: username.trim().toLowerCase(), current_password: currentPassword, ...(newPassword ? { new_password: newPassword } : {}) } })
      if (error || data?.error) { let detail = data?.error || ''; if (!detail) { try { detail = (await error?.context?.json?.())?.error || '' } catch {} }; setMessage(detail || 'บันทึกข้อมูลบัญชีไม่สำเร็จ'); return }
      setSuccess(true); setMessage('บันทึกข้อมูลบัญชีเรียบร้อยแล้ว'); setCurrentPassword(''); setNewPassword(''); setConfirmPassword(''); onUpdated?.(data?.username || username.trim().toLowerCase()); await sb.auth.refreshSession()
    } catch { setMessage('เกิดข้อผิดพลาดในการเชื่อมต่อ กรุณาลองใหม่') } finally { setBusy(false) }
  }
  return <section className="card space-y-3"><div><h3 className="text-lg font-bold">ข้อมูลบัญชีผู้ใช้งาน</h3><p className="text-sm text-stone-600">เปลี่ยนชื่อผู้ใช้หรือรหัสผ่านได้ด้วยตนเอง</p></div>
    <label className="block space-y-1"><span className="field-label">ชื่อผู้ใช้ (Username)</span><input className="inp w-full" value={username} autoComplete="username" onChange={e => setUsername(e.target.value.toLowerCase())}/><span className="field-hint">ใช้ a–z, 0–9, จุด ขีดกลาง หรือขีดล่าง 3–30 ตัวอักษร</span></label>
    <label className="block space-y-1"><span className="field-label">รหัสผ่านปัจจุบัน (ยืนยันตัวตน)</span><input className="inp w-full" type="password" autoComplete="current-password" value={currentPassword} onChange={e => setCurrentPassword(e.target.value)}/></label>
    <div className="grid gap-3 sm:grid-cols-2"><label className="block space-y-1"><span className="field-label">รหัสผ่านใหม่ (ไม่เปลี่ยนให้เว้นว่าง)</span><input className="inp w-full" type="password" autoComplete="new-password" value={newPassword} onChange={e => setNewPassword(e.target.value)}/></label><label className="block space-y-1"><span className="field-label">ยืนยันรหัสผ่านใหม่</span><input className="inp w-full" type="password" autoComplete="new-password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)}/></label></div>
    {newPassword && newPassword.length < 6 && <p className="field-error">รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร</p>}{newPassword && confirmPassword && newPassword !== confirmPassword && <p className="field-error">รหัสผ่านใหม่ไม่ตรงกัน</p>}
    <p className="text-xs text-stone-500">ต้องยืนยันด้วยรหัสผ่านปัจจุบันก่อนบันทึก ระบบจะไม่แสดงรหัสผ่านเดิม</p>{message && <p role={success ? 'status' : 'alert'} className={success ? 'text-sm text-emerald-700' : 'text-sm text-red-700'}>{message}</p>}
    <button className="btn" disabled={busy || !valid || !changed || !currentPassword || (!!newPassword && (newPassword.length < 6 || newPassword !== confirmPassword))} onClick={save}>{busy ? 'กำลังบันทึก…' : 'บันทึกข้อมูลบัญชี'}</button></section>
}
function Main({ sb, session }: any) {
  const [profile, setProfile] = useState<any>(null); const [noProfile, setNoProfile] = useState(false); const [profileLoadError, setProfileLoadError] = useState('')
  const [people, setPeople] = useState<any[]>([]); const [acts, setActs] = useState<any[]>([]); const [units, setUnits] = useState<any[]>([])
  const [directoryUnitNames, setDirectoryUnitNames] = useState<string[] | null>(null)
  const [directoryGroupNames, setDirectoryGroupNames] = useState<string[]>([])
  const [positions, setPositions] = useState<any[]>([])
  const [actsVersion, setActsVersion] = useState(0)
  const reloadActs = () => setActsVersion(v => v + 1)
  const [month, setMonth] = useState(today().slice(0, 7)); const [tab, setTab] = useState(''); const [logPageActivation, setLogPageActivation] = useState(0)
  const [unit, setUnit] = useState<number | null>(null)
  const [reviewGroup, setReviewGroup] = useState('')
  const [myUnits, setMyUnits] = useState<number[]>([])
  // Hooks must run in the same order before any conditional return.
  const [showLogNotice, setShowLogNotice] = useState(false)
  const [mobileNav, setMobileNav] = useState(false)
  const [compactNav, setCompactNav] = useState(false)
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const [updateAvailable, setUpdateAvailable] = useState(false)
  const [latestBuildId, setLatestBuildId] = useState<string | null>(null)
  const [versionStatus, setVersionStatus] = useState<'checking' | 'latest' | 'outdated' | 'unavailable'>('checking')
  const [myLevel, setMyLevel] = useState(0); const [personLevel, setPersonLevel] = useState<Record<string, number>>({})
  useEffect(() => {
    if (!profile) return
    const initialTab = tab || (profile.role === 'admin' ? 'review' : profile.role === 'committee' ? 'activities' : 'log')
    if (initialTab === 'log') setShowLogNotice(true)
  }, [profile, tab, logPageActivation])
    const loadPeople = () => {
    // บุคลากรทั่วไปต้องเห็นเฉพาะระเบียนของตนเอง ไม่ต้องเรียก person_levels (ซึ่งเดิมคำนวณซ้ำทุกคน)
    if (profile?.role !== 'admin' && profile?.role !== 'head' && profile?.role !== 'group_head') {
      sb.from('people').select('*').eq('active', true).eq('user_id', session.user.id).order('name')
        .then((r: any) => setPeople(r.data || []))
      setPersonLevel({})
      return
    }
    sb.from('people').select('*').eq('active', true).order('name').then((r: any) => setPeople(r.data || []))
    sb.rpc('person_levels').then((r: any) => setPersonLevel(Object.fromEntries((r.data || []).map((x: any) => [x.person_id, Number(x.lvl)]))))
  }
  useEffect(() => {
    let alive = true
    // โหลดโปรไฟล์ก่อน แล้วจึงโหลดเฉพาะข้อมูลที่จำเป็นต่อบทบาท ลดคำขอพร้อมกันช่วงเข้าสู่ระบบ
    const loadProfileAndRoleData = async () => {
      let timeoutId: number | undefined
      try {
        const timeout = new Promise<never>((_, reject) => {
          timeoutId = window.setTimeout(() => reject(new Error('ระบบฐานข้อมูลตอบสนองช้าเกิน 60 วินาที กรุณากดลองอีกครั้ง หรือตรวจสอบการเชื่อมต่ออินเทอร์เน็ต')), 60000)
        })
        const request = sb.from('profiles').select('*').eq('user_id', session.user.id).maybeSingle()
        const r: any = await Promise.race([request, timeout])
        if (!alive) return
        if (r.error) throw r.error
        if (!r.data) { setNoProfile(true); return }
        const loadedProfile = r.data
        setProfile(loadedProfile)
        setUnit((loadedProfile.role === 'admin' || loadedProfile.role === 'group_head') ? null : (loadedProfile.unit_id ?? null))

        const isManager = ['admin', 'head', 'group_head'].includes(loadedProfile.role)
        const baseRequests: Promise<any>[] = [
          (isManager
            ? sb.from('units').select('*').order('id')
            : loadedProfile.unit_id != null
              ? sb.from('units').select('*').eq('id', loadedProfile.unit_id)
              : Promise.resolve({ data: [] })
          ).then((x: any) => { if (alive) setUnits(x.data || []) }),
          sb.from('positions').select('*').then((x: any) => { if (alive) setPositions(x.data || []) }),
          (async () => {
            let query = sb.from('people').select('*').eq('active', true)
            if (!isManager) query = query.eq('user_id', session.user.id)
            const x: any = await query.order('name')
            if (alive) setPeople(x.data || [])
          })()
        ]

        if (isManager) {
          baseRequests.push(
            sb.rpc('directory_unit_names').then((x: any) => {
              if (!alive) return
              if (x.error || !Array.isArray(x.data)) { console.error('โหลดรายชื่อหน่วยงานจาก staff_directory ไม่สำเร็จ', x.error); setDirectoryUnitNames(null); return }
              setDirectoryUnitNames([...new Set(x.data.map((v: any) => String(typeof v === 'string' ? v : v?.unit_name ?? Object.values(v || {})[0] ?? '').trim()).filter(Boolean))].sort((a: string, b: string) => a.localeCompare(b, 'th')))
            }),
            sb.from('staff_directory').select('nursing_group,extra_nursing_group_names').eq('active', true).then(({ data, error }: any) => {
              if (!alive || error) return
              const names = (data || []).flatMap((d: any) => [d.nursing_group, ...String(d.extra_nursing_group_names || '').split(/[|,;]/)])
                .map((v: any) => String(v || '').trim()).filter(Boolean)
              setDirectoryGroupNames([...new Set(names)].sort((a: string, b: string) => a.localeCompare(b, 'th')))
            }),
            sb.rpc('my_approval_level').then((x: any) => { if (alive) setMyLevel(Number(x.data || 0)) }),
            sb.rpc('my_units').then((x: any) => { if (alive) setMyUnits((x.data || []).map((v: any) => (typeof v === 'object' && v ? Object.values(v)[0] : v) as number)) }),
            sb.rpc('person_levels').then((x: any) => { if (alive) setPersonLevel(Object.fromEntries((x.data || []).map((v: any) => [v.person_id, Number(v.lvl)]))) })
          )
        } else {
          setPersonLevel({})
          setMyLevel(0)
          setMyUnits(loadedProfile.unit_id == null ? [] : [Number(loadedProfile.unit_id)])
        }
        await Promise.all(baseRequests)
      } catch (error: any) {
        console.error('โหลดโปรไฟล์ไม่สำเร็จ', error)
        if (alive) setProfileLoadError(error?.message || 'ไม่สามารถโหลดข้อมูลโปรไฟล์ได้')
      } finally {
        if (timeoutId !== undefined) window.clearTimeout(timeoutId)
      }
    }
    void loadProfileAndRoleData()
    return () => { alive = false }
  }, [sb, session.user.id])
  useEffect(() => {
    if (profile?.role === 'group_head' && profile?.nursing_group) setReviewGroup(String(profile.nursing_group).trim())
  }, [profile?.role, profile?.nursing_group])

  // ตรวจสอบเวอร์ชันจากไฟล์ที่สร้างใหม่ทุกครั้งที่ build โดยไม่พึ่ง cache ของ browser
  const checkForUpdate = useMemo(() => async () => {
    try {
      const response = await fetch('/version.json?check=' + Date.now(), { cache: 'no-store', headers: { 'Cache-Control': 'no-cache' } })
      if (!response.ok) { setVersionStatus('unavailable'); return }
      const latest = await response.json()
      if (latest?.buildId) {
        setLatestBuildId(String(latest.buildId))
        if (String(latest.buildId) !== CURRENT_BUILD_ID) { setUpdateAvailable(true); setVersionStatus('outdated') } else { setUpdateAvailable(false); setVersionStatus('latest') }
      } else setVersionStatus('unavailable')
    } catch (error) {
      setVersionStatus('unavailable')
      // การตรวจสอบเวอร์ชันล้มเหลวไม่ควรรบกวนการทำงานหลักของระบบ
      console.debug('P4P version check unavailable', error)
    }
  }, [])
  // เก็บ URL ให้สะอาด: ลบพารามิเตอร์ _v ที่ใช้บังคับโหลดใหม่ออกหลังหน้าโหลดเสร็จ (ไม่โหลดซ้ำ)
  useEffect(() => {
    const url = new URL(window.location.href)
    if (url.searchParams.has('_v')) { url.searchParams.delete('_v'); window.history.replaceState(null, '', url.pathname + url.search + url.hash) }
  }, [])
  const confirmForceUpdate = async () => {
    if (await appConfirm('ก่อนอัปเดต กรุณาตรวจสอบว่าบันทึกข้อมูลที่กำลังทำเรียบร้อยแล้ว\nต้องการล้างข้อมูลที่ค้างและโหลด P4P เวอร์ชันล่าสุดหรือไม่?')) await forceRefreshApp(latestBuildId)
  }
  useEffect(() => {
    void checkForUpdate()
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void checkForUpdate() }, 120000)
    const onFocus = () => void checkForUpdate()
    const onVisible = () => { if (document.visibilityState === 'visible') void checkForUpdate() }
    const onOnline = () => void checkForUpdate()
    // ครอบคลุมแท็บย่อยภายในหน้าต่าง ๆ เช่น แท็บสายงานในคลังกิจกรรม
    const onTabClick = (event: MouseEvent) => {
      const target = event.target
      if (target instanceof Element && target.closest('[role="tab"], [role="tablist"] button, button[aria-selected]')) void checkForUpdate()
    }
    window.addEventListener('focus', onFocus)
    window.addEventListener('online', onOnline)
    document.addEventListener('visibilitychange', onVisible)
    document.addEventListener('click', onTabClick, true)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('online', onOnline)
      document.removeEventListener('visibilitychange', onVisible)
      document.removeEventListener('click', onTabClick, true)
    }
  }, [checkForUpdate])
  // ตรวจสอบซ้ำทุกครั้งที่เปลี่ยนหน้า/แท็บในระบบ
  useEffect(() => { if (tab) void checkForUpdate() }, [tab, checkForUpdate])

  useEffect(() => { sb.from('activities').select('*').eq('active', true).order('code').then((r: any) => setActs(r.data || [])) }, [actsVersion])

  if (profileLoadError) return <div className="p-8 space-y-3"><p>ไม่สามารถโหลดข้อมูลโปรไฟล์ได้: {profileLoadError}</p><p>บัญชีของคุณยังไม่ถูกออกจากระบบ สามารถลองโหลดหน้าใหม่ได้ก่อน</p><div className="flex flex-wrap gap-2"><button className="btn" onClick={() => (() => { const freshUrl = new URL(window.location.href); freshUrl.searchParams.set('__p4p_refresh', CURRENT_BUILD_ID); window.location.replace(freshUrl.toString()) })()}>ลองโหลดอีกครั้ง</button><button className="btn sec" onClick={() => sb.auth.signOut({ scope: 'local' })}>กลับไปหน้าเข้าสู่ระบบ</button></div></div>
  if (noProfile) return <div className="p-8 space-y-3"><p>ไม่พบข้อมูลบัญชีของคุณในระบบ (บัญชีอาจถูกลบแล้ว) กรุณาออกจากระบบแล้วลงทะเบียนใหม่</p><button className="btn" onClick={() => sb.auth.signOut({ scope: 'local' })}>ออกจากระบบ</button></div>
  if (!profile) return <p className="p-8">กำลังโหลดโปรไฟล์…</p>
  const role = profile.role; const isRev = role === 'committee' || role === 'admin'; const isHeadRole = role === 'head' || role === 'group_head'
  const tabs = [...(role !== 'committee' ? [['log', 'บันทึกกิจกรรม']] : []), ...(isHeadRole || role === 'admin' ? [['certify', 'รับรองกิจกรรม']] : []), ...(isRev ? [['audit', 'คกก. P4P ตรวจสอบ']] : []), ...(isHeadRole || role === 'admin' ? [['manual', 'บันทึกคะแนนรายเดือน'], ['calculation', 'คำนวณเงิน'], ['review', 'สรุปรายงานหน่วยงาน']] : []), ...(role === 'admin' ? [['people', 'บุคลากร']] : []), ['activities', 'คลังกิจกรรม'], ['appeals', 'ประกาศผลและอุทธรณ์'], ...(role === 'admin' ? [['users', 'จัดการผู้ใช้'], ['settings', 'ตั้งค่า']] : []), ...((isHeadRole || role === 'committee' || (role === 'admin' && String(profile?.username || '').trim() === '11450')) ? [['funds', 'เงินกองกลาง/เงินผู้ไม่มีสิทธิ์']] : [])]
  const cur = tab || (role === 'admin' ? 'review' : role === 'committee' ? 'audit' : tabs[0]?.[0])  // แสดงเฉพาะหน่วยงานที่มีอยู่ใน staff_directory ล่าสุด และจับคู่ชื่อแบบตรงตัวกับ units
  // ไม่สร้าง/เปลี่ยน unit_id และไม่แก้หรือรวมข้อมูลในฐานข้อมูล
  // ซ่อนชื่อหน่วยงานเดิมเสมอ แม้โหลด staff_directory ไม่สำเร็จหรือมีข้อมูลเก่าค้างใน units
  const directoryUnits = units.filter(u => {
    const name = String(u.name || '').trim()
    return directoryUnitNames === null || directoryUnitNames.includes(name)
  }).slice().sort((a: any, b: any) => String(a.name || '').localeCompare(String(b.name || ''), 'th'))
  const allGroupNames = [...new Set([...units.map((u: any) => String(u.parent_group || '').trim()), ...directoryGroupNames].filter(Boolean))]
    .sort((a: string, b: string) => a.localeCompare(b, 'th'))
  const unitOptions = isHeadRole ? directoryUnits.filter(u => myUnits.includes(u.id) || (role === 'head' && u.id === profile.unit_id)) : isRev ? directoryUnits : directoryUnits.filter(u => u.id === profile.unit_id)
  // แอดมินกลาง P4P ใช้บัญชี 11450 เท่านั้น; บัญชี admin อื่นใช้สิทธิ์ตามบทบาทและขอบเขตหน่วยงาน
  const isCentralAdminAccount = role === 'admin' && String(profile?.username || '').trim() === '11450'
  const isExecutiveNurseLeader = !isCentralAdminAccount && (Number(profile?.staff_directory_id) === 2 || ['หัวหน้าพยาบาล','รักษาการหัวหน้าพยาบาล','หัวหน้าพยาบาล(รักษาการ)'].includes(String(profile?.position || '').normalize('NFC').replace(/[\s　]/g, '')))
  const scope = people.filter(p => (isCentralAdminAccount || Number(p.staff_directory_id ?? p.directory_source_row) !== 2) && (isCentralAdminAccount && cur === 'log' ? true : (role === 'admin' && cur === 'log' ? p.user_id === session.user.id : (isRev || isHeadRole ? (unit != null ? Number(p.unit_id) === Number(unit) : (cur === 'review' && !!reviewGroup && p.unit_id == null && String(p.org_role || '').includes('หัวหน้ากลุ่มงาน'))) : p.user_id === session.user.id))))
  const navIcons: Record<string, any> = { log: ClipboardList, manual: Coins, calculation: Calculator, activities: LibraryBig, certify: ShieldCheck, review: ClipboardCheck, people: Users, audit: Shield, users: Users, settings: Settings, personal: Users, funds: Coins, appeals: ClipboardCheck }
  const pageTitle = tabs.find(([k]) => k === cur)?.[1] || 'ภาพรวมระบบ'
  const navigation = <>{tabs.map(([k, l]) => { const Icon = navIcons[k] || LayoutDashboard; return <button type="button" key={k} title={compactNav ? l : undefined} onClick={() => { void checkForUpdate(); if (k === 'log') setLogPageActivation(v => v + 1); setTab(k); setMobileNav(false) }} className={'sidebar-link ' + (cur === k ? 'active' : '')}><Icon size={19} strokeWidth={1.9}/><span>{l}</span>{cur === k && <span className="sidebar-active-dot"/>}</button> })}</>
  return <MeCtx.Provider value={session.user.id}><AppDialogHost/><ApproverCtx.Provider value={{ role, level: myLevel, username: profile?.username, staffDirectoryId: profile?.staff_directory_id, position: profile?.position, orgRole: profile?.org_role, myUnits, personUser: Object.fromEntries(people.map((p: any) => [p.id, p.user_id])), personUnit: Object.fromEntries(people.map((p: any) => [p.id, p.unit_id])), personLevel }}><div className={'p4p-shell ' + (compactNav ? 'nav-compact' : '')}>
    {mobileNav && <button aria-label="ปิดเมนู" className="sidebar-scrim" onClick={() => setMobileNav(false)}/>}
    <aside className={'app-sidebar ' + (mobileNav ? 'mobile-open' : '')}>
      <div className="sidebar-brand"><img src="https://raw.githubusercontent.com/itnurse-swdcph/p4pcal/main/icon.png" alt="P4P" /><div className="sidebar-brand-copy"><strong>P4P Nursing</strong><span>SMART WORKFLOW</span></div><button className="sidebar-icon mobile-close" aria-label="ปิดเมนู" onClick={() => setMobileNav(false)}><X size={20}/></button></div>
      <div className="sidebar-org"><span className="sidebar-org-icon"><Building2 size={17}/></span><div><strong>กลุ่มการพยาบาล</strong><span>รพ.สมเด็จพระยุพราชสว่างแดนดิน</span></div></div>
      <div className="sidebar-section-label">เมนูหลัก</div><nav className="sidebar-navigation" aria-label="เมนูหลัก">{navigation}</nav>
      <div className="sidebar-bottom"><div className="sidebar-version">
        <div>P4P · Nursing Informatics</div>
        <div className="sidebar-build" title={`เวอร์ชันที่กำลังใช้: ${CURRENT_BUILD_ID}${latestBuildId ? `\nเวอร์ชันล่าสุดบนเซิร์ฟเวอร์: ${latestBuildId}` : ''}`}>
          เวอร์ชัน <code>{shortBuildId(CURRENT_BUILD_ID)}</code>
          {versionStatus === 'latest' && <span className="build-ok"> · เป็นล่าสุด</span>}
          {versionStatus === 'outdated' && <span className="build-old"> · มีใหม่ <code>{shortBuildId(latestBuildId)}</code></span>}
          {versionStatus === 'unavailable' && <span className="build-unknown"> · ตรวจไม่ได้</span>}
        </div>
        <button type="button" className="sidebar-build-force" onClick={() => void confirmForceUpdate()}>บังคับอัปเดต</button>
      </div></div>
      <button className="sidebar-collapse" title={compactNav ? 'ขยายเมนู' : 'ย่อเมนู'} aria-label={compactNav ? 'ขยายเมนู' : 'ย่อเมนู'} onClick={() => setCompactNav(v => !v)}><ChevronLeft size={18}/><span>{compactNav ? 'ขยายเมนู' : 'ย่อเมนู'}</span></button>
    </aside>
    <div className="p4p-main">
      <header className="app-topbar"><button className="sidebar-icon menu-toggle" aria-label="เปิดเมนู" onClick={() => setMobileNav(true)}><Menu size={22}/></button><div className="topbar-heading"><span className="topbar-eyebrow">P4P NURSING SYSTEM</span><h1>{pageTitle}</h1></div><div className="topbar-actions">
      {(role === 'head' && unitOptions.length > 1) && <label className="topbar-unit"><Building2 size={16}/><select className="inp" aria-label="หน่วยงาน" value={unit ?? ''} onChange={e => setUnit(e.target.value ? +e.target.value : null)}>{role === 'admin' && <option value="">เลือกหน่วยงานก่อน</option>}{unitOptions.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>}
      <NotificationBell sb={sb} userId={session.user.id} onOpenActivities={() => { if (role !== 'committee') { void checkForUpdate(); setLogPageActivation(v => v + 1); setTab('log') } }} />
      <div className="relative"><button type="button" className="flex items-center gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50" aria-haspopup="menu" aria-expanded={profileMenuOpen} onClick={() => setProfileMenuOpen(v => !v)}><span className="flex h-8 w-8 items-center justify-center rounded-full bg-teal-100 text-teal-800 font-bold">{(profile.full_name || profile.username || session.user.email || "U").trim().charAt(0)}</span><span className="max-w-40 truncate text-left">{profile.full_name || profile.username || session.user.email}</span><span aria-hidden="true">▾</span></button>{profileMenuOpen && <><button type="button" className="fixed inset-0 z-40 cursor-default" aria-label="ปิดเมนูบัญชี" onClick={() => setProfileMenuOpen(false)} /><div role="menu" className="absolute right-0 top-full z-50 mt-2 w-60 rounded-xl border border-stone-200 bg-white p-2 shadow-xl"><div className="border-b border-stone-100 px-3 py-2"><p className="truncate text-sm font-semibold text-stone-800">{profile.full_name || profile.username || session.user.email}</p><p className="text-xs text-stone-500">{ROLE_TH[role]}</p></div><button type="button" role="menuitem" className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-stone-700 hover:bg-stone-50" onClick={() => { setTab("personal"); setProfileMenuOpen(false); setMobileNav(false) }}><Users size={17}/>แก้ไขข้อมูลส่วนตัว</button><button type="button" role="menuitem" className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-red-700 hover:bg-red-50" onClick={() => sb.auth.signOut()}><LogOut size={17}/>ออกจากระบบ</button></div></>}</div>
      </div></header>
      {updateAvailable && <div role="status" className="mx-4 mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 shadow-sm">
        <div><strong>มี P4P เวอร์ชันใหม่พร้อมใช้งาน</strong><p className="mt-0.5 text-xs">กรุณาบันทึกงานที่กำลังทำให้เรียบร้อยก่อนกดอัปเดตระบบ</p></div>
        <button type="button" className="btn !bg-amber-700 hover:!bg-amber-800" onClick={() => void confirmForceUpdate()}>อัปเดตระบบ</button>
      </div>}
      <main className="app-content">
      {showLogNotice && cur === 'log' && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" role="presentation">
        <section role="alertdialog" aria-modal="true" aria-labelledby="log-notice-title" aria-describedby="log-notice-description" className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl space-y-4">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700"><CalendarDays size={26}/></span>
            <h2 id="log-notice-title" className="text-xl font-bold text-stone-900">แจ้งเตือนการบันทึกกิจกรรม P4P</h2>
          </div>
          <p id="log-notice-description" className="text-base leading-8 text-stone-700">การบันทึกกิจกรรม P4P บันทึกได้เฉพาะวันปฏิบัติงานที่เป็นวันทำการ เวร OT ไม่อนุญาตให้นำมาคิดกิจกรรม กรุณาตรวจสอบวันปฏิบัติงานก่อนบันทึกกิจกรรม ขอบคุณค่ะ</p>
          <div className="flex justify-end"><button type="button" className="btn" onClick={() => setShowLogNotice(false)}>รับทราบ</button></div>
        </section>
      </div>}


    {tabs.length === 0 && <p>บัญชีนี้ยังไม่มีสิทธิ์ใช้งาน</p>}
    {cur === 'personal' && <PersonalProfilePage sb={sb} profile={profile} role={role} units={directoryUnits} groupOptions={allGroupNames} positions={positions} session={session} reload={loadPeople} />}
    {cur === 'log' && (isExecutiveNurseLeader ? <div className="card border border-teal-200 bg-teal-50 text-teal-950 space-y-2"><h2 className="font-bold">ยกเว้นการบันทึกกิจกรรม P4P</h2><p>ตำแหน่งหัวหน้าพยาบาล/รักษาการหัวหน้าพยาบาลไม่ต้องบันทึกกิจกรรม และไม่อยู่ในรายการคำนวณหรือเอกสารเบิก P4P ของระบบนี้</p><p className="text-sm">สิทธิ์อนุมัติกิจกรรมตามหน้าที่ผู้บริหารยังคงใช้งานได้ตามปกติ</p></div> : role === 'staff' && scope.length === 0
      ? <div className="card">ยังไม่พบชื่อของคุณในรายชื่อบุคลากร — แจ้งหัวหน้างานให้เพิ่มชื่อ "{profile.full_name}" แล้วสมัครใหม่ หรือให้ผู้ดูแลผูกบัญชีให้</div>
      : <LogPage key={logPageActivation} units={units} sb={sb} people={scope} allPeople={people} unitOptions={unitOptions} defaultUnit={unit ?? profile.unit_id} acts={acts} positions={positions} month={month} setMonth={setMonth} canApprove={role !== 'staff'} reloadPeople={loadPeople} onActivitySaved={checkForUpdate} profileOrgRole={profile.org_role} currentUserId={session.user.id} currentUserStaffDirectoryId={profile.staff_directory_id} groupOptions={allGroupNames} isCentralAdminAccount={isCentralAdminAccount} />)}
    {(cur === 'certify' || cur === 'review') && (role === 'admin' || isHeadRole) && <div className="space-y-3">
      <div className="card space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1"><span className="field-label">กลุ่มงาน</span>
            <select className="inp w-full" value={reviewGroup} onChange={e => { const g = e.target.value; setReviewGroup(g); setUnit(null) }}>
              <option value="">เลือกกลุ่มงาน</option>
              {allGroupNames.map((g: string) => <option key={g} value={g}>{g}</option>)}
            </select>
          </label>
          <label className="block space-y-1"><span className="field-label">หน่วยงาน</span>
            <select className="inp w-full" value={unit ?? ''} disabled={!reviewGroup} onChange={e => setUnit(e.target.value ? Number(e.target.value) : null)}>
              <option value="">{reviewGroup ? 'เลือกหน่วยงาน' : 'กรุณาเลือกกลุ่มงานก่อน'}</option>
              {unitOptions.filter((u: any) => String(u.parent_group || '').trim() === reviewGroup).map((u: any) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </label>
        </div>
        <p className="text-xs text-stone-600">{role === 'admin' ? 'ผู้ดูแลระบบสามารถเลือกหน่วยงานได้ทั้งหมด' : 'แสดงเฉพาะหน่วยงานที่บัญชีของคุณได้รับมอบหมายให้รับผิดชอบ'}</p>
      </div>
      {reviewGroup && <MonthFilter month={month} setMonth={setMonth} description="เลือกเดือนสำหรับตรวจสอบ รับรอง และสรุปรายงานของกลุ่มงาน/หน่วยงาน" />}
      {reviewGroup ? (unit != null ? <ReviewPage profile={profile} units={units} sb={sb} people={scope} allPeople={people} unit={unit} month={month} acts={acts} positions={positions} canPrint={cur === 'review'} reportOnly={cur === 'review'} certificationOnly={cur === 'certify'} /> : cur === 'certify' ? <GroupHeadsCertification sb={sb} groupName={reviewGroup} people={people} month={month} acts={acts} /> : <GroupHeadsReport profile={profile} sb={sb} groupName={reviewGroup} people={scope} allPeople={people} month={month} positions={positions} units={units} acts={acts} />) : <div className="card text-center text-sm text-stone-600">กรุณาเลือกกลุ่มงานเพื่อแสดง{cur === 'certify' ? 'รายการรอรับรอง' : 'รายงานหน่วยงาน'}</div>}
    </div>}
    {cur === 'calculation' && <ManualP4PCalculation sb={sb} units={directoryUnits} unitOptions={unitOptions} defaultUnit={unit ?? profile.unit_id} month={month} setMonth={setMonth} canChooseUnit={role === 'admin'} profile={profile} />}
    {cur === 'manual' && <ManualP4PEntry sb={sb} units={directoryUnits} unitOptions={unitOptions} defaultUnit={unit ?? profile.unit_id} month={month} setMonth={setMonth} canChooseUnit={role === 'admin'} />}
    {cur === 'people' && <PersonnelPage sb={sb} positions={positions} units={directoryUnits} reload={loadPeople} />}
    {cur === 'users' && <UsersPage sb={sb} units={units} />}
    {cur === 'settings' && <SettingsPage sb={sb} />}
    {cur === 'appeals' && <P4PAppealsPage sb={sb} month={month} setMonth={setMonth} profile={profile} people={people} />}
    {cur === 'funds' && <P4PFundManagement sb={sb} month={month} setMonth={setMonth} units={directoryUnits} isCentralAdmin={isCentralAdminAccount} canDecide={isCentralAdminAccount || role === 'committee'} canRequest={isCentralAdminAccount || isHeadRole} />}
    {cur === 'activities' && <ActivityLibrary myLine={positions.find((x: any) => x.name === profile.position)?.grp} seeAll={role !== 'staff'} sb={sb} acts={acts} positions={positions} isAdmin={role === 'admin'} reloadActs={reloadActs} />}
    {cur === 'audit' && <P4PCommitteePage sb={sb} month={month} setMonth={setMonth} isAdmin={role === 'admin'} isCentralAdminAccount={isCentralAdminAccount} currentUserId={session.user.id} PrintSheet={PrintSheet} appUnits={units} appPositions={positions} scoreBreakdown={scoreBreakdown} openEvidence={openEvidence} />}
      </main>
      <footer className="app-footer">{FOOTER_TEXT}</footer>
    </div>
  </div></ApproverCtx.Provider></MeCtx.Provider>
}

// PostgREST จำกัดผลลัพธ์ต่อคำขอ (ปกติ 1,000 แถว) จึงดึงเป็นช่วงจนครบ
async function fetchPages(mk: (from: number, to: number) => any) {
  const out: any[] = []
  for (let i = 0; ; i += 1000) {
    const { data, error } = await mk(i, i + 999)
    if (error) throw error
    if (!data) throw new Error('ไม่สามารถอ่านข้อมูลจากฐานข้อมูลได้')
    out.push(...data); if (data.length < 1000) break
  }
  return out
}
function useLogs(sb: any, month: string, personIds: string[] | null, unit?: number | null) {
  const [rows, setRows] = useState<any[]>([])
  const [n, setN] = useState(0)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  useEffect(() => {
    let alive = true
    const [a, b] = mRange(month)
    setLoading(true); setLoadError('')
    ;(async () => {
      try {
        // จำกัดการคำนวณไว้เฉพาะบุคลากรในหน่วยงานก่อนเรียก RPC
        // และคืนข้อมูลพร้อมรายละเอียดเสริมในคำขอเดียว เพื่อลดการคำนวณซ้ำจากการแบ่งหน้า 1,000 แถว
        let effectivePersonIds = personIds
        if (!effectivePersonIds && unit != null) {
          const { data: unitPeople, error: peopleError } = await sb.from('people').select('id').eq('unit_id', unit)
          if (peopleError) throw peopleError
          effectivePersonIds = (unitPeople || []).map((p: any) => String(p.id))
        }
        const { data: baseRows, error: logsError } = await sb.rpc('get_v_logs_month_json', {
          p_start: a,
          p_end: b,
          p_unit_id: unit || null,
          p_person_ids: effectivePersonIds || null
        })
        if (logsError) throw logsError
        if (!alive) return
        const rows = Array.isArray(baseRows) ? baseRows : []
        setRows(rows)
      } catch (error: any) {
        console.error('โหลดรายการกิจกรรมไม่สำเร็จ:', error)
        if (alive) { setRows([]); setLoadError(error?.message || 'เกิดข้อผิดพลาดในการโหลดข้อมูล กรุณาลองใหม่') }
      } finally { if (alive) setLoading(false) }
    })()
    return () => { alive = false }
  }, [month, n, unit, personIds?.join(',')])
  return [rows, () => setN(x => x + 1), { loading, error: loadError }] as const
}

function MonthFilter({ month, setMonth, description = 'เลือกเดือนที่ต้องการแสดงข้อมูล' }: any) {
  return <section className="card flex flex-wrap items-center justify-between gap-3 border border-teal-100 bg-teal-50/50" aria-label="ตัวกรองเดือน">
    <div className="flex items-center gap-2">
      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white text-teal-800"><CalendarDays size={19}/></span>
      <div><h2 className="text-sm font-bold text-stone-800">ช่วงเวลาการแสดงผล</h2><p className="text-xs text-stone-600">{description}</p></div>
    </div>
    <label className="flex min-w-[190px] items-center gap-2 text-sm font-semibold text-stone-700">
      <span className="whitespace-nowrap">เดือน</span>
      <input type="month" aria-label="เลือกเดือนที่ต้องการแสดงข้อมูล" className="inp w-full bg-white" value={month} onChange={e => e.target.value && setMonth(e.target.value)} />
    </label>
  </section>
}

// Cache ทะเบียนรายชื่อแยกตามกลุ่มงาน เพื่อลดการเรียก RPC ซ้ำเมื่อเปลี่ยนหน่วยงาน/เปิดหน้าใหม่
const directoryGroupStaffCache = new Map<string, { expiresAt: number; promise: Promise<any[]> }>()
function loadDirectoryGroupStaff(sb: any, groupName: string) {
  const key = String(groupName || '').trim()
  const cached = directoryGroupStaffCache.get(key)
  if (cached && cached.expiresAt > Date.now()) return cached.promise
  const promise = sb.rpc('directory_group_staff', { p_group_name: key }).then(({ data, error }: any) => {
    if (error) throw error
    return Array.isArray(data) ? data : []
  }).catch((error: any) => {
    directoryGroupStaffCache.delete(key)
    throw error
  })
  directoryGroupStaffCache.set(key, { expiresAt: Date.now() + 120_000, promise })
  return promise
}

function LogPage({ units, sb, people: peopleProp, allPeople, unitOptions, defaultUnit, acts, positions, month, setMonth, canApprove, reloadPeople, profileOrgRole, currentUserId, currentUserStaffDirectoryId, groupOptions = [], onActivitySaved, isCentralAdminAccount = false }: any) {
  const [recordingPolicy, setRecordingPolicy] = useState<any>({ emergency_enabled: false })
  const [showReturnedOnly, setShowReturnedOnly] = useState(false)
  useEffect(() => { sb.from('p4p_recording_policy').select('emergency_enabled').eq('id', true).maybeSingle().then(({ data }: any) => { if (data) setRecordingPolicy(data) }) }, [sb])
  const selectedMonthDate = new Date(`${month}-01T00:00:00`)
  const selectedMonthLabel = Number.isNaN(selectedMonthDate.getTime()) ? month : selectedMonthDate.toLocaleDateString('th-TH', { month: 'long', year: 'numeric' })
  const deadlineDate = new Date(selectedMonthDate.getFullYear(), selectedMonthDate.getMonth() + 1, 5)
  const deadlineLabel = Number.isNaN(deadlineDate.getTime()) ? '' : deadlineDate.toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' })
  const currentDate = new Date()
  const prevDate = new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1)
  const previousMonthKey = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`
  const selectedMonthClosed = month < previousMonthKey || (month === previousMonthKey && currentDate.getDate() >= 6)
  const picker = !!canApprove
  const me = useContext(MeCtx)
  const personRecords = useMemo(() => [...(allPeople || []), ...(peopleProp || [])].filter((p: any, i: number, arr: any[]) => arr.findIndex((x: any) => x.id === p.id) === i), [allPeople, peopleProp])
  // ดึงระเบียนเจ้าของบัญชีโดยตรงเป็น fallback กรณีข้อมูล people ในหน้าหัวหน้างาน/แอดมินยังโหลดไม่ครบ
  const [linkedOwnPerson, setLinkedOwnPerson] = useState<any>(null)
  const hasOwnPerson = personRecords.some((p: any) => p.user_id === currentUserId || (currentUserStaffDirectoryId != null && Number(p.staff_directory_id) === Number(currentUserStaffDirectoryId)))
  useEffect(() => {
    if (hasOwnPerson || !currentUserId) { setLinkedOwnPerson(null); return }
    let alive = true
    sb.from('people').select('*').eq('user_id', currentUserId).eq('active', true).maybeSingle()
      .then(({ data, error }: any) => { if (alive && !error) setLinkedOwnPerson(data || null) })
    return () => { alive = false }
  }, [sb, currentUserId, currentUserStaffDirectoryId, hasOwnPerson])
  const ownPerson = personRecords.find((p: any) => p.user_id === currentUserId) || (currentUserStaffDirectoryId != null ? personRecords.find((p: any) => Number(p.staff_directory_id) === Number(currentUserStaffDirectoryId)) : null) || linkedOwnPerson
  const [entryMode, setEntryMode] = useState<'self' | 'other'>(isCentralAdminAccount ? 'other' : 'self')
  const approver = useContext(ApproverCtx)
  const [printing, setPrinting] = useState(false) // หัวหน้า/แอดมิน: เลือกหน่วยงานและบุคลากรที่จะบันทึกให้
  const [uSel, setUSel] = useState<number | null>(defaultUnit ?? unitOptions?.[0]?.id ?? null)
  const [groupSel, setGroupSel] = useState<string>(() => (unitOptions || []).find((u: any) => u.id === (defaultUnit ?? unitOptions?.[0]?.id))?.parent_group || '')
  const [directoryStaff, setDirectoryStaff] = useState<any[]>([])
  const [locallyAddedPeople, setLocallyAddedPeople] = useState<any[]>([])
  const [selectingStaff, setSelectingStaff] = useState(false)
  const [peopleLoadError, setPeopleLoadError] = useState('')
  const [peopleLoading, setPeopleLoading] = useState(false)
  const people = useMemo(() => {
    if (!picker) return peopleProp
    if (entryMode === 'self') return ownPerson ? [ownPerson] : []
    const directoryIds = new Set(directoryStaff.map((d: any) => Number(d.source_row)))
    return [...(allPeople || []), ...locallyAddedPeople].filter((p: any, i: number, arr: any[]) =>
      arr.findIndex((x: any) => x.id === p.id) === i && (uSel ? Number(p.unit_id) === Number(uSel) : p.unit_id == null && directoryIds.has(Number(p.staff_directory_id)))
    )
  }, [picker, entryMode, ownPerson, allPeople, locallyAddedPeople, uSel, peopleProp, directoryStaff])
  const groupNames = useMemo(() => [...new Set([...(groupOptions || []), ...(unitOptions || []).map((u: any) => String(u.parent_group || '').trim())].filter(Boolean))].sort((a: string, b: string) => a.localeCompare(b, 'th')), [groupOptions, unitOptions])
  useEffect(() => {
    if (!picker || entryMode !== 'other' || !groupSel) { setDirectoryStaff([]); setPeopleLoadError(''); setPeopleLoading(false); return }
    let alive = true
    setPeopleLoading(true)
    setPeopleLoadError('')
    loadDirectoryGroupStaff(sb, groupSel).then((list) => {
      if (!alive) return
      const unitName = String((unitOptions || []).find((u: any) => u.id === uSel)?.name || '').trim()
      setDirectoryStaff(uSel ? list.filter((d: any) => String(d.unit_name || '').trim() === unitName) : list.filter((d: any) => !String(d.unit_name || '').trim()))
      setPeopleLoading(false)
    }).catch((error: any) => {
      if (!alive) return
      console.error('โหลดทะเบียนบุคลากรตามกลุ่มงานไม่สำเร็จ', error)
      setPeopleLoadError('โหลดทะเบียนบุคลากรของกลุ่มงานไม่สำเร็จ กรุณาลองใหม่อีกครั้ง')
      setDirectoryStaff([])
      setPeopleLoading(false)
    })
    return () => { alive = false }
  }, [picker, entryMode, groupSel, uSel, sb, unitOptions])
  const pickerPeople = useMemo(() => {
    if (!picker) return people
    const result = [...people]
    for (const d of directoryStaff) {
      // จับคู่กับระเบียนเดิมด้วย person_id จากฐานข้อมูล (ชื่อรูปแบบเดียวกับตอนลงทะเบียน) เพื่อไม่สร้างซ้ำ
      const fullName = d.full_name
      const match = result.find((p: any) => p.id === d.person_id) || result.find((p: any) => p.unit_id === uSel && String(p.name || '').trim() === fullName)
      if (match) { match.org_role = match.org_role || d.org_role; match.staff_directory_id = match.staff_directory_id || d.source_row } else result.push({ id: 'dir:' + d.source_row, directory_source_row: d.source_row, prefix: d.prefix, first_name: d.first_name, last_name: d.last_name, name: fullName, position: d.position, org_role: d.org_role, unit_id: uSel, active: true, fromDirectory: true })
    }
    return result.sort((a: any, b: any) => String(a.name).localeCompare(String(b.name), 'th'))
  }, [picker, entryMode, people, directoryStaff, uSel])
  const ids = useMemo(() => pickerPeople.filter((p: any) => !String(p.id).startsWith('dir:')).map((p: any) => p.id), [pickerPeople])
  const [rows, reload] = useLogs(sb, month, ids.length ? ids : (picker ? [] : null), picker && entryMode === 'self' ? null : uSel)
  const [pid, setPid] = useState<any>(picker ? '' : people[0]?.id); const [date, setDate] = useState(today()); const [code, setCode] = useState('')
  // วันที่ปฏิบัติงานและเดือนที่แสดงต้องเป็นเดือนเดียวกันเสมอ
  // เปลี่ยนเดือนจาก Headbar: คงเลขวันเดิมเท่าที่เดือนปลายทางรองรับ
  useEffect(() => {
    if (!month || !/^\d{4}-\d{2}$/.test(month) || date.slice(0, 7) === month) return
    const [year, mon] = month.split('-').map(Number)
    const wantedDay = Number(date.slice(8, 10)) || 1
    const lastDay = new Date(year, mon, 0).getDate()
    setDate(`${month}-${String(Math.min(wantedDay, lastDay)).padStart(2, '0')}`)
  }, [month])

  const [q, setQ] = useState(''); const [activityDropdownOpen, setActivityDropdownOpen] = useState(false); const [role, setRole] = useState(ROLES[2]); const [qty, setQty] = useState('1'); const [ev, setEv] = useState(''); const [subActivity, setSubActivity] = useState(''); const [evidenceFile, setEvidenceFile] = useState<File | null>(null); const [err, setErr] = useState(''); const [modalOpen, setModalOpen] = useState(false); const [duplicateRows, setDuplicateRows] = useState<any[]>([]); const [duplicateOpen, setDuplicateOpen] = useState(false); const [editTargetRow, setEditTargetRow] = useState<any>(null); const [supplementalTarget, setSupplementalTarget] = useState<any>(null); const [supplementalReason, setSupplementalReason] = useState('')
  const [notice, setNotice] = useState('')
  const [savingActivity, setSavingActivity] = useState(false)
  // Show immediate approval only after the loaded person-level map confirms the hierarchy; newly materialized directory staff trigger a refresh first.
  const canApproveImmediately = !!picker && !!pid && Object.prototype.hasOwnProperty.call(approver?.personLevel || {}, pid) && Object.prototype.hasOwnProperty.call(approver?.personUser || {}, pid) && canDecideRow(approver, me, { person_id: pid })
  const [shift, setShift] = useState('เช้า'); const [caps, setCaps] = useState<any>({ cap_shift_points: 90, cap_day_points: 180 })
  useEffect(() => { sb.from('app_settings').select('key,value').in('key', ['cap_shift_points', 'cap_day_points']).then((r: any) => setCaps(Object.fromEntries([['cap_shift_points', 90], ['cap_day_points', 180], ...(r.data || []).map((x: any) => [x.key, Number(x.value)])]))) }, [])
  useEffect(() => { if (!picker && !pid && people[0]) setPid(people[0].id) }, [people])
  useEffect(() => { if (picker && entryMode === 'self') setPid(ownPerson?.id || ''); else if (picker && entryMode === 'other') setPid('') }, [picker, entryMode, ownPerson?.id])
  useEffect(() => { setQ('') }, [pid])
  // โหมดบันทึกของตนเองต้องยึด person_id ที่ผูกกับบัญชีโดยตรง ไม่พึ่งค่า pid จากตัวเลือกบุคลากร
  const effectivePid = picker && entryMode === 'self' ? (ownPerson?.id || '') : pid
  const person = pickerPeople.find((p: any) => String(p.id) === String(effectivePid)); const pos = positions.find((x: any) => x.name === person?.position)
  const codeRank = (c: string) => ({ ADM: 0, SVC: 1, ACD: 2 } as any)[String(c).slice(0, 3)] ?? 3
  const byCode = (a: any, b: any) => codeRank(a.code) - codeRank(b.code) || String(a.code).localeCompare(String(b.code))
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean)   // พิมพ์หลายคำได้ ต้องพบครบทุกคำ ในรหัส/กิจกรรมหลัก/กิจกรรมย่อย
  const selectedUnitName = String((unitOptions || []).find((u: any) => Number(u.id) === Number(person?.unit_id))?.name || '').trim()
  const isMedicalCenterStaff = selectedUnitName === 'ศูนย์เครื่องมือแพทย์'
  const isMedicalCenterOnly = (a: any) => String(a?.title || '').startsWith('[เฉพาะศูนย์เครื่องมือแพทย์]')
  const specialCrossLineUnits = ['งานการพยาบาลผู้ป่วยห้องผ่าตัด', 'งานการพยาบาลวิสัญญี']
  const isSpecialCrossLineNurse = pos?.grp === 'พยาบาล' && specialCrossLineUnits.includes(selectedUnitName)
  // งานจ่ายกลาง: อนุญาตเฉพาะ 3 ตำแหน่งนี้ให้ใช้กิจกรรมของ 2 สายงานที่กำหนด
  const centralSupplyPositions = ['พนักงานช่วยเหลือคนไข้', 'พนักงานประจำตึก', 'พนักงานบริการ']
  const isCentralSupplyCrossLine = selectedUnitName === 'งานจ่ายกลาง' && centralSupplyPositions.includes(String(person?.position || '').trim())
  const crossLineGroups = ['พยาบาล', 'ผู้ช่วยเหลือคนไข้', 'พนักงานประจำตึก']
  const eligibleActs = acts.filter((a: any) => ((!pos || a.eligible.includes(pos.grp)) || (isSpecialCrossLineNurse && crossLineGroups.some(g => a.eligible.includes(g))) || (isCentralSupplyCrossLine && ['ผู้ช่วยเหลือคนไข้', 'พนักงานประจำตึก'].some(g => a.eligible.includes(g)))) && (!isMedicalCenterOnly(a) || isMedicalCenterStaff))
  // แสดงกิจกรรมที่มีสิทธิ์เลือกทั้งหมดทันทีเมื่อเปิดช่อง และกรองตามคำค้นหาทันทีเมื่อเริ่มพิมพ์
  const list = eligibleActs.filter((a: any) => terms.every(t => [a.code, a.main_activity, a.title].join(' ').toLowerCase().includes(t))).sort(byCode)
  const act = acts.find((a: any) => a.code === code)
  const prev = act && pos ? act.minutes * Number(qty || 0) * pos.rate : 0
  const shown = effectivePid ? rows.filter((r: any) => String(r.person_id) === String(effectivePid)) : rows
  // หน้า "บันทึกกิจกรรม" ให้เจ้าของ person_id จัดการแบบร่างของตนเองได้โดยตรง
  // ไม่พึ่ง entered_by เพียงอย่างเดียว เพราะบางรายการเดิมอาจไม่มี entered_by ในข้อมูลที่อ่านจาก view
  const editableDraftPersonId = isCentralAdminAccount ? (effectivePid || null) : (effectivePid && (!picker || entryMode === 'self') ? effectivePid : null)
  // ใช้ข้อมูลบุคลากรและชุดรายการแบบเดียวกับหน้าสรุปรายบุคคลก่อนเปิดใบพิมพ์
  const printPerson = person ? (() => {
    const canonical = personRecords.find((p: any) => p.id === person.id || (person.person_id && p.id === person.person_id))
    return {
      ...(canonical || {}),
      ...person,
      name: person.name || canonical?.name,
      position: person.position || canonical?.position,
      org_role: person.org_role || canonical?.org_role,
      unit_id: person.unit_id ?? canonical?.unit_id,
      sub_unit: person.sub_unit || canonical?.sub_unit,
    }
  })() : null
  const printRows = printPerson ? rows.filter((r: any) =>
    r.person_id === printPerson.id || (printPerson.person_id && r.person_id === printPerson.person_id)
  ) : []
  // ในโหมดของตนเอง person_id ที่ผูกกับบัญชีเป็นขอบเขตข้อมูลสำหรับแสดงฉบับร่าง
  const myDrafts = shown.filter((r: any) => r.status === 'draft' && (r.entered_by === me || (picker && entryMode === 'self' && String(r.person_id) === String(ownPerson?.id))))
  const returnedRows = shown.filter((r: any) => ['pending', 'draft', 'rejected'].includes(String(r.status)) && String(r.reject_reason || '').trim() && (isCentralAdminAccount ? String(r.person_id) === String(effectivePid) : (r.entered_by === me || (ownPerson?.id && String(r.person_id) === String(ownPerson.id)))))
  const myRejected = returnedRows
  // เพดานคะแนนต่อเวรและต่อวัน (คำนวณตัดส่วนเกินที่ฐานข้อมูล ตรงนี้แสดงโควตาที่ใช้ไปแล้ว)
  const capS = Math.min(90, Number(caps.cap_shift_points) || 90), capD = Number(caps.cap_day_points) || 180
  const dayRows = rows.filter((r: any) => r.person_id === pid && r.work_date === date && r.status !== 'rejected')
  const usedShift = dayRows.filter((r: any) => r.shift === shift).reduce((t: number, r: any) => t + Number(r.shift_points || 0), 0)
  const dayUsed = dayRows.reduce((t: number, r: any) => t + Number(r.counted_points || 0), 0)
  const room = Math.max(0, Math.min(capS - usedShift, capD - dayUsed))
  const shiftName = shift === 'แสตนด์เช้า' ? 'แสตนด์เช้า' : 'เวร' + shift
  const chooseActivity = async (activity: any) => {
    setCode(activity.code); setErr('')
    if (String(activity?.title || '').startsWith('[เฉพาะศูนย์เครื่องมือแพทย์]') && !isMedicalCenterStaff) {
      setErr('กิจกรรมนี้ใช้ได้เฉพาะบุคลากรหน่วยงานศูนย์เครื่องมือแพทย์เท่านั้น')
      return
    }
    if (!pid) { setErr('กรุณาเลือกบุคลากรก่อน'); return }
    const { data, error } = await sb.from('logs')
      .select('id, person_id, work_date, activity_code, qty, status, evidence, sub_activity, evidence_image_path, parent_log_id, supplemental_reason')
      .eq('person_id', pid).eq('work_date', date).eq('activity_code', activity.code).eq('shift', shift)
      .order('id', { ascending: true })
    if (error) { setErr('ตรวจสอบรายการที่บันทึกไว้แล้วไม่สำเร็จ: ' + error.message); return }
    if (data?.length) {
      setDuplicateRows(data)
      setDuplicateOpen(true)
      setModalOpen(false)
      return
    }
    setDuplicateRows([])
    setQty('1'); setEv(''); setSubActivity(''); setEvidenceFile(null)
    setModalOpen(true)
  }
  const save = async (approveImmediately = false) => {
    setErr('')
    if (approveImmediately && !canApproveImmediately) { setErr('บัญชีนี้ไม่มีสิทธิ์รับรองกิจกรรมของบุคลากรที่เลือก'); return }
    setSavingActivity(true)
    if (!pid) { setSavingActivity(false); setErr('กรุณาเลือกบุคลากรก่อน'); return }
    if (!code || !act) { setSavingActivity(false); setErr('กรุณาค้นหาและเลือกกิจกรรม'); return }
    if (String(act?.title || '').startsWith('[เฉพาะศูนย์เครื่องมือแพทย์]') && !isMedicalCenterStaff) {
      setSavingActivity(false)
      setErr('บันทึกไม่ได้: กิจกรรมนี้ใช้ได้เฉพาะบุคลากรหน่วยงานศูนย์เครื่องมือแพทย์เท่านั้น')
      return
    }
    if (!qty || !Number.isInteger(Number(qty)) || Number(qty) <= 0) { setSavingActivity(false); setErr('กรุณาระบุจำนวนเป็นจำนวนเต็มตั้งแต่ 1 ขึ้นไป (ไม่รับทศนิยม)'); return }
    if (!subActivity.trim()) { setSavingActivity(false); setErr('กรุณากรอกกิจกรรมย่อย / รายละเอียดการดำเนินงานก่อนบันทึก'); return }
    if (supplementalTarget && supplementalReason.trim().length < 5) { setSavingActivity(false); setErr('กรุณาระบุเหตุผลการขอเพิ่มจำนวนอย่างน้อย 5 ตัวอักษร'); return }
    if (act.need_evidence && !ev.trim() && !evidenceFile) { setSavingActivity(false); setErr(`กิจกรรมนี้ต้องมีหลักฐาน: ${act.definition || 'กรุณาระบุเอกสารหรือแนบรูปถ่ายประกอบ'}`); return }
    // Check the total for this person, date and activity across all previously saved rows.
    // The database trigger performs the same validation as a final safeguard against concurrent requests.
    if (act.max_day !== null && act.max_day !== undefined && act.max_day !== '') {
      const { data: sameDayRows, error: limitQueryError } = await sb.from('logs')
        .select('qty')
        .eq('person_id', pid)
        .eq('work_date', date)
        .eq('activity_code', code)
      if (limitQueryError) { setSavingActivity(false); setErr('ตรวจสอบจำนวนสะสมต่อวันไม่สำเร็จ จึงยังบันทึกรายการไม่ได้ กรุณาลองใหม่: ' + limitQueryError.message); return }
      const alreadyLogged = (sameDayRows || []).reduce((sum: number, row: any) => sum + Number(row.qty || 0), 0)
      const requestedQty = Number(qty)
      const dailyLimit = Number(act.max_day)
      if (alreadyLogged + requestedQty > dailyLimit) {
        const remaining = Math.max(0, dailyLimit - alreadyLogged)
        setErr(`บันทึกไม่ได้: กิจกรรมนี้กำหนดไม่เกิน ${dailyLimit} ${act.uom || 'หน่วย'} ต่อวัน วันที่ ${formatThaiShortDate(date)} บันทึกสะสมไปแล้ว ${alreadyLogged} ${act.uom || 'หน่วย'} และกำลังเพิ่ม ${requestedQty} ${act.uom || 'หน่วย'} รวมเป็น ${alreadyLogged + requestedQty} เกินกำหนด เหลือบันทึกได้อีก ${remaining} ${act.uom || 'หน่วย'}`)
        setSavingActivity(false); return
      }
    }
    const { data: inserted, error } = await sb.from('logs').insert({ person_id: pid, work_date: date, activity_code: code, role: null, qty: +qty, evidence: ev.trim() || (evidenceFile ? 'แนบรูปถ่าย' : null), sub_activity: subActivity.trim() || null, shift, ...(supplementalTarget ? { parent_log_id: supplementalTarget.id, supplemental_reason: supplementalReason.trim() } : {}) }).select('id').single()
    if (error) {
      setSavingActivity(false);
      if (error.code === '23514' && /หมดเขตบันทึกย้อนหลัง/.test(error.message || '')) {
        setErr(error.message + ' หากมีความจำเป็น ให้ติดต่อผู้ดูแลระบบเพื่อพิจารณาเปิดโหมดฉุกเฉิน')
      } else if (error.code === '23514' && /ไม่สามารถบันทึกกิจกรรมล่วงหน้า/.test(error.message || '')) {
        setErr('ไม่สามารถบันทึกกิจกรรมในวันที่อนาคตได้')
      } else if (error.code === '23514' && /เกินจำนวนสูงสุดต่อวัน/.test(error.message || '')) {
        setErr('บันทึกไม่ได้: ' + error.message)
      } else {
        setErr(error.message)
      }
      return
    }
    if (evidenceFile && inserted?.id) {
      const safeName = evidenceFile.name.replace(/[^a-zA-Z0-9._-]/g, '_')
      const path = `${pid}/${inserted.id}/${crypto.randomUUID()}-${safeName}`
      const { error: uploadError } = await sb.storage.from('p4p-evidence').upload(path, evidenceFile, { contentType: evidenceFile.type, upsert: false })
      if (uploadError) { setSavingActivity(false); setErr(`บันทึกรายการแล้ว แต่แนบรูปไม่สำเร็จ: ${uploadError.message}`); reload(); return }
      const { error: pathError } = await sb.from('logs').update({ evidence_image_path: path }).eq('id', inserted.id)
      if (pathError) { setSavingActivity(false); setErr(`อัปโหลดรูปแล้ว แต่บันทึกการเชื่อมโยงรูปไม่สำเร็จ: ${pathError.message}`); reload(); return }
    }
    if (approveImmediately && inserted?.id) {
      const { error: pendingError } = await sb.from('logs').update({ status: 'pending' }).eq('id', inserted.id)
      if (pendingError) { setSavingActivity(false); setErr('บันทึกกิจกรรมแล้ว แต่ส่งเข้าขั้นตอนรับรองไม่สำเร็จ: ' + pendingError.message); reload(); return }
      const { error: approveError } = await sb.from('logs').update({ status: 'approved' }).eq('id', inserted.id)
      if (approveError) { setSavingActivity(false); setErr('บันทึกกิจกรรมและส่งเข้าคิวแล้ว แต่รับรองทันทีไม่สำเร็จ กรุณาให้ผู้มีสิทธิ์รับรองตรวจรายการ: ' + approveError.message); reload(); return }
    }
    setSavingActivity(false); setEv(''); setSubActivity(''); setEvidenceFile(null); setQty('1'); setQ(''); setCode(''); setActivityDropdownOpen(false); setErr(''); setModalOpen(false); setNotice(supplementalTarget ? 'บันทึกคำขอเพิ่มจำนวนเป็นแบบร่างแล้ว กรุณากดส่งให้ผู้มีสิทธิ์รับรอง โดยรายการต้นฉบับยังคงเดิม' : approveImmediately ? 'บันทึกและรับรองกิจกรรมให้บุคลากรที่เลือกเรียบร้อยแล้ว' : picker ? 'บันทึกเป็นแบบร่างแล้ว กิจกรรมยังไม่ถูกนับจนกว่าจะส่งให้ผู้มีสิทธิ์รับรอง' : 'บันทึกเป็นแบบร่างแล้ว กดปุ่ม "ส่ง" ในตารางเมื่อพร้อมให้หัวหน้ารับรอง (แบบร่างแก้ไขหรือลบได้ แต่เมื่อส่งแล้วจะล็อก)'); setSupplementalTarget(null); setSupplementalReason(''); reload(); onActivitySaved?.()
  }
  return <div className="space-y-4">
    <MonthFilter month={month} setMonth={setMonth} description="เลือกเดือนสำหรับบันทึก ตรวจสอบ และสรุปกิจกรรม P4P" />
    {!recordingPolicy.emergency_enabled && <div className={`rounded-lg border p-3 text-sm ${selectedMonthClosed ? 'border-red-300 bg-red-50 text-red-800' : 'border-teal-200 bg-teal-50 text-teal-900'}`} role="status">
      {selectedMonthClosed
        ? <b>ปิดรับบันทึกย้อนหลังของเดือน {selectedMonthLabel} แล้ว (กำหนดปกติไม่เกินวันที่ 5 ของเดือนถัดไป)</b>
        : <><b>แจ้งเตือนกำหนดบันทึกย้อนหลัง:</b> กิจกรรมของเดือน {selectedMonthLabel} บันทึกย้อนหลังได้ไม่เกินวันที่ 5 เดือนถัดไป ({deadlineLabel}) ตั้งแต่วันที่ 6 เป็นต้นไปจะไม่สามารถบันทึกย้อนหลังได้</>}
    </div>}
    <div className="space-y-3">
      {person && <div className="flex flex-wrap justify-end gap-2"><button type="button" className="btn sec" onClick={() => setPrinting(true)}><Printer size={16} className="inline mr-1 -mt-0.5" />พิมพ์ใบสรุปประจำเดือน (A4)</button><button type="button" className="btn" onClick={() => document.getElementById('saved-activity-table')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>ตรวจสอบรายการบันทึก</button></div>}
      {printing && printPerson && <PrintSheet sb={sb} person={printPerson} rows={printRows} month={month} units={units} positions={positions} onClose={() => setPrinting(false)} />}
      {myDrafts.length > 0 && <div className="flex flex-wrap items-center gap-3 rounded-lg border border-stone-300 bg-white p-3 text-sm"><span>แบบร่างที่ยังไม่ส่ง <b>{myDrafts.length}</b> รายการ (ยังไม่นับคะแนน)</span>
        <button type="button" className="btn" onClick={async () => { if (!(await appConfirm(`ส่ง ${myDrafts.length} รายการให้หัวหน้ารับรอง? เมื่อส่งแล้วจะแก้ไขหรือลบไม่ได้`))) return; const { error } = await sb.from('logs').update({ status: 'pending' }).in('id', myDrafts.map((r: any) => r.id)); if (error) appAlert('ส่งรายการไม่สำเร็จ: ' + error.message); else { setNotice(`ส่ง ${myDrafts.length} รายการให้หัวหน้ารับรองแล้ว`); reload() } }}>ส่งทั้งหมด ({myDrafts.length})</button></div>}
      <ActivitySummary sb={sb} rows={shown} person={person ? { ...person, org_role: person.org_role || profileOrgRole } : null} positions={positions} month={month} units={units} />
    </div>
    <div className="w-full max-w-5xl mx-auto mb-4">
      {myRejected.length > 0 && <button type="button" role="alert" aria-expanded={showReturnedOnly} aria-controls="saved-activity-table" onClick={() => { if (showReturnedOnly) { setShowReturnedOnly(false) } else { setShowReturnedOnly(true); window.setTimeout(() => document.getElementById("saved-activity-table")?.scrollIntoView({ behavior: "smooth", block: "start" }), 80) } }} className="w-full rounded-lg border-2 border-red-400 bg-red-50 p-3 text-left text-sm text-red-900 hover:bg-red-100 focus:outline-none focus:ring-2 focus:ring-red-500"><span className="flex items-center justify-between gap-3"><span><b>มีรายการกิจกรรมไม่อนุมัติ/ส่งกลับให้แก้ไขจำนวน {myRejected.length} รายการ</b><span className="mt-1 block">{returnedRows.some((r: any) => String(r.reject_reason || '').startsWith('แก้ไขแล้ว รอตรวจซ้ำ')) ? 'มีรายการที่แก้ไขแล้วและรอหัวหน้าตรวจซ้ำด้วย' : 'กรุณาตรวจสอบเหตุผลและแก้ไขรายการที่แจ้ง' } กดที่แถบนี้เพื่อ{showReturnedOnly ? 'แสดงรายการทั้งหมด' : 'ดูรายการที่ต้องดำเนินการ'}</span></span><span className="shrink-0 rounded-full bg-red-700 px-3 py-1 font-bold text-white">{showReturnedOnly ? 'ดูทั้งหมด' : 'ดูรายการ'}</span></span></button>}
    </div>
    <div className="card activity-entry-card w-full max-w-5xl mx-auto space-y-4">
      <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3"><div><p className="text-xs font-bold uppercase tracking-wide text-slate-500">P4P · ACTIVITY ENTRY</p><h2 className="text-lg font-bold text-slate-900">เพิ่มรายการกิจกรรม</h2><p className="mt-1 text-sm text-slate-600">กรอกข้อมูลตามลำดับ แล้วตรวจสอบก่อนบันทึก</p></div><span className="hidden sm:inline-flex rounded-md bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">แบบฟอร์มบันทึก</span></div>
      {picker && <>
        <label className="field-label">รูปแบบการบันทึกกิจกรรม</label>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button type="button" className={'rounded-xl border p-3 text-left ' + (entryMode === 'self' ? 'border-teal-600 bg-teal-50 text-teal-900 ring-1 ring-teal-600' : 'border-slate-200 bg-white')} onClick={() => { setEntryMode('self'); setErr(''); setGroupSel(''); setUSel(null) }}><span className="block font-semibold">บันทึกกิจกรรมของตนเอง</span><span className="mt-1 block text-xs">ดึงข้อมูลบุคลากรของบัญชีที่เข้าสู่ระบบอัตโนมัติ</span></button>
          <button type="button" className={'rounded-xl border p-3 text-left ' + (entryMode === 'other' ? 'border-teal-600 bg-teal-50 text-teal-900 ring-1 ring-teal-600' : 'border-slate-200 bg-white')} onClick={() => { setEntryMode('other'); setErr(''); setUSel(defaultUnit ?? unitOptions?.[0]?.id ?? null); setGroupSel((unitOptions || []).find((u: any) => u.id === (defaultUnit ?? unitOptions?.[0]?.id))?.parent_group || '') }}><span className="block font-semibold">บันทึกกิจกรรมให้คนอื่น</span><span className="mt-1 block text-xs">เลือกกลุ่มงาน หน่วยงาน และบุคลากรเป้าหมาย</span></button>
        </div>
        {entryMode === 'self' && !ownPerson && <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">ยังไม่พบระเบียนบุคลากรที่เชื่อมกับบัญชีนี้ จึงยังบันทึกกิจกรรมของตนเองไม่ได้ กรุณาให้ผู้ดูแลระบบผูกบัญชีกับทะเบียนบุคลากรก่อน</p>}
        {entryMode === 'other' && <>
        <label className="field-label">1. เลือกกลุ่มงาน</label>
        <select className="inp" value={groupSel} onChange={e => { setGroupSel(e.target.value); setUSel(null); setPid(''); setErr('') }}><option value="">— เลือกกลุ่มงาน —</option>{groupNames.map((g: string) => <option key={g} value={g}>{g}</option>)}</select>
        <label className="field-label">2. เลือกหน่วยงาน <span className="text-xs font-normal text-stone-500">(หากเป็นหัวหน้ากลุ่มงานที่ไม่มีหน่วยงาน ให้เว้นว่าง)</span></label>
        <select className="inp" value={uSel ?? ''} disabled={!groupSel} onChange={e => { setUSel(e.target.value ? +e.target.value : null); setPid(''); setErr('') }}><option value="">— ไม่เลือกหน่วยงาน / หัวหน้ากลุ่มงาน —</option>{(unitOptions || []).filter((u: any) => String(u.parent_group || '').trim() === groupSel).map((u: any) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
        <label className="field-label">3. เลือกชื่อบุคลากร</label>
        <select className="inp" value={pid} disabled={selectingStaff} onChange={async e => {
          const value = e.target.value; setErr(''); setPid(value)
          if (!value.startsWith('dir:')) return
          const d = directoryStaff.find((x: any) => String(x.source_row) === value.slice(4))
          if (!d) { setErr('ไม่พบข้อมูลบุคลากรในทะเบียน'); setPid(''); return }
          setSelectingStaff(true)
          const { data: newId, error } = await sb.rpc('ensure_person_from_directory', { p_source_row: d.source_row })
          if (error || !newId) { setSelectingStaff(false); setErr('เตรียมระเบียนบุคลากรเพื่อบันทึกกิจกรรมไม่สำเร็จ: ' + (error?.message || 'ไม่ทราบสาเหตุ')); setPid(''); return }
          const { data: inserted, error: readErr } = await sb.from('people').select('*').eq('id', newId).single()
          setSelectingStaff(false)
          if (readErr || !inserted) { setErr('อ่านระเบียนบุคลากรไม่สำเร็จ: ' + (readErr?.message || '')); setPid(''); return }
          setLocallyAddedPeople((prev: any[]) => [...prev, inserted])
          setPid(inserted.id)
          reloadPeople?.()
        }}><option value="">— เลือกบุคลากรในหน่วยงานนี้ —</option>{pickerPeople.map((p: any) => <option key={p.id} value={p.id}>{p.name} ({p.position}){p.fromDirectory ? ' · จากทะเบียนบุคลากร' : ''}</option>)}</select>
        {selectingStaff && <p className="text-xs text-teal-700">กำลังเตรียมระเบียนบุคลากร…</p>}
        {peopleLoading && <p className="text-xs text-teal-700">กำลังโหลดรายชื่อบุคลากร…</p>}
        {peopleLoadError && <p className="text-xs text-red-700">{peopleLoadError}</p>}
        {!peopleLoading && !peopleLoadError && !pickerPeople.length && <p className="text-xs text-stone-500">ไม่พบรายชื่อบุคลากรในกลุ่มงาน/หน่วยงานที่เลือกในทะเบียนบุคลากร</p>}
        </>}
      </>}
      {!picker && people.length > 1 && <select className="inp" value={pid} onChange={e => setPid(e.target.value)}>{people.map((p: any) => <option key={p.id} value={p.id}>{p.name} ({p.position})</option>)}</select>}
      <div className="grid grid-cols-2 gap-3">
        <label className="field-label">วันที่ปฏิบัติงาน <span className="required-mark">*</span><input type="date" lang="th-TH" className="inp mt-1" value={date} onChange={e => { const nextDate = e.target.value; if (!nextDate) return; setDate(nextDate); setMonth(nextDate.slice(0, 7)) }} onKeyDown={e => e.preventDefault()} onPaste={e => e.preventDefault()} onDrop={e => e.preventDefault()} onClick={e => { try { (e.currentTarget as HTMLInputElement).showPicker() } catch {} }} aria-label="เลือกวันที่จากปฏิทินเท่านั้น" /></label>
        <label className="field-label">เวรที่ปฏิบัติ<select className="inp mt-1" value={shift} onChange={e => setShift(e.target.value)}>{SHIFTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      </div>
      {pid && <p role="status" className={'text-xs ' + (room <= 0 ? 'text-amber-800 font-bold' : 'text-stone-600')}>วันที่ {formatThaiShortDate(date)} · {shiftName}ใช้ {nf(usedShift)}/{nf(capS, 0)} คะแนน · รวมทั้งวัน {nf(dayUsed)}/{nf(capD, 0)}{room <= 0 && ' · เต็มเพดาน บันทึกเพิ่มได้แต่ไม่นับคะแนน'}</p>}
      <div className="activity-step-grid"><div className="space-y-1 relative"><label className="field-label" htmlFor="activity-search">เลือกกิจกรรม</label><input id="activity-search" className="inp" autoComplete="off" placeholder="คลิกเพื่อเลือกรายการ หรือพิมพ์เพื่อค้นหา" value={q} onFocus={() => setActivityDropdownOpen(true)} onClick={() => setActivityDropdownOpen(true)} onBlur={() => setActivityDropdownOpen(false)} onChange={e => { setQ(e.target.value); setActivityDropdownOpen(true) }} onKeyDown={e => { if (e.key === 'Escape') setActivityDropdownOpen(false); if (e.key === 'ArrowDown') setActivityDropdownOpen(true) }} aria-expanded={activityDropdownOpen} aria-controls="activity-options-list" role="combobox" aria-autocomplete="list" />
        {activityDropdownOpen && <div id="activity-options-list" className="act-list absolute left-0 right-0 top-full z-30 mt-1 max-h-80 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl" role="listbox" aria-label="เลือกกิจกรรม">
          {list.map((a: any) => <button type="button" key={a.code} role="option" aria-selected={code === a.code} title={[a.main_activity, a.title].filter(Boolean).join(' › ')} onMouseDown={e => e.preventDefault()} onClick={() => { setQ([a.code, a.title].filter(Boolean).join(' — ')); setActivityDropdownOpen(false); void chooseActivity(a) }} className={'act-item' + (code === a.code ? ' on' : '')}><span className="act-code">{a.code}</span><span className="act-body">{a.main_activity && <span className="act-main">{a.main_activity}</span>}<span className="act-title">{a.title}</span></span><span className="act-uom">{a.minutes} นาที/{a.uom}</span></button> )}
          {!list.length && <p className="p-4 text-sm text-slate-500">ไม่พบกิจกรรมที่ตรงกับคำค้นหาหรือสิทธิ์ของตำแหน่งนี้</p>}
          <div className="border-t border-slate-100 p-2 text-xs text-slate-500">{list.length} รายการ · คลิกกิจกรรมเพื่อเลือก</div>
        </div>}
      </div></div>
      {act && <div className="rounded-xl border border-teal-100 bg-teal-50 p-3 text-sm"><b className="text-teal-900">เลือกแล้ว: {act.code} {[act.main_activity, act.title].filter(Boolean).join(' › ')}</b><p className="mt-1 text-xs text-teal-900">กดรายการกิจกรรมเพื่อเปิดแบบฟอร์มกรอกข้อมูล</p></div>}
      {duplicateOpen && act && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-3 sm:p-6" role="dialog" aria-modal="true" aria-labelledby="duplicate-activity-title"><div className="w-full max-w-3xl max-h-[88dvh] overflow-y-auto overscroll-contain rounded-2xl bg-white p-3 shadow-2xl sm:p-5 space-y-3">
        <div className="flex items-start justify-between gap-3 border-b pb-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-amber-700">ตรวจพบรายการซ้ำ</p><h2 id="duplicate-activity-title" className="text-lg font-bold text-slate-900">กิจกรรมนี้บันทึกไปแล้ว</h2><p className="mt-1 text-sm text-slate-700">{act.code} {act.title}</p><p className="mt-1 text-sm font-semibold text-amber-800">รายการนี้บันทึกไปแล้วจำนวน {duplicateRows.reduce((sum: number, row: any) => sum + Number(row.qty || 0), 0)} {act.uom || 'หน่วย'} ในวันที่ {formatThaiShortDate(date)}</p></div><button type="button" className="rounded-lg border px-3 py-1.5 text-sm" onClick={() => setDuplicateOpen(false)}>ปิด</button></div>
        <p className="text-sm text-slate-700">ระบบไม่อนุญาตให้แก้ไขรายการที่รับรองแล้ว หากจำเป็นต้องเพิ่มจำนวน ให้สร้างคำขอเพิ่มแยกต่างหากและส่งรับรองตามลำดับเดิม</p>
        <div className="grid grid-cols-1 gap-2">{duplicateRows.map((row: any) => <article key={row.id} className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 text-sm"><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><b className="break-words">{row.activity_code} · {act.title}</b><p className="text-xs text-slate-600">วันที่ {formatThaiShortDate(row.work_date)} · เวร{row.shift || 'ไม่ระบุ'}</p></div><span className="shrink-0 rounded-md bg-slate-100 px-2 py-1 text-xs">{ST[row.status]?.[0] || row.status || 'ไม่ระบุ'}</span></div><div className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-2"><p>จำนวน: <b>{row.qty} {act.uom || 'หน่วย'}</b></p><p>หลักฐาน: {row.evidence || row.evidence_image_path ? <span className="text-teal-800">มี{row.evidence_image_path ? ' / รูปภาพ' : ''}</span> : 'ไม่มี'}</p></div>{row.parent_log_id && <p className="mt-1 text-xs font-semibold text-amber-800">คำขอเพิ่มจำนวน · อ้างอิงรายการ #{row.parent_log_id}</p>}{row.supplemental_reason && <p className="mt-1 break-words text-xs text-amber-800">เหตุผล: {row.supplemental_reason}</p>}{row.sub_activity && <p className="mt-1 whitespace-pre-wrap break-words text-xs text-slate-600">กิจกรรมย่อย: {row.sub_activity}</p>}<div className="mt-3 flex flex-wrap gap-2">{['pending', 'draft', 'rejected'].includes(String(row.status)) && <><button type="button" className="btn sec !py-1" onClick={() => { setDuplicateOpen(false); beginEdit(row) }}>แก้ไขข้อมูล</button>{['draft', 'rejected'].includes(String(row.status)) && <><button type="button" className="btn !py-1" onClick={async () => { await submitRows([row.id]); setDuplicateOpen(false) }}>ส่งใหม่</button><button type="button" className="btn sec !py-1 !text-red-700" onClick={async () => { if (await appConfirm('ยืนยันลบรายการนี้?')) { const { error } = await sb.from('logs').delete().eq('id', row.id).in('status', ['draft', 'rejected']); if (error) appAlert('ลบรายการไม่สำเร็จ: ' + error.message); else { setDuplicateRows((old: any[]) => old.filter(x => x.id !== row.id)); reload() } } }}>ลบ</button></>}</>}{row.parent_log_id ? <p className="text-xs font-semibold text-amber-800">{['draft','pending'].includes(String(row.status)) ? 'มีคำขอเพิ่มจำนวนนี้อยู่แล้ว' : 'คำขอเพิ่มจำนวนเดิม'}</p> : ['pending', 'approved'].includes(String(row.status)) && !duplicateRows.some((x: any) => Number(x.parent_log_id) === Number(row.id) && ['draft','pending'].includes(String(x.status))) && <button type="button" className="btn !py-1" onClick={() => { setSupplementalTarget(row); setSupplementalReason(''); setQty('1'); setEv(''); setSubActivity(''); setEvidenceFile(null); setErr(''); setDuplicateOpen(false); setModalOpen(true) }}>ขอเพิ่มจำนวน</button>}</div></article>)}</div>
        <div className="flex justify-end"><button type="button" className="btn sec" onClick={() => setDuplicateOpen(false)}>กลับ</button></div>
      </div></div>}
      {modalOpen && act && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-3 sm:p-6" role="dialog" aria-modal="true" aria-labelledby="activity-modal-title"><div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl sm:p-6 space-y-4"><div className="flex items-start justify-between gap-3 border-b pb-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-teal-700">{supplementalTarget ? 'คำขอเพิ่มจำนวนกิจกรรม' : 'บันทึกกิจกรรม P4P'}</p><h2 id="activity-modal-title" className="text-lg font-bold text-slate-900">{supplementalTarget ? 'ขอเพิ่มจำนวน · ' : ''}{act.code} {act.title}</h2><p className="mt-1 text-xs text-slate-600">{act.minutes} นาที/{act.uom}{act.max_day ? ` · สูงสุด ${act.max_day}/วัน` : ''}{act.max_month ? ` · ${act.max_month}/เดือน` : ''}</p><p className="mt-2 inline-flex items-center gap-2 rounded-lg bg-teal-50 px-3 py-1.5 text-sm font-semibold text-teal-900"><span aria-hidden="true">📅</span> วันที่บันทึก: {formatThaiShortDate(date)}</p></div><button type="button" className="rounded-lg border px-3 py-1.5 text-sm" onClick={() => { setModalOpen(false); setErr('') }}>ปิด</button></div>
      {supplementalTarget && <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2"><p className="font-bold text-amber-900">รายการต้นฉบับที่ส่งให้หัวหน้ารับรองแล้ว</p><p className="text-sm text-amber-900">จำนวนเดิม {supplementalTarget.qty} {act.uom || 'หน่วย'} · สถานะ{ST[supplementalTarget.status]?.[0] || supplementalTarget.status} · {formatThaiShortDate(supplementalTarget.work_date)} · เวร{supplementalTarget.shift || shift}</p><p className="text-xs text-amber-900">คำขอนี้เป็นรายการแยก ไม่แก้ไขรายการต้นฉบับ และจะยังไม่นับคะแนนจนกว่าจะรับรองครบตามลำดับ โดยหากรายการต้นฉบับยังรอรับรอง คำขอเพิ่มจะรับรองได้หลังรายการต้นฉบับผ่านก่อน</p></div>}
      {act.need_evidence ? <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-3"><p className="font-bold text-amber-900">หลักฐานที่ต้องใช้สำหรับกิจกรรมนี้ (จำเป็น)</p><p className="mt-1 whitespace-pre-wrap text-sm text-amber-950">{act.definition?.trim() || 'กรุณาตรวจสอบแนวทาง/เกณฑ์ P4P ของกิจกรรมนี้ และระบุหลักฐานอ้างอิงที่ตรวจสอบได้ก่อนบันทึก'}</p><p className="mt-2 text-xs text-amber-900">ต้องกรอกคำอธิบายหลักฐาน หรือแนบรูปถ่ายอย่างน้อย 1 อย่าง</p></div> : <div className="rounded-xl border border-slate-200 bg-slate-50 p-3"><p className="font-semibold text-slate-800">หลักฐานประกอบ</p><p className="text-sm text-slate-700">{act.definition?.trim() || 'หากมีเอกสารอ้างอิงหรือรูปถ่ายประกอบ สามารถระบุเพิ่มเติมได้'}</p></div>}
      
      <div className="space-y-1"><label className="field-label">วันที่ปฏิบัติงาน</label><input type="date" lang="th-TH" className="inp" value={date} onChange={e => setDate(e.target.value)} onKeyDown={e => e.preventDefault()} onPaste={e => e.preventDefault()} onDrop={e => e.preventDefault()} onClick={e => { try { (e.currentTarget as HTMLInputElement).showPicker() } catch {} }} aria-label="เลือกวันที่ปฏิบัติงานจากปฏิทินเท่านั้น" /></div>
      <div className="space-y-1"><label className="field-label">จำนวน <span className="uom-chip">หน่วยนับ: {act.uom}</span></label><div className="qty-wrap"><input type="number" min="1" step="1" inputMode="numeric" className="inp" value={qty} onChange={e => { const v = e.target.value; if (v === '' || /^\d+$/.test(v)) setQty(v) }} placeholder="ระบุจำนวนเต็ม" /><span className="qty-unit">{act.uom}</span></div></div>
      {supplementalTarget && <div className="space-y-1"><label className="field-label">เหตุผลที่ขอเพิ่มจำนวน <span className="required-mark">*</span></label><textarea className="inp min-h-20" required value={supplementalReason} onChange={e => setSupplementalReason(e.target.value)} placeholder="อธิบายความจำเป็นที่ต้องเพิ่มจำนวนจากรายการที่รับรองแล้ว" /><p className="field-hint">ระบุอย่างน้อย 5 ตัวอักษร เพื่อให้ผู้รับรองพิจารณาได้</p></div>}
      <div className="space-y-1"><label className="field-label">กิจกรรมย่อย / รายละเอียดการดำเนินงาน <span className="required-mark">*</span></label><textarea required aria-required="true" className="inp min-h-24" placeholder="จำเป็นต้องกรอก: ระบุชื่องานย่อย รายละเอียดสิ่งที่ทำ ผลลัพธ์ หรือขอบเขตงาน" value={subActivity} onChange={e => { setSubActivity(e.target.value); if (e.target.value.trim()) setErr('') }} /></div>
      <div className="space-y-1"><label className="field-label">รายละเอียดหลักฐาน {act.need_evidence && <span className="text-red-700">* จำเป็น</span>}</label><textarea className="inp min-h-24" placeholder={act.need_evidence ? 'ระบุหลักฐานตามรายการที่แสดงด้านบน เช่น เลขที่เอกสาร วันที่ ผู้รับรอง หรือชื่อเอกสาร' : 'ระบุเอกสารอ้างอิงหรือคำอธิบายหลักฐาน (ถ้ามี)'} value={ev} onChange={e => setEv(e.target.value)} /></div>
      <div className="space-y-1"><label className="field-label">แนบรูปถ่ายหลักฐาน {act.need_evidence && <span className="text-slate-600">(หรือกรอกรายละเอียดหลักฐานด้านบน)</span>}</label><input className="inp" type="file" accept="image/*" capture="environment" onChange={e => { const f = e.target.files?.[0] || null; if (f && (!f.type.startsWith('image/') || f.size > 5 * 1024 * 1024)) { setErr('กรุณาเลือกไฟล์รูปภาพ ขนาดไม่เกิน 5 MB'); e.target.value = ''; setEvidenceFile(null); return } setErr(''); setEvidenceFile(f) }} /><p className="field-hint">แนบรูปถ่ายได้ 1 รูปต่อรายการ ขนาดไม่เกิน 5 MB</p>{evidenceFile && <p className="text-xs text-teal-800">ไฟล์ที่เลือก: {evidenceFile.name}</p>}</div>
      <div className="rounded-lg bg-slate-50 p-3 text-sm">แต้มโดยประมาณ: <b>{nf(prev)}</b>{prev > room && <span className="text-amber-800"> · {shiftName} นับได้ไม่เกิน {nf(room)} คะแนน (ส่วนที่เกินเพดานไม่นับ)</span>}</div>
      {err && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" className="btn sec" disabled={savingActivity} onClick={() => { setModalOpen(false); setErr('') }}>ยกเลิก</button><button type="button" className="btn save-draft-btn" disabled={savingActivity || !pid || !code || !+qty} onClick={() => save(false)}>{savingActivity ? 'กำลังบันทึก…' : supplementalTarget ? 'บันทึกคำขอเพิ่มจำนวน' : 'บันทึก'}</button>{canApproveImmediately && !supplementalTarget && <button type="button" className="btn approve-now-btn" disabled={savingActivity || !pid || !code || !+qty} onClick={() => save(true)}>{savingActivity ? 'กำลังบันทึก…' : 'บันทึกและรับรอง'}</button>}</div></div></div>}
    </div>
    <div className="space-y-3">
      {notice && <p role="status" className="rounded-lg border border-teal-300 bg-teal-50 p-3 text-sm text-teal-900">{notice}</p>}

      <div id="saved-activity-table" className="scroll-mt-6"><LogTable sb={sb} rows={showReturnedOnly ? returnedRows : shown} reload={reload} onActivitySaved={onActivitySaved} canApprove={canApprove} showName={!effectivePid && people.length > 1} showAllDrafts={isCentralAdminAccount} ownerPersonId={editableDraftPersonId} draftsReadOnly={isCentralAdminAccount} centralAdminDelegate={isCentralAdminAccount} acts={acts} positions={positions} people={personRecords} month={month} setMonth={setMonth} editTargetRow={editTargetRow} clearEditTarget={() => setEditTargetRow(null)} /></div>
    </div>
  </div>
}

const DOMAINS = ['บริหาร', 'บริการ', 'วิชาการ']
const n2 = (v: any) => Number(v || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 })
const statusLabel = (st: any) => {
  const parts = [['approved', 'รับรองแล้ว'], ['pending', 'รอรับรอง'], ['rejected', 'ไม่รับรอง']].filter(([k]) => st[k] > 0)
  const total = st.approved + st.pending + st.rejected
  return parts.length === 1 ? parts[0][1] : parts.map(([k, l]) => `${l} ${st[k]}/${total}`).join(' · ')
}
// ใบสรุปผลงาน P4P รายบุคคล (A4) แสดงเป็นหน้าตัวอย่างก่อนพิมพ์ ผ่าน portal เพื่อให้สั่งพิมพ์เฉพาะใบนี้
function PrintSheet({ sb, person, rows: rowsIn, month, units, positions, onClose, autoPrint = false, leaveDataOverride = null }: any) {
  const rows = useMemo(() => (rowsIn || []).filter((r: any) => r.status === 'approved'), [rowsIn])
  const [head, setHead] = useState<any>(null)
  const [headLoaded, setHeadLoaded] = useState(false)
  const [leaveData, setLeaveData] = useState<any>({ personal_leave_days: 0, sick_leave_days: 0, annual_leave_days: 0 })
  const [leaveLoaded, setLeaveLoaded] = useState(false)
  useEffect(() => {
    const afterPrint = () => { document.body.classList.remove('print-individual-report'); onClose?.() }
    window.addEventListener('afterprint', afterPrint)
    return () => window.removeEventListener('afterprint', afterPrint)
  }, [onClose])
  useEffect(() => {
    let alive = true
    const staffId = person.staff_directory_id ?? person.directory_source_row
    setLeaveLoaded(false)
    if (leaveDataOverride != null) { setLeaveData(leaveDataOverride); setLeaveLoaded(true); return () => { alive = false } }
    if (!staffId) { setLeaveData({ personal_leave_days: 0, sick_leave_days: 0, annual_leave_days: 0 }); setLeaveLoaded(true); return () => { alive = false } }
    sb.from('p4p_monthly_leave').select('personal_leave_days,sick_leave_days,annual_leave_days')
      .eq('staff_directory_id', staffId).eq('month', month + '-01').maybeSingle()
      .then(({ data, error }: any) => { if (alive) { setLeaveData(!error && data ? data : { personal_leave_days: 0, sick_leave_days: 0, annual_leave_days: 0 }); setLeaveLoaded(true) } }).catch(() => { if (alive) { setLeaveData({ personal_leave_days: 0, sick_leave_days: 0, annual_leave_days: 0 }); setLeaveLoaded(true) } })
    return () => { alive = false }
  }, [sb, person.staff_directory_id, person.directory_source_row, month, leaveDataOverride])
  useEffect(() => {
    let alive = true
    sb.rpc('approver_print_details_of', { p_person: person.id }).then(({ data, error }: any) => {
      if (!alive) return
      if (error) { console.error('โหลดข้อมูลหัวหน้าผู้รับรองไม่สำเร็จ:', error); setHead(null); setHeadLoaded(true); return }
      const h = data?.[0]
      if (!h?.approver_name) { setHead(null); setHeadLoaded(true); return }
      const role = String(h.approver_org_role || '').trim()
      const unitName = String(h.approver_unit_name || '').trim()
      const groupName = String(h.approver_nursing_group || '').trim()
      const normalizedRole = role.replace(/\s+/g, '')
      const managerial = role.includes('หัวหน้ากลุ่มงาน')
        ? (groupName ? (groupName.includes('ผู้คลอด') ? 'รักษาการหัวหน้ากลุ่มงาน' + groupName.replace(/^กลุ่มงาน/, '') : 'หัวหน้ากลุ่มงาน' + groupName.replace(/^กลุ่มงาน/, '')) : role)
        : role.includes('หัวหน้างาน')
          ? (unitName && !role.includes(unitName) ? 'หัวหน้างาน' + unitName.replace(/^งาน/, '') : role)
          : role
      setHead({ name: h.approver_name, professional: h.approver_professional_position || '', managerial, label: role.includes('หัวหน้ากลุ่มงาน') ? 'หัวหน้ากลุ่มงาน' : role.includes('หัวหน้างาน') ? 'หัวหน้างาน' : 'หัวหน้าพยาบาล/รักษาการหัวหน้าพยาบาล' })
      setHeadLoaded(true)
    })
    return () => { alive = false }
  }, [sb, person.id])
  useEffect(() => {
    if (!autoPrint || !headLoaded || !leaveLoaded) return
    const frame = window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      document.body.classList.add('print-individual-report')
      window.print()
    }))
    return () => window.cancelAnimationFrame(frame)
  }, [autoPrint, headLoaded, leaveLoaded])
  const unit = units.find((u: any) => Number(u.id) === Number(person.unit_id))
  const monthStart = new Date(month + '-01T00:00:00')
  const dayCount = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0).getDate()
  const monthText = monthStart.toLocaleDateString('th-TH', { month: 'long' })
  const buddhistYear = monthStart.getFullYear() + 543
  const groupName = String(person.nursing_group || person.group_name || person.staff_group || '').trim() || String(unit?.parent_group || '').trim()
  const unitName = unit?.name || person.unit_name || person.sub_unit || ''
  const printInsurance = guaranteeForPosition(person.position, positions, person.org_role)
  const printRoleGuarantee = roleGuaranteeForPosition(person.position, positions, person.org_role)
  const printTotalCap = String(month || '').startsWith('2026-10') ? printInsurance + 10 : printInsurance * 1.5
  const printActivityCap = Math.max(0, printTotalCap - printRoleGuarantee)
  const groups = useMemo(() => {
    const map = new Map<string, any>()
    rows.forEach((r: any) => {
      const key = String(r.activity_code || '')
      const item = map.get(key) || { code: key, title: r.title || key, uom: r.uom || '', minutes: Number(r.minutes || 0), rate: Number(r.rate || 0), days: {}, qty: 0, points: 0 }
      const day = Number(String(r.work_date || '').slice(8, 10))
      if (day >= 1 && day <= 31) item.days[day] = (item.days[day] || 0) + Number(r.qty || 0)
      item.qty += Number(r.qty || 0)
      item.points += Number(r.counted_points || 0)
      map.set(key, item)
    })
    const order: Record<string, number> = { บริหาร: 0, บริการ: 1, วิชาการ: 2 }
    return [...map.values()].sort((a, b) => {
      const ar = rows.find((r: any) => r.activity_code === a.code)
      const br = rows.find((r: any) => r.activity_code === b.code)
      return (order[ar?.domain] ?? 9) - (order[br?.domain] ?? 9) || a.code.localeCompare(b.code, 'th')
    })
  }, [rows])
  const startPrint = () => {
    document.body.classList.add('print-individual-report')
    // เรียกจากการคลิกปุ่มโดยตรง เพื่อให้เบราว์เซอร์เปิด print dialog ได้แน่นอน
    window.print()
  }
  return createPortal(<div className="print-overlay">
    <div className="print-toolbar no-print">
      <span className="text-sm text-stone-600 mr-auto self-center">ตัวอย่างเอกสาร A4 แนวนอน · แสดงเฉพาะรายการที่ผ่านการรับรอง</span>
      <button className="btn" disabled={!leaveLoaded} onClick={startPrint}><Printer size={16} className="inline mr-1 -mt-0.5" />{leaveLoaded ? "พิมพ์" : "กำลังโหลดข้อมูล…"}</button>
      <button className="btn sec" onClick={onClose}>ปิด</button>
    </div>
    <div className="print-sheet ps-individual-landscape">
      <table className="pt ps-individual-table" style={{ ['--ps-act-w' as any]: `${(283 - 83 - dayCount * 4.6).toFixed(1)}mm` }}>
        <colgroup>
          <col className="ps-c-no" />
          <col className="ps-c-act" />
          <col className="ps-c-uom" />
          <col className="ps-c-min" />
          <col className="ps-c-rate" />
          <col className="ps-c-work" />
          <col className="ps-c-adj" />
          {Array.from({ length: dayCount }, (_, i) => <col key={i} className="ps-c-day" />)}
          <col className="ps-c-sum" />
          <col className="ps-c-sum" />
        </colgroup>
        <thead>
          <tr className="ps-repeat-heading"><th colSpan={dayCount + 9}><h1 className="ps-title">แบบบันทึกคะแนนผลการปฏิบัติงานรายบุคคล โรงพยาบาลสมเด็จพระยุพราชสว่างแดนดิน</h1></th></tr>
          <tr className="ps-repeat-meta"><th colSpan={dayCount + 9}><div className="ps-meta"><div>{groupName || '................................'} &nbsp;&nbsp; {unitName || '................................'} &nbsp;&nbsp; ประจำเดือน {monthText} พ.ศ. {buddhistYear}</div><div className="ps-person-meta"><span>ชื่อ-สกุล {person.name || '................................'}</span> &nbsp;&nbsp; <span>ตำแหน่ง {person.position || '................................'}</span> &nbsp;&nbsp; <span>ระดับการบริหาร {String(person.org_role || '').includes('หัวหน้ากลุ่มงาน') ? 'หัวหน้ากลุ่มงาน' : String(person.org_role || '').includes('หัวหน้างาน') ? 'หัวหน้างาน' : '—'}</span></div></div></th></tr>
          <tr className="ps-repeat-leave"><th colSpan={dayCount + 9}><div className="ps-leave-row">ลากิจ = {Number(leaveData.personal_leave_days || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 })} วัน &nbsp;&nbsp; ลาป่วย = {Number(leaveData.sick_leave_days || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 })} วัน &nbsp;&nbsp; ลาพักผ่อน = {Number(leaveData.annual_leave_days || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 })} วัน</div></th></tr>
          <tr>
          <th rowSpan={2}>ลำดับ</th><th rowSpan={2}>กิจกรรม</th><th rowSpan={2}>หน่วยนับ</th><th rowSpan={2}>เวลา<br/>(นาที)</th><th rowSpan={2}>คะแนน/<br/>นาที</th><th rowSpan={2}>ค่างาน</th><th rowSpan={2}>คะแนน<br/>ปรับ</th><th colSpan={dayCount}>วันที่</th><th rowSpan={2}>รวม<br/>หน่วย</th><th rowSpan={2}>รวม<br/>แต้ม</th>
          </tr><tr>{Array.from({length:dayCount},(_,i)=><th key={i} className="ps-day-cell">{i+1}</th>)}</tr>
        </thead>
        <tbody>
          {groups.map((g: any,i: number)=><tr key={g.code}>
            <td className="c">{i+1}</td><td className="ps-activity-name">{g.title}</td><td className="c">{g.uom || '—'}</td><td className="r">{nf(g.minutes,0)}</td><td className="r">{nf(g.rate,3)}</td><td className="r">1</td><td className="r">{nf(g.minutes*g.rate)}</td>
            {Array.from({length:dayCount},(_,d)=><td key={d} className={'r ps-day-cell' + (g.days[d+1] && n2(g.days[d+1]).length >= 4 ? ' ps-day-long' : '')}>{g.days[d+1] ? n2(g.days[d+1]) : ''}</td>)}
            <td className="r">{n2(g.qty)}</td><td className="r">{nf(g.points)}</td>
          </tr>)}
          {!groups.length && <tr><td colSpan={dayCount+9} className="c">ไม่มีรายการกิจกรรมที่ผ่านการรับรองในเดือนนี้</td></tr>}
          {groups.length>0 && <>
            <tr className="b"><td colSpan={dayCount+7} className="r">รวมคะแนนที่คีย์ทั้งหมด</td><td className="r">{n2(groups.reduce((v,g)=>v+g.qty,0))}</td><td className="r">{nf(groups.reduce((v,g)=>v+g.points,0))}</td></tr>
            <tr className="b"><td colSpan={dayCount+8} className="r">คะแนนปรับตามเงื่อนไข</td><td className="r">{nf(Math.min(groups.reduce((v,g)=>v+g.points,0), printActivityCap))}</td></tr>
          </>}
        </tbody>
      </table>
      <div className="ps-certification">ขอรับรองว่าผู้มีรายนามข้างต้นได้ปฏิบัติงานจริง</div>
      <div className="ps-single-sign">
        <div>ลงชื่อ ........................................................</div>
        <div className="ps-sign-name">({head?.name || '................................................'})</div>
        <div>{head?.professional || '................................................'}</div>
        <div>{head?.managerial || head?.label || 'หัวหน้าผู้รับรอง'}</div>
      </div>
    </div>
  </div>, document.body)
}

function guaranteeForPosition(position: any, positions: any[] = [], orgRole?: any) {
  const name = String(position || '').replace(/\s+/g, '').trim()
  return Number(positions.find((x: any) => String(x.name || '').replace(/\s+/g, '').trim() === name)?.guarantee || 0)
}
function roleGuaranteeForPosition(position: any, positions: any[] = [], orgRole?: any) {
  const name = String(position || '').replace(/\s+/g, '').trim()
  const pos = positions.find((x: any) => String(x.name || '').replace(/\s+/g, '').trim() === name)
  if (Number(pos?.pay_group || 0) !== 1 && !name.includes('พยาบาลวิชาชีพ')) return 0
  const role = String(orgRole || '').replace(/\s+/g, '').trim()
  if (role.includes('หัวหน้ากลุ่มงาน') || name.includes('หัวหน้ากลุ่มงาน')) return 240
  if (role.includes('หัวหน้างาน') || name.includes('หัวหน้าหอผู้ป่วย') || name.includes('หัวหน้างาน')) return 120
  return 0
}
function scoreBreakdown(position: any, positions: any[] = [], orgRole?: any, activityPoints = 0, month?: string, unitName?: string) {
  const insurance = guaranteeForPosition(position, positions, orgRole)
  const roleGuarantee = roleGuaranteeForPosition(position, positions, orgRole)
  const rawActivityPoints = Math.max(0, Number(activityPoints || 0))
  // ตุลาคม 2569: พยาบาลงานการพยาบาลไตเทียมใช้เพดานพิเศษ 1,600 คะแนน
  // บุคลากรอื่นใช้เพดานเดิมตามหลักเกณฑ์เดือนตุลาคม; เดือนอื่นใช้ 1.5 เท่าของแต้มประกัน
  const october2026 = /^2026-10(?:-|$)/.test(String(month || '').trim())
  const dialysisUnitOctober = october2026 && String(unitName || '').replace(/\s+/g, '').trim() === 'งานการพยาบาลไตเทียม' && String(position || '').includes('พยาบาล')
  const totalPerformanceCap = dialysisUnitOctober ? 1600 : october2026 ? insurance + 10 : insurance * 1.5
  const activityCap = Math.max(0, totalPerformanceCap - roleGuarantee)
  const cappedActivityPoints = Math.min(rawActivityPoints, activityCap)
  const rawPerformance = rawActivityPoints + roleGuarantee
  const performance = Math.min(rawPerformance, totalPerformanceCap)
  const excess = Math.max(0, performance - insurance)
  return { insurance, roleGuarantee, activityPoints: cappedActivityPoints, performance, excess, totalPerformanceCap }
}

function ActivitySummary({ sb, rows, person, positions, month, units = [] }: any) {
  const [payoutResult, setPayoutResult] = useState<any>(null)
  const [payGroups, setPayGroups] = useState<any[]>([])
  const [leaveData, setLeaveData] = useState<any>({ personal_leave_days: 0, sick_leave_days: 0, annual_leave_days: 0 })
  const calendarWorkingDays = useCalendarWorkingDays(sb, month)
  useEffect(() => {
    let alive = true
    sb.rpc('p4p_my_payout', { p_month: month + '-01' }).then(({ data, error }: any) => {
      if (alive) setPayoutResult(!error && data ? data : null)
    })
    sb.from('pay_groups').select('id,full_amount').order('id').then(({ data, error }: any) => {
      if (alive) setPayGroups(!error && Array.isArray(data) ? data : [])
    })
    const staffId = person?.staff_directory_id ?? person?.directory_source_row
    if (staffId) {
      sb.from('p4p_monthly_leave').select('personal_leave_days,sick_leave_days,annual_leave_days')
        .eq('staff_directory_id', staffId).eq('month', month + '-01').maybeSingle()
        .then(({ data, error }: any) => {
          if (!alive) return
          setLeaveData(!error && data ? data : { personal_leave_days: 0, sick_leave_days: 0, annual_leave_days: 0 })
        })
    } else {
      setLeaveData({ personal_leave_days: 0, sick_leave_days: 0, annual_leave_days: 0 })
    }
    return () => { alive = false }
  }, [sb, month, person?.id, person?.staff_directory_id, person?.directory_source_row])
  if (!person) return null
  const guarantee = guaranteeForPosition(person.position, positions, person.org_role)
  const roleGuarantee = roleGuaranteeForPosition(person.position, positions, person.org_role)
  // ประมาณการจากคะแนนที่แสดงในการ์ด "แต้มปฏิบัติงานที่ได้":
  // นับ pending + approved และตัดออกเฉพาะรายการที่ถูก rejected แล้ว
  const earned = (rows || []).filter((r: any) => r.status === 'pending' || r.status === 'approved').reduce((sum: number, r: any) => sum + Number(r.counted_points || 0), 0)
  const confirmed = (rows || []).filter((r: any) => r.status === 'approved').reduce((sum: number, r: any) => sum + Number(r.counted_points || 0), 0)
  const unitName = units.find((u: any) => Number(u.id) === Number(person.unit_id))?.name || person.unit_name || ''
  const scoring = scoreBreakdown(person.position, positions, person.org_role, earned, month, unitName)
  const displayedEarned = scoring.activityPoints
  const displayedConfirmed = scoreBreakdown(person.position, positions, person.org_role, confirmed, month, unitName).activityPoints
  const performanceTotal = scoring.performance
  const difference = performanceTotal - guarantee
  const positionInfo = (positions || []).find((x: any) => String(x.name || '').replace(/\s+/g, '').trim() === String(person.position || '').replace(/\s+/g, '').trim())
  const allocation = Number(payGroups.find((x: any) => Number(x.id) === Number(positionInfo?.pay_group))?.full_amount || 0)
  const leaveDays = Number(leaveData.personal_leave_days || 0) + Number(leaveData.sick_leave_days || 0) + Number(leaveData.annual_leave_days || 0)
  const eligibleWorkDays = calculateNetWorkDays((rows || []).filter((r: any) => r.status === 'approved'), calendarWorkingDays, leaveDays)
  const paymentEligible = eligibleWorkDays > 0
  const closed = payoutResult?.closed === true
  const payoutAvailable = payoutResult?.payout_available === true
  const estimatedPerformancePay = allocation > 0 ? basePayoutForMonth(month, allocation, performanceTotal, guarantee, paymentEligible) : null
  // งวดที่ปิดแล้วให้แสดงยอดจ่ายจริงจาก Snapshot (เงินฐาน + เงินเพิ่ม) ไม่ใช่เฉพาะเงินฐาน
  // ครอบคลุมหัวหน้ากลุ่มงานที่ไม่มี unit_id แต่มีสิทธิ์รับเงินเพิ่มจากแต้มส่วนเกิน
  const performancePay = closed && payoutAvailable && paymentEligible
    ? Number(payoutResult.total_amount || 0)
    : estimatedPerformancePay
  const extraPay = paymentEligible && payoutAvailable ? Number(payoutResult.extra_amount || 0) : 0
  const cards = [
    { label: 'แต้มประกัน', value: nf(guarantee), color: 'text-slate-900' },
    { label: 'แต้มการันตี', value: nf(roleGuarantee), color: 'text-slate-900' },
    { label: 'แต้มผลงานรวม', value: nf(performanceTotal), color: 'text-slate-900' },
    { label: 'แต้มปฏิบัติงานที่ได้', value: nf(displayedEarned), color: 'text-slate-900' },
    { label: 'แต้มที่ยืนยัน', value: nf(displayedConfirmed), color: 'text-emerald-700' },
    { label: 'แต้มส่วนต่าง', value: (difference > 0 ? '+' : '') + nf(difference), color: difference > 0 ? 'text-green-700' : difference < 0 ? 'text-red-700' : 'text-slate-700' },
    { label: 'จำนวนเงินตามผลงาน', value: performancePay !== null ? nf(performancePay) + ' บาท' : 'ไม่พบเกณฑ์ค่าตอบแทน', color: performancePay !== null ? 'text-emerald-700' : 'text-slate-700' },
    { label: 'เงินเพิ่มจากแต้มส่วนเกิน', value: !paymentEligible ? '0 บาท' : !closed ? 'รอปิดงวด' : payoutAvailable ? nf(extraPay) + ' บาท' : 'รอตรวจสอบข้อมูล', color: paymentEligible && closed && payoutAvailable ? 'text-emerald-700' : 'text-slate-700' }
  ]
  return <div className="space-y-1" aria-label="สรุปแต้มและเงินเพิ่มประจำเดือน">
    <div className="grid grid-cols-2 xl:grid-cols-6 gap-3">
      {cards.map((item) => <div key={item.label} className="card !p-3 sm:!p-4 min-w-0"><div className="text-xs sm:text-sm text-stone-600">{item.label}</div><div className={'mt-1 text-xl sm:text-2xl font-bold tabular-nums ' + item.color}>{item.value}</div>
        {item.label === 'เงินเพิ่มจากแต้มส่วนเกิน' && <div className="mt-1 text-xs text-stone-500">{!paymentEligible ? 'ไม่มีสิทธิ์รับเงินตามจำนวนวันทำการที่ได้รับการรับรอง · ยอดเงิน 0 บาท' : !closed ? 'เงินเพิ่มจากแต้มส่วนเกินจะแสดงหลังคณะกรรมการ P4P อนุมัติครบและปิดงวดเท่านั้น' : payoutAvailable ? <>ยอดพื้นฐาน {nf(payoutResult.base_amount)} บาท + เงินเพิ่ม {nf(extraPay)} บาท · รวม {nf(payoutResult.total_amount)} บาท · อัตรา {nf(payoutResult.rate_per_point, 2)} บาท/แต้ม</> : 'ยังไม่พบระเบียนบุคลากรที่เชื่อมโยงกับบัญชีนี้ กรุณาติดต่อผู้ดูแลระบบ'}</div>}
      </div>)}
    </div>
    <p className="px-1 text-xs leading-relaxed text-stone-600">หมายเหตุ: จำนวนเงินตามผลงานเป็นยอดประมาณการจากคะแนนที่บันทึกไว้ (รวมรายการรอรับรอง) เดือนปกติคิดจาก (เงินรายหัว − 3%) × 77% เมื่อแต้มต่ำกว่าเกณฑ์ และ 97% เมื่อแต้มถึงเกณฑ์; เดือนตุลาคม 2569 ใช้หลักเกณฑ์เฉพาะ เงินเพิ่มจากแต้มส่วนเกินจะแสดงหลังปิดงวด</p>
  </div>
}
function Totals({ rows, people, positions }: any) {
  if (people.length !== 1) return null
  const g = guaranteeForPosition(people[0].position, positions, people[0].org_role)
  const rg = roleGuaranteeForPosition(people[0].position, positions, people[0].org_role)
  const t = rows.reduce((s: number, r: any) => s + Number(r.counted_points), 0)
  const score = scoreBreakdown(people[0].position, positions, people[0].org_role, t, month)
  const excessCap = String(month || '').slice(0, 7) === '2026-10' ? 10 : g * 0.5
  return <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
    {[['แต้มกิจกรรมเดือนนี้', score.activityPoints], ['แต้มประกัน', g], ['แต้มการันตี', rg], ['แต้มผลงานรวม', score.performance], [`แต้มส่วนเกิน (สูงสุด ${nf(excessCap, 0)})`, score.excess]].map(([l, v]: any) => <div key={l} className="card"><div className="text-xs text-stone-600">{l}</div><div className="text-2xl font-bold">{nf(v)}</div></div>)}
  </div>
}

const ST: any = { draft: ['แบบร่าง ยังไม่ส่ง', 'bg-stone-200'], pending: ['ส่งแล้ว รอรับรอง', 'bg-amber-100'], approved: ['รับรองแล้ว', 'bg-emerald-100'], rejected: ['ไม่รับรอง', 'bg-red-100'] }
async function openEvidence(sb: any, path: string) { const tab = window.open('about:blank', '_blank'); if (!tab) { appAlert('เบราว์เซอร์บล็อกหน้าต่างใหม่ กรุณาอนุญาต Pop-up แล้วลองอีกครั้ง'); return } const { data, error } = await sb.storage.from('p4p-evidence').createSignedUrl(path, 300); if (error || !data?.signedUrl) { tab.close(); appAlert('เปิดรูปหลักฐานไม่สำเร็จ กรุณาตรวจสอบสิทธิ์หรือการตั้งค่า Storage'); return } tab.location.href = data.signedUrl }

export function LogTable({ sb, rows: allRows, reload, onActivitySaved, canApprove, showName = true, readOnly = false, showAllDrafts = false, ownerPersonId = null, draftsReadOnly = false, centralAdminDelegate = false, acts = [], positions = [], people = [], month, setMonth, editTargetRow = null, clearEditTarget = () => {}, allowReopenApproved = false }: any) {
  const me = useContext(MeCtx); const ap = useContext(ApproverCtx)
  const [nextApproverNames, setNextApproverNames] = useState<Record<string, string>>({})
  const pendingRows = (allRows || []).filter((r: any) => r.status === 'pending')
  const pendingPeople = [...new Set(pendingRows.map((r: any) => String(r.person_id)))]
  const pendingPeopleKey = pendingPeople.join(',')
  // ใช้กฎมอบหมายผู้รับรองจากฐานข้อมูลชุดเดียวกับที่ใช้ตรวจสิทธิ์อนุมัติ
  // ไม่ค้นจาก profiles โดยตรง เพราะ RLS อาจซ่อนโปรไฟล์ของหัวหน้ากลุ่มงานจากผู้ใช้บางบทบาท
  useEffect(() => {
    let alive = true
    if (!pendingPeople.length) { setNextApproverNames({}); return () => { alive = false } }
    const loadApprovers = async () => {
      const entries = await Promise.all(pendingPeople.map(async personId => {
        const { data, error } = await sb.rpc('assigned_approver_for_person', { p_person: personId })
        if (error) throw error
        const approver = Array.isArray(data) ? data[0] : data
        return [personId, String(approver?.approver_name || '').trim()] as const
      }))
      if (!alive) return
      setNextApproverNames(Object.fromEntries(entries))
    }
    void loadApprovers().catch((error: any) => {
      console.error('โหลดชื่อผู้รับรองไม่สำเร็จ', error)
      if (alive) setNextApproverNames({})
    })
    return () => { alive = false }
  }, [sb, pendingPeopleKey])
  // แบบร่างเป็นของผู้บันทึกเท่านั้น ยกเว้นบัญชีแอดมินกลางที่ได้รับสิทธิ์ดูแบบอ่านอย่างเดียว
  const rows = useMemo(() => (allRows || []).filter((r: any) => r.status !== 'draft' || r.entered_by === me || showAllDrafts || (!!ownerPersonId && String(r.person_id) === String(ownerPersonId))), [allRows, me, showAllDrafts, ownerPersonId])
  // รายการที่คณะกรรมการไม่อนุมัติ (ถูกตีกลับเป็นแบบร่างพร้อมเหตุผล) — ใช้แสดงป้ายสถานะและหัวเหตุผลให้ชัดเจน
  const [committeeRejectedIds, setCommitteeRejectedIds] = useState<Set<string>>(new Set())
  const [committeeRejectedLoadedKey, setCommitteeRejectedLoadedKey] = useState<string | null>(null)
  const rejectedCheckKey = rows.filter((r: any) => ['draft', 'rejected', 'pending'].includes(String(r.status)) && String(r.reject_reason || '').trim()).map((r: any) => r.id).join(',')
  useEffect(() => {
    if (!rejectedCheckKey) { setCommitteeRejectedIds(new Set()); setCommitteeRejectedLoadedKey(''); return }
    let alive = true
    setCommitteeRejectedLoadedKey(null)
    sb.rpc('p4p_committee_rejected_log_ids', { p_log_ids: rejectedCheckKey.split(',').map(Number) }).then((res: any) => {
      if (!alive) return
      if (res.error) { setCommitteeRejectedLoadedKey(null); return }
      setCommitteeRejectedIds(new Set((res.data || []).map((x: any) => String(typeof x === 'object' ? x.log_id : x))))
      setCommitteeRejectedLoadedKey(rejectedCheckKey)
    }).catch(() => { if (alive) setCommitteeRejectedLoadedKey(null) })
    return () => { alive = false }
  }, [sb, rejectedCheckKey])
  const isCommitteeRejected = (r: any) => ['draft', 'rejected', 'pending'].includes(String(r?.status)) && committeeRejectedIds.has(String(r?.id))
  const [rejecting, setRejecting] = useState<any>(null); const [reason, setReason] = useState('')
  const [detailRow, setDetailRow] = useState<any>(null)
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({})
  const detailActivity = detailRow ? (acts || []).find((a: any) => String(a.code) === String(detailRow.activity_code)) : null
  const detailPerson = detailRow ? (people || []).find((p: any) => String(p.id) === String(detailRow.person_id)) : null
  // v_logs/v_logs_base ส่งตำแหน่งและอัตราคะแนนที่ใช้คำนวณมาพร้อมรายการอยู่แล้ว
  // ใช้ข้อมูลจากระเบียนเป็น fallback เมื่อหน้ารายงานไม่ได้โหลด people/positions เข้ามา
  const detailPosition = (detailPerson ? (positions || []).find((p: any) => String(p.name || '').trim() === String(detailPerson.position || '').trim()) : null)
    || (detailRow?.rate != null ? { name: detailRow.position || detailPerson?.position || '', rate: detailRow.rate, grp: detailRow.grp } : null)
  const detailMinutes = Number(detailActivity?.minutes ?? 0)
  const detailRate = Number(detailPosition?.rate ?? 0)
  const detailWorkValue = 1
  const detailWorkpoint = Math.round(detailMinutes * detailRate * detailWorkValue * 100) / 100
  // คะแนนที่ได้ยึดค่าจาก view ฐานข้อมูลเป็นหลัก; fallback ใช้จำนวน × Workpoint/หน่วย
  const detailEarnedPoints = detailRow ? Number(detailRow.points ?? (Number(detailRow.qty || 0) * detailWorkpoint)) : 0
  const detailCountedPoints = detailRow ? Number(detailRow.counted_points ?? detailEarnedPoints) : 0
  const detailEligible = detailActivity && detailPosition ? (Array.isArray(detailActivity.eligible) ? detailActivity.eligible.includes(detailPosition.grp) : true) : null
  const canEditReturnedRow = (r: any) => !readOnly && !!me && (centralAdminDelegate ? (!!ownerPersonId && String(ownerPersonId) === String(r.person_id) && (r.status === 'draft' || (['pending', 'rejected'].includes(String(r.status)) && !!String(r.reject_reason || '').trim()))) : ((isCommitteeRejected(r) || !draftsReadOnly) && (r.entered_by === me || (!!ownerPersonId && String(ownerPersonId) === String(r.person_id))) && ['draft', 'rejected'].includes(String(r.status))));
  const isReturnedPending = (r: any) => !readOnly && !!me && r?.status === 'pending' && !!String(r.reject_reason || '').trim() && (r.entered_by === me || (!!ownerPersonId && String(ownerPersonId) === String(r.person_id)))
  const submitRows = async (ids: number[]) => {
    if (!ids.length) return
    const { error } = await sb.from('logs').update({ status: 'pending' }).in('id', ids)
    if (error) { appAlert('ส่งรายการไม่สำเร็จ: ' + error.message); return }
    reload()
  }
  const confirmReject = async () => {
    if (!reason.trim()) { appAlert('กรุณาระบุเหตุผลที่ไม่รับรอง เพื่อแจ้งผู้บันทึก'); return }
    const { error } = await sb.from('logs').update({ status: 'rejected', reject_reason: reason.trim() }).eq('id', rejecting.id)
    if (error) { appAlert('บันทึกไม่สำเร็จ: ' + error.message); return }
    setRejecting(null); setReason(''); reload()
  }
  const [editing, setEditing] = useState<any>(null)
  const [form, setForm] = useState<any>({})
  const [saving, setSaving] = useState(false)
  const [editError, setEditError] = useState('')
  const [editEvidenceFile, setEditEvidenceFile] = useState<File | null>(null)
  const [editActivityQuery, setEditActivityQuery] = useState('')
  const [editActivityDropdownOpen, setEditActivityDropdownOpen] = useState(false)
  
  const [filterFrom, setFilterFrom] = useState('')
  const [filterTo, setFilterTo] = useState('')
  const [selectedApprovalIds, setSelectedApprovalIds] = useState<number[]>([])
  const [bulkApproving, setBulkApproving] = useState(false)
  const sortedRows = useMemo(() => [...(rows || [])].sort((a: any, b: any) => {
    // เรียงตามวันที่ปฏิบัติงานล่าสุดก่อน ไม่ใช่เวลาที่กดบันทึก
    const dateOrder = String(b.work_date || '').localeCompare(String(a.work_date || ''))
    if (dateOrder !== 0) return dateOrder
    // หากเป็นวันเดียวกัน ให้รายการที่บันทึกล่าสุดอยู่ก่อน
    const at = a.created_at ? new Date(a.created_at).getTime() : 0
    const bt = b.created_at ? new Date(b.created_at).getTime() : 0
    if (at !== bt) return bt - at
    const ai = Number(a.id) || 0; const bi = Number(b.id) || 0
    return bi - ai
  }), [rows])
  const displayedRows = useMemo(() => sortedRows.filter((r: any) => (!filterFrom || String(r.work_date || '') >= filterFrom) && (!filterTo || String(r.work_date || '') <= filterTo)), [sortedRows, filterFrom, filterTo])
  const committeeReturnCheckReady = committeeRejectedLoadedKey === rejectedCheckKey
  const approvableDisplayedRows = useMemo(() => displayedRows.filter((r: any) => committeeReturnCheckReady && r.status === 'pending' && !isCommitteeRejected(r) && canDecideRow(ap, me, r)), [displayedRows, ap, me, committeeRejectedIds, committeeReturnCheckReady])
  const selectedApprovableIds = useMemo(() => selectedApprovalIds.filter(id => approvableDisplayedRows.some((r: any) => Number(r.id) === Number(id))), [selectedApprovalIds, approvableDisplayedRows])
  const allApprovableSelected = approvableDisplayedRows.length > 0 && approvableDisplayedRows.every((r: any) => selectedApprovableIds.includes(Number(r.id)))
  const toggleApprovalSelection = (id: number, checked: boolean) => setSelectedApprovalIds(current => checked ? [...new Set([...current, Number(id)])] : current.filter(x => Number(x) !== Number(id)))
  const toggleAllApprovals = (checked: boolean) => setSelectedApprovalIds(current => checked ? [...new Set([...current, ...approvableDisplayedRows.map((r: any) => Number(r.id))])] : current.filter(id => !approvableDisplayedRows.some((r: any) => Number(r.id) === Number(id))))
  const approveSelected = async () => {
    const ids = selectedApprovableIds
    if (!ids.length || bulkApproving) return
    if (!(await appConfirm('ยืนยันรับรองกิจกรรมที่เลือกจำนวน ' + ids.length.toLocaleString('th-TH') + ' รายการ?'))) return
    setBulkApproving(true)
    const result = await sb.from('logs').update({ status: 'approved' }).in('id', ids).eq('status', 'pending')
    setBulkApproving(false)
    if (result.error) { appAlert('รับรองรายการที่เลือกไม่สำเร็จ: ' + result.error.message); return }
    setSelectedApprovalIds(current => current.filter(id => !ids.includes(Number(id))))
    reload()
    appAlert('รับรองรายการเรียบร้อยแล้ว ' + ids.length.toLocaleString('th-TH') + ' รายการ')
  }
  const selectedEditActivity = (acts || []).find((a: any) => a.code === form.activity_code)
  const editPointsPerUnit = selectedEditActivity && editing ? Number(selectedEditActivity.minutes || 0) * Number(editing.rate || 0) : 0
  const editPointsTotal = editPointsPerUnit * Number(form.qty || 0)
  const editActivityTerms = editActivityQuery.toLowerCase().split(/\s+/).filter(Boolean)
  const editActivityOptions = (acts || []).filter((a: any) => a.active !== false && editActivityTerms.every((term: string) => [a.code, a.main_activity, a.title].join(' ').toLowerCase().includes(term))).sort((a: any, b: any) => String(a.code).localeCompare(String(b.code), 'th'))
  useEffect(() => { if (!editTargetRow) return; if (['draft', 'rejected', 'pending'].includes(String(editTargetRow.status))) beginEdit(editTargetRow); else appAlert('รายการนี้รับรองแล้ว จึงไม่สามารถแก้ไขได้'); clearEditTarget() }, [editTargetRow, clearEditTarget])
  const beginEdit = (r: any) => {
    setDetailRow(null)
    setEditing(r)
    setForm({ work_date: r.work_date || '', activity_code: r.activity_code || '', qty: String(r.qty ?? 1), role: r.role || '', evidence: r.evidence || '', sub_activity: r.sub_activity || '', shift: r.shift || 'เช้า' })
    setEditActivityQuery('')
    setEditActivityDropdownOpen(false)
    setEditEvidenceFile(null)
    setEditError('')
  }
  const set = async (id: number, status: string) => {
    const { error } = await sb.from('logs').update({ status }).eq('id', id)
    if (error) { appAlert('เปลี่ยนสถานะไม่สำเร็จ: ' + error.message); return false }
    reload()
    appAlert(status === 'approved' ? 'รับรองกิจกรรมเรียบร้อยแล้ว' : status === 'rejected' ? 'บันทึกผลไม่รับรองเรียบร้อยแล้ว' : 'เปลี่ยนสถานะรายการเรียบร้อยแล้ว')
    return true
  }
  const reopenOwnApproval = async (r: any) => {
    if (!r) return false
    if (!(await appConfirm('ยืนยันแก้ไขการรับรองกิจกรรมนี้? เฉพาะรายการนี้จะกลับไปสถานะรอรับรอง รายการอื่นจะไม่เปลี่ยนแปลง'))) return false
    const { data, error } = await sb.rpc('p4p_reopen_own_activity_approval', { p_log_id: Number(r.id), p_reason: 'ผู้มีสิทธิ์ในหน่วยงานยกเลิกการรับรองเพื่อทบทวนรายการอีกครั้ง' })
    if (error || !data?.ok) { appAlert('แก้ไขการรับรองไม่สำเร็จ: ' + (error?.message || data?.error || 'ไม่สามารถเปลี่ยนสถานะได้')); return false }
    // เปิดหน้าต่างรายละเอียดแบบเดียวกับรายการรอรับรองทันที
    // ให้ผู้มีสิทธิ์ตัดสินใจรับรองหรือไม่รับรองได้ในขั้นตอนเดียว
    setDetailRow({ ...r, status: 'pending', reject_reason: null, reviewed_by: null, reviewed_at: null })
    reload()
    return true
  }
  const del = async (id: number): Promise<boolean> => {
    const target = rows.find((r: any) => Number(r.id) === Number(id))
    const returnedPending = !!target && isReturnedPending(target)
    if (!target || !(canEditReturnedRow(target) || returnedPending)) { appAlert('ไม่มีสิทธิ์ลบรายการนี้ หรือรายการไม่อยู่ในสถานะที่ลบได้'); return false }
    const msg = returnedPending ? 'ลบรายการที่ถูกส่งกลับนี้?\nรายการจะถูกลบออกจากระบบและไม่นับแต้ม' : 'ลบรายการนี้?'
    if (!(await appConfirm(msg))) return false
    const { error } = await sb.from('logs').delete().eq('id', id).in('status', ['draft', 'rejected', 'pending'])
    if (error) { appAlert('ลบรายการไม่สำเร็จ: ' + error.message); return false }
    reload(); return true
  }
  const saveEdit = async () => {
    setEditError('')
    if (!form.work_date || !form.activity_code || !form.qty || !Number.isInteger(Number(form.qty)) || Number(form.qty) <= 0) { setEditError('กรุณาระบุวันที่ กิจกรรม และจำนวนเป็นจำนวนเต็มตั้งแต่ 1 ขึ้นไป (ไม่รับทศนิยม)'); return }
    if (!String(form.sub_activity || '').trim()) { setEditError('กรุณากรอกกิจกรรมย่อย / รายละเอียดการดำเนินงานก่อนบันทึก'); return }
    const activity = acts.find((a: any) => a.code === form.activity_code)
    if (!activity) { setEditError('ไม่พบกิจกรรมที่เลือกในคลังกิจกรรม'); return }
    if (activity.need_evidence && !String(form.evidence || '').trim() && !editing.evidence_image_path && !editEvidenceFile) { setEditError('กิจกรรมนี้ต้องมีหลักฐาน กรุณาระบุรายละเอียดหลักฐานหรือแนบรูปถ่าย'); return }
    if (editEvidenceFile && (!editEvidenceFile.type.startsWith('image/') || editEvidenceFile.size > 5 * 1024 * 1024)) { setEditError('กรุณาเลือกไฟล์รูปภาพ ขนาดไม่เกิน 5 MB'); return }
    setSaving(true)
    const payload = {
      ...(editing.status === 'pending' && String(editing.reject_reason || '').trim() ? { reject_reason: 'แก้ไขแล้ว รอตรวจซ้ำ: ' + String(editing.reject_reason).replace(/^แก้ไขแล้ว รอตรวจซ้ำ:\s*/, '').trim() } : {}),
      work_date: form.work_date,
      activity_code: form.activity_code,
      qty: Number(form.qty),
      shift: form.shift || 'เช้า',
      role: null,
      evidence: String(form.evidence || '').trim() || ((editEvidenceFile || editing.evidence_image_path) ? 'แนบรูปถ่าย' : null),
      sub_activity: String(form.sub_activity || '').trim() || null
    }
    const { data: updatedRow, error } = await sb.from('logs').update(payload).eq('id', editing.id).eq('status', editing.status).select('id,work_date,activity_code,qty').maybeSingle()
    if (error) { setSaving(false); setEditError('บันทึกการแก้ไขไม่สำเร็จ: ' + error.message); return }
    if (!updatedRow) { setSaving(false); setEditError('ระบบไม่พบรายการที่แก้ไขได้ อาจมีการรับรองรายการไปแล้ว กรุณาปิดหน้าต่างแล้วโหลดรายการใหม่'); return }
    if (editEvidenceFile) {
      const safeName = editEvidenceFile.name.replace(/[^a-zA-Z0-9._-]/g, '_')
      const path = editing.person_id + '/' + editing.id + '/' + crypto.randomUUID() + '-' + safeName
      const { error: uploadError } = await sb.storage.from('p4p-evidence').upload(path, editEvidenceFile, { contentType: editEvidenceFile.type, upsert: false })
      if (uploadError) { setSaving(false); setEditError('บันทึกข้อความแล้ว แต่แนบรูปไม่สำเร็จ: ' + uploadError.message); reload(); return }
      const { error: pathError } = await sb.from('logs').update({ evidence_image_path: path }).eq('id', editing.id).eq('status', editing.status)
      if (pathError) { setSaving(false); setEditError('อัปโหลดรูปแล้ว แต่เชื่อมโยงรูปกับรายการไม่สำเร็จ: ' + pathError.message); reload(); return }
    }
    setSaving(false)
    setEditing(null)
    setEditEvidenceFile(null)
    // Keep the edited row visible even when its date moves to another month.
    const savedMonth = String(updatedRow.work_date || form.work_date).slice(0, 7)
    if (savedMonth && savedMonth !== month && typeof setMonth === 'function') setMonth(savedMonth)
    setFilterFrom(''); setFilterTo('')
    reload()
    appAlert(editing.status === 'pending' && String(editing.reject_reason || '').trim() ? 'บันทึกการแก้ไขแล้ว และส่งรายการกลับเข้าคิวหัวหน้างานเพื่อรับรองอีกครั้ง' : 'บันทึกการแก้ไขเรียบร้อยแล้ว รายการและวันที่ล่าสุดได้รับการปรับปรุง'); onActivitySaved?.()
  }
  return <div className="card overflow-x-auto p-0">
    <div className="flex flex-wrap items-end gap-3 border-b border-stone-200 p-3">
      <div><label className="field-label" htmlFor="log-filter-from">วันที่ตั้งแต่</label><input id="log-filter-from" type="date" lang="th-TH" className="inp mt-1 !w-auto" value={filterFrom} max={filterTo || undefined} onChange={e => setFilterFrom(e.target.value)} /></div>
      <div><label className="field-label" htmlFor="log-filter-to">ถึงวันที่</label><input id="log-filter-to" type="date" lang="th-TH" className="inp mt-1 !w-auto" value={filterTo} min={filterFrom || undefined} onChange={e => setFilterTo(e.target.value)} /></div>
      <button type="button" className="btn sec" onClick={() => { setFilterFrom(''); setFilterTo('') }}>ล้างตัวกรองวันที่</button>
      <p className="ml-auto text-xs text-stone-600">แสดง {displayedRows.length.toLocaleString('th-TH')} จาก {rows.length.toLocaleString('th-TH')} รายการ · เรียงตามวันที่ปฏิบัติงานล่าสุดก่อน</p>
    </div>
    {canApprove && !readOnly && approvableDisplayedRows.length > 0 && <div className="flex flex-wrap items-center gap-3 border-b border-stone-200 bg-teal-50/60 p-3">
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={allApprovableSelected} onChange={e => toggleAllApprovals(e.target.checked)} />เลือกทั้งหมดที่รับรองได้ ({approvableDisplayedRows.length.toLocaleString('th-TH')} รายการ)</label>
      <span className="text-sm text-stone-600">เลือกแล้ว {selectedApprovableIds.length.toLocaleString('th-TH')} รายการ</span>
      <button type="button" className="btn" disabled={!selectedApprovableIds.length || bulkApproving} onClick={approveSelected}>{bulkApproving ? 'กำลังรับรอง…' : 'รับรองรายการที่เลือก (' + selectedApprovableIds.length.toLocaleString('th-TH') + ')'}</button>
      <button type="button" className="btn sec" disabled={!selectedApprovalIds.length || bulkApproving} onClick={() => setSelectedApprovalIds([])}>ล้างที่เลือก</button>
    </div>}
    {(() => {
      const hasSelect = !!(canApprove && !readOnly)
      const colCount = 8 + (hasSelect ? 1 : 0) + (showName ? 1 : 0)
      const th = 'border-b-2 border-stone-300 bg-stone-100 px-3 py-2 text-left text-xs font-bold text-stone-700'
      return <table className="activity-table w-full min-w-[980px] border-separate border-spacing-0 text-sm" aria-label="รายการกิจกรรม">
      <thead><tr>
        {hasSelect && <th className={th + ' w-[40px] text-center'}><input aria-label="เลือกกิจกรรมที่รับรองได้ทั้งหมด" type="checkbox" checked={allApprovableSelected} onChange={e => toggleAllApprovals(e.target.checked)} disabled={!approvableDisplayedRows.length} /></th>}
        <th className={th + ' w-[104px]'}>วันที่</th>
        <th className={th + ' w-[96px] text-center'}>เวร</th>
        {showName && <th className={th + ' w-[130px]'}>ชื่อ</th>}
        <th className={th + ' min-w-[280px]'}>กิจกรรม</th>
        <th className={th + ' w-[90px] text-right'}>จำนวน</th>
        <th className="w-[120px] border-b-2 border-stone-300 bg-teal-50 px-3 py-2 text-right text-xs font-bold text-teal-900">แต้มที่ได้</th>
        <th className={th + ' w-[110px]'}>ผลตรวจ</th>
        <th className={th + ' w-[130px] text-center'}>สถานะ</th>
        <th className={th + ' w-[150px] text-center'}>ดำเนินการ</th>
      </tr></thead>
      <tbody>{displayedRows.map((r: any, rowIndex: number) => {
        // ตรวจซ้ำที่หน้าจอด้วย เพื่อไม่ให้แสดง "ผ่าน" หากข้อมูล validation จาก view ขาดหายหรือยังไม่อัปเดต
        const checkErrors = Array.isArray(r.errors) ? [...r.errors] : []
        const checkWarnings = Array.isArray(r.warnings) ? [...r.warnings] : []
        const addOnce = (arr: string[], message: string) => { if (!arr.includes(message)) arr.push(message) }
        if (r.work_date && r.work_date > today()) addOnce(checkErrors, 'วันที่อยู่ในอนาคต')
        if (Array.isArray(r.eligible) && !r.eligible.includes(r.grp)) addOnce(checkErrors, 'ตำแหน่งนี้บันทึกกิจกรรมนี้ไม่ได้')
        if (r.need_evidence && !String(r.evidence || '').trim() && !r.evidence_image_path) addOnce(checkWarnings, 'ไม่ระบุหลักฐาน')
        const sameActivityRows = rows.filter((x: any) => x.person_id === r.person_id && x.activity_code === r.activity_code)
        if (Number(r.max_day) > 0 && sameActivityRows.filter((x: any) => x.work_date === r.work_date).reduce((sum: number, x: any) => sum + Number(x.qty || 0), 0) > Number(r.max_day)) addOnce(checkWarnings, `เกินเพดาน/วัน (${r.max_day})`)
        if (Number(r.max_month) > 0 && sameActivityRows.filter((x: any) => String(x.work_date || '').slice(0, 7) === String(r.work_date || '').slice(0, 7)).reduce((sum: number, x: any) => sum + Number(x.qty || 0), 0) > Number(r.max_month)) addOnce(checkWarnings, `เกินเพดาน/เดือน (${r.max_month})`)
        // แถบสลับสีรายวัน และเส้นหนาคั่นเมื่อขึ้นวันใหม่
        const dateKey = String(r.work_date || '').slice(0, 10)
        let dayIndex = 0
        for (let k = 1; k <= rowIndex; k++) if (String(displayedRows[k].work_date || '').slice(0, 10) !== String(displayedRows[k - 1].work_date || '').slice(0, 10)) dayIndex++
        const band = dayIndex % 2 === 0 ? 'bg-white' : 'bg-stone-50'
        const newDay = rowIndex > 0 && String(displayedRows[rowIndex - 1].work_date || '').slice(0, 10) !== dateKey
        const cell = `${band} ${newDay ? 'border-t-2 border-t-stone-300' : 'border-t border-t-stone-200'} px-3 py-2 align-top`
        const isOpen = !!expandedRows[String(r.id)]
        const counted = Number(r.counted_points ?? 0)
        const ptsCls = r.status === 'approved' ? 'text-teal-800' : r.status === 'pending' ? 'text-amber-700' : 'text-stone-500'
        const returnedReason = (r.status === 'rejected' || (r.status === 'draft' && String(r.reject_reason || '').trim()))
          ? <div className="mt-1 whitespace-pre-wrap break-words rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-800">{isCommitteeRejected(r) && <div className="mb-1 font-semibold">คณะกรรมการไม่อนุมัติ</div>}<b>เหตุผลที่ไม่รับรอง:</b> {String(r.reject_reason || '').trim() || 'ไม่พบเหตุผลที่บันทึกไว้ กรุณาติดต่อหัวหน้าผู้พิจารณา'}</div>
          : r.status === 'pending' && String(r.reject_reason || '').trim()
            ? <div className="mt-1 whitespace-pre-wrap break-words rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">{String(r.reject_reason).startsWith('แก้ไขแล้ว รอตรวจซ้ำ:') ? 'แก้ไขแล้ว รอตรวจซ้ำ · เหตุผลเดิม: ' + String(r.reject_reason).replace(/^แก้ไขแล้ว รอตรวจซ้ำ:\s*/, '') : 'ส่งกลับแก้ไข: ' + String(r.reject_reason).trim()}</div>
            : null
        return <Fragment key={r.id}>
        <tr onClick={() => setDetailRow(r)} className="cursor-pointer hover:bg-teal-50/60" title="คลิกเพื่อดูรายละเอียดและพิจารณารับรอง">
        {hasSelect && <td className={cell + ' text-center'}>{r.status === 'pending' && canDecideRow(ap, me, r) ? <input aria-label={'เลือกกิจกรรม ' + r.activity_code} type="checkbox" checked={selectedApprovableIds.includes(Number(r.id))} onClick={e => e.stopPropagation()} onChange={e => toggleApprovalSelection(Number(r.id), e.target.checked)} /> : null}</td>}
        <td className={cell}><DateCell date={r.work_date} /></td>
        <td className={cell + ' text-center'}><ShiftBadge shift={r.shift} /></td>
        {showName && <td className={cell + ' font-semibold text-stone-900'}>{r.person_name}</td>}
        <td className={cell + ' whitespace-normal break-words'}>
          <div className="font-semibold leading-snug text-stone-900">{r.title}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-stone-500">
            <span className="rounded bg-stone-100 px-1.5 py-px font-mono text-stone-600">{r.activity_code}</span>
            {r.evidence_image_path && <span className="inline-flex items-center gap-0.5 text-teal-800"><Paperclip size={11} aria-hidden="true" />มีรูปหลักฐาน</span>}
            <button type="button" className="inline-flex items-center gap-0.5 font-semibold text-teal-800 hover:underline" aria-expanded={isOpen}
              onClick={e => { e.stopPropagation(); setExpandedRows(v => ({ ...v, [String(r.id)]: !v[String(r.id)] })) }}><ChevronDown size={12} aria-hidden="true" className={isOpen ? 'rotate-180 transition' : 'transition'} />{isOpen ? 'ซ่อนรายละเอียด' : 'รายละเอียด'}</button>
          </div>
          {r.parent_log_id && <div className="mt-1 inline-flex rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900">คำขอเพิ่มจำนวน · อ้างอิงรายการ #{r.parent_log_id}</div>}
          {r.supplemental_reason && <div className="mt-1 rounded-md bg-amber-50 p-2 text-xs text-amber-900">เหตุผลที่ขอเพิ่ม: {r.supplemental_reason}</div>}
          {returnedReason}
        </td>
        <td className={cell + ' text-right tabular-nums'}><div className="font-semibold text-stone-900">{r.qty}</div><div className="text-[11px] text-stone-500">{r.uom}</div></td>
        <td className={cell + ' bg-teal-50/60 text-right'}>
          <div className={'whitespace-nowrap text-lg font-bold leading-tight tabular-nums ' + ptsCls}>{nf(r.counted_points)}</div>
          {Number(r.cap_cut) > 0 && Number(r.points_before_cap) > 0 ? <div className="text-[11px] leading-tight text-amber-700">ตัดเพดาน −{nf(r.cap_cut)}</div> : Number(r.counted_points) !== Number(r.points) && <div className="text-[11px] leading-tight text-red-700">(ไม่นับ)</div>}
        </td>
        <td className={cell + ' text-xs'}>{checkErrors.map((e: string) => <div key={e} className="text-red-700">✗ {e}</div>)}{checkWarnings.map((e: string) => <div key={e} className="text-amber-700">! {e}</div>)}{!checkErrors.length && !checkWarnings.length && <span className="font-semibold text-emerald-700">✓ ผ่าน</span>}</td>
        <td className={cell + ' text-center'}><span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${isCommitteeRejected(r) ? 'bg-red-100 text-red-800' : ST[r.status][1]}`}>{isCommitteeRejected(r) ? (r.status === 'pending' ? 'รอเจ้าหน้าที่แก้ไข' : 'คณะกรรมการไม่อนุมัติ') : r.status === 'pending' && String(r.reject_reason || '').startsWith('แก้ไขแล้ว รอตรวจซ้ำ:') ? 'แก้ไขแล้ว รอตรวจซ้ำ' : ST[r.status][0]}</span>{r.status === 'pending' && !isCommitteeRejected(r) && <div className="mt-1 text-xs text-stone-600">ผู้รับรอง: <b className="text-stone-800">{nextApproverNames[String(r.person_id)] || 'ไม่พบชื่อผู้รับรองในระบบ'}</b></div>}</td>
        <td className={cell + ' text-center'}><div className="flex flex-col items-stretch gap-1">
          {canEditReturnedRow(r) && ['draft', 'rejected'].includes(String(r.status)) && <>
            <button type="button" className="btn !py-0.5" onClick={e => { e.stopPropagation(); void submitRows([r.id]) }}>{r.status === 'rejected' || String(r.reject_reason || '').trim() ? 'ส่งใหม่' : 'ส่ง'}</button>
            <button type="button" className="btn sec !py-0.5" onClick={e => { e.stopPropagation(); beginEdit(r) }}>แก้ไข</button>
            <button type="button" className="text-xs underline text-red-700" onClick={e => { e.stopPropagation(); void del(r.id) }}>ลบ</button></>}
          {!readOnly && r.status === 'pending' && Boolean(String(r.reject_reason || '').trim()) &&
            (r.entered_by === me || (ownerPersonId && String(ownerPersonId) === String(r.person_id))) &&
            <button className={`btn sec !py-0.5 ${String(r.reject_reason || '').startsWith('แก้ไขแล้ว รอตรวจซ้ำ:') ? '!border-teal-300 !text-teal-800 !bg-teal-50' : '!border-amber-300 !text-amber-800'}`} onClick={e => { e.stopPropagation(); beginEdit(r) }}>{String(r.reject_reason || '').startsWith('แก้ไขแล้ว รอตรวจซ้ำ:') ? 'แก้ไขแล้ว รอตรวจ' : 'แก้ไขตามที่ส่งกลับ'}</button>}
          {isReturnedPending(r) && <button type="button" className="text-xs underline text-red-700" onClick={e => { e.stopPropagation(); void del(r.id) }}>ลบ</button>}
          {(r.status !== 'pending' || (canDecideRow(ap, me, r) && !isCommitteeRejected(r))) && <>
            <button className="btn sec !py-0.5" onClick={e => { e.stopPropagation(); setEditing(null); setDetailRow(r) }}>{r.status === 'pending' && canDecideRow(ap, me, r) && !readOnly ? 'ตรวจ / รับรอง' : 'ดูรายละเอียดเต็ม'}</button>
            {allowReopenApproved && r.status === 'approved' && canDecideRow(ap, me, r) && (ap.role !== 'admin' || String(ap.username || '').trim() === '11450') && !readOnly &&
              <button type="button" className="btn sec !py-0.5 !border-amber-300 !text-amber-800 hover:!bg-amber-50" onClick={async e => { e.stopPropagation(); await reopenOwnApproval(r) }}>แก้ไขการรับรอง</button>}
          </>}
          {r.status === 'pending' && isCommitteeRejected(r) && <span className="text-xs font-medium text-amber-800">รอเจ้าหน้าที่แก้ไขก่อนส่งให้หัวหน้ารับรอง</span>}{r.status === 'pending' && !isCommitteeRejected(r) && !canDecideRow(ap, me, r) && <span className="text-xs text-stone-500">ล็อก · รอ{approverLabel(ap?.personLevel?.[r.person_id] ?? 0)}รับรอง</span>}
        </div></td>
        </tr>
        {isOpen && <tr><td colSpan={colCount} className={band + ' border-t border-t-stone-100 px-3 pb-3 pt-1'}>
          <div className="sticky left-0 w-[min(100%,calc(100vw-4.5rem))]">
            <SubActivityEvidence subActivity={r.sub_activity} evidence={r.evidence} hasImage={!!r.evidence_image_path} needEvidence={!!r.need_evidence} onOpenImage={() => openEvidence(sb, r.evidence_image_path)} />
            <div className="mt-2 grid grid-cols-2 gap-2 rounded-lg border border-teal-100 bg-teal-50/60 p-2 text-xs sm:grid-cols-4">
              <div><div className="text-stone-500">หน่วยนับ</div><b className="text-stone-900">{r.uom || '—'}</b></div>
              <div><div className="text-stone-500">เวลาพื้นฐาน</div><b className="text-stone-900">{nf(r.minutes ?? 0)} นาที/หน่วย</b></div>
              <div><div className="text-stone-500">แต้มก่อนตัดเพดาน</div><b className="text-stone-900">{nf(r.points_before_cap ?? r.points)}</b></div>
              <div><div className="text-stone-500">แต้มที่นับได้</div><b className="text-teal-900">{nf(counted)}</b></div>
            </div>
          </div>
        </td></tr>}
        </Fragment>})}{!displayedRows.length && <tr><td colSpan={colCount} className="py-6 text-center text-stone-500">{rows.length ? 'ไม่พบรายการในช่วงวันที่ที่เลือก' : 'ยังไม่มีรายการในเดือนนี้'}</td></tr>}</tbody></table>
    })()}
    {detailRow && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/55 p-3" role="dialog" aria-modal="true" aria-labelledby="activity-detail-title" onClick={() => setDetailRow(null)}><div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl space-y-4" onClick={e => e.stopPropagation()}>
      <div className="flex items-start justify-between gap-3 border-b pb-3"><div><h3 id="activity-detail-title" className="text-lg font-bold">รายละเอียดกิจกรรมที่ส่งรับรอง</h3><p className="text-sm text-stone-500">{detailRow.person_name || 'ผู้บันทึก'} · {formatThaiShortDate(detailRow.work_date)}</p></div><button type="button" className="btn sec" onClick={() => setDetailRow(null)}>ปิด</button></div>
      <section className="space-y-3 text-sm">
        <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-3">
          <div className="text-xs text-stone-500">ชื่อกิจกรรม</div>
          <div className="font-semibold">{detailActivity?.title || detailRow.title || detailRow.activity_code || '—'}</div>
          <div className="text-xs text-stone-500 mt-1">รหัสกิจกรรม: {detailRow.activity_code || '—'} · สถานะ: {isCommitteeRejected(detailRow) ? 'คณะกรรมการไม่อนุมัติ' : (ST[detailRow.status]?.[0] || detailRow.status)}</div>
          {detailRow.status === 'pending' && <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"><span className="text-xs text-amber-800">ผู้รับรองขั้นถัดไป</span><div className="font-semibold">{nextApproverNames[String(detailRow.person_id)] || 'ไม่พบชื่อผู้รับรองในระบบ'}</div></div>}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          <div className="rounded-lg bg-stone-50 p-3"><div className="text-xs text-stone-500">หน่วยนับ</div><div className="font-semibold">{detailActivity?.uom || detailRow.uom || '—'}</div></div>
          <div className="rounded-lg bg-stone-50 p-3"><div className="text-xs text-stone-500">เวลามาตรฐาน (นาที)</div><div className="font-semibold">{detailActivity ? nf(detailMinutes, 2) : '—'}</div></div>
          <div className="rounded-lg bg-stone-50 p-3"><div className="text-xs text-stone-500">คะแนนต่อนาที</div><div className="font-semibold">{detailPosition ? nf(detailRate, 3) : '—'}</div></div>
          <div className="rounded-lg bg-stone-50 p-3"><div className="text-xs text-stone-500">คุณค่างาน</div><div className="font-semibold">{nf(detailWorkValue, 2)}</div></div>
          <div className="rounded-lg border border-teal-200 bg-teal-50 p-3 col-span-2 sm:col-span-2"><div className="text-xs text-stone-600">คะแนนปรับแล้ว (Workpoint) / หน่วย</div><div className="text-lg font-bold text-teal-900">{detailActivity && detailPosition ? nf(detailWorkpoint, 2) : '—'}</div><div className="text-xs text-stone-500">เวลามาตรฐาน × คะแนนต่อนาที × คุณค่างาน</div></div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-3"><div className="text-xs text-indigo-700">คะแนนที่ได้ (ก่อนหักเพดาน)</div><div className="text-xl font-bold text-indigo-900">{detailActivity && detailPosition ? nf(detailEarnedPoints, 2) : nf(detailRow.points, 2)}</div><div className="text-xs text-indigo-700">จำนวน × Workpoint / หน่วย</div></div>
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3"><div className="text-xs text-emerald-700">คะแนนที่นับได้ (หลังเพดาน)</div><div className="text-xl font-bold text-emerald-900">{nf(detailCountedPoints, 2)}</div><div className="text-xs text-emerald-700">ค่าจากระบบคำนวณ P4P</div></div>
        </div>
        <div className="rounded-lg border p-3"><div className="text-xs text-stone-500">จำนวนที่บันทึก</div><div className="font-semibold">{detailRow.qty ?? '—'} {detailActivity?.uom || detailRow.uom || ''}</div></div>
        {detailEligible === false && <p className="rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-800">ตำแหน่ง {detailPosition?.name} ไม่อยู่ในกลุ่มที่มีสิทธิทำกิจกรรมนี้ ({detailPosition?.grp}) กรุณาตรวจสอบรายการก่อนรับรอง</p>}
        {(!detailActivity || !detailPosition) && <p className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800">{!detailActivity ? 'ไม่พบรหัสกิจกรรมนี้ในคลังกิจกรรมที่โหลดอยู่' : 'ไม่พบอัตราคะแนนต่อนาทีของตำแหน่งผู้บันทึก จึงยังคำนวณ Workpoint ไม่ได้'}</p>}
      </section>
      <div><div className="text-xs text-stone-500 mb-1">กิจกรรมย่อย</div><div className="rounded-lg bg-stone-50 p-3 text-sm whitespace-pre-wrap">{detailRow.sub_activity || 'ไม่ได้ระบุ'}</div></div>
      <div><div className="text-xs text-stone-500 mb-1">หลักฐานข้อความ</div><div className="rounded-lg bg-stone-50 p-3 text-sm whitespace-pre-wrap">{detailRow.evidence || 'ไม่ได้ระบุ'}</div></div>
      {detailRow.evidence_image_path && <button type="button" className="btn sec" onClick={() => openEvidence(sb, detailRow.evidence_image_path)}>เปิดดูรูปหลักฐาน</button>}
      {canEditReturnedRow(detailRow) && ['draft', 'rejected'].includes(String(detailRow.status)) && <div className="flex flex-wrap justify-end gap-2 border-t pt-3"><button type="button" className="btn" onClick={async () => { await submitRows([detailRow.id]); setDetailRow(null) }}>{detailRow.status === 'rejected' || String(detailRow.reject_reason || '').trim() ? 'ส่งใหม่' : 'ส่ง'}</button><button type="button" className="btn sec" onClick={() => beginEdit(detailRow)}>แก้ไข</button><button type="button" className="btn sec !text-red-700" onClick={() => void del(detailRow.id)}>ลบ</button></div>}
      {detailRow.status === 'pending' && canDecideRow(ap, me, detailRow) && !readOnly && <div className="flex flex-wrap justify-end gap-2 border-t pt-3"><button type="button" className="btn red" onClick={() => { setRejecting(detailRow); setReason(''); setDetailRow(null) }}>ไม่รับรอง</button><button type="button" className="btn !bg-emerald-600 !text-white hover:!bg-emerald-700" onClick={async () => { const ok = await set(Number(detailRow.id), 'approved'); if (ok) setDetailRow(null) }}>รับรองกิจกรรม</button></div>}

    </div></div>}
    {rejecting && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-3" role="dialog" aria-modal="true" aria-labelledby="reject-title"><div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl space-y-3">
      <h3 id="reject-title" className="text-lg font-bold">ไม่รับรองรายการ</h3>
      <p className="text-sm text-stone-700"><b>{rejecting.person_name}</b> · {formatThaiShortDate(rejecting.work_date)} · {rejecting.activity_code} {rejecting.title}</p>
      <label className="field-label block">เหตุผลที่ไม่รับรอง (ผู้บันทึกจะเห็นข้อความนี้)<textarea className="inp mt-1 min-h-[6rem]" value={reason} onChange={e => setReason(e.target.value)} autoFocus placeholder="เช่น จำนวนไม่ตรงกับเอกสาร ไม่มีหลักฐานประกอบ" /></label>
      <div className="flex justify-end gap-2"><button className="btn sec" onClick={() => setRejecting(null)}>ยกเลิก</button><button className="btn red" disabled={!reason.trim()} onClick={confirmReject}>ยืนยันไม่รับรอง</button></div></div></div>}
    {editing && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-3 sm:p-6" role="dialog" aria-modal="true" aria-labelledby="edit-log-title"><div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl sm:p-6 space-y-4">
      <div className="flex items-start justify-between gap-3 border-b pb-3"><div><h2 id="edit-log-title" className="text-lg font-bold">แก้ไขรายการที่รอรับรอง</h2><p className="text-xs text-stone-500">แก้ไขข้อมูลได้ก่อนรับรองรายการ ระบบจะคำนวณแต้มและตรวจเงื่อนไขใหม่จากข้อมูลล่าสุด</p></div><button className="btn sec" onClick={() => setEditing(null)}>ปิด</button></div>
      {editError && <p role="alert" className="rounded-lg bg-red-50 border border-red-200 p-3 text-sm text-red-800">{editError}</p>}
      <label className="field-label">เวรที่ปฏิบัติ<select className="inp mt-1" value={form.shift || 'เช้า'} onChange={e => setForm({ ...form, shift: e.target.value })}>{SHIFTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <label className="field-label">วันที่ปฏิบัติงาน<input type="date" lang="th-TH" className="inp mt-1" value={form.work_date} onChange={e => setForm({...form, work_date:e.target.value})} onKeyDown={e => e.preventDefault()} onPaste={e => e.preventDefault()} onDrop={e => e.preventDefault()} onClick={e => { try { (e.currentTarget as HTMLInputElement).showPicker() } catch {} }} aria-label="เลือกวันที่ปฏิบัติงานจากปฏิทินเท่านั้น" /></label>
      <label className="field-label block">กิจกรรม
        <div className="relative mt-1">
          <input className="inp" type="search" autoComplete="off" value={editActivityQuery} onFocus={() => setEditActivityDropdownOpen(Boolean(editActivityQuery.trim()))} onChange={e => { setEditActivityQuery(e.target.value); setEditActivityDropdownOpen(Boolean(e.target.value.trim())) }} onKeyDown={e => { if (e.key === 'Escape') setEditActivityDropdownOpen(false); if (e.key === 'ArrowDown' && editActivityQuery.trim()) setEditActivityDropdownOpen(true) }} placeholder="พิมพ์รหัสหรือชื่อกิจกรรมเพื่อค้นหา" aria-expanded={editActivityDropdownOpen} aria-controls="edit-activity-options" role="combobox" aria-autocomplete="list" />
          {editActivityDropdownOpen && <div id="edit-activity-options" className="edit-activity-options absolute left-0 right-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl" role="listbox" aria-label="เลือกกิจกรรมที่จะแก้ไข">
            {editActivityOptions.length ? editActivityOptions.map((a: any) => <button type="button" key={a.code} role="option" aria-selected={form.activity_code === a.code} className="edit-activity-option" onMouseDown={e => e.preventDefault()} onClick={() => { setForm({ ...form, activity_code: a.code }); setEditActivityQuery(''); setEditActivityDropdownOpen(false) }}>
              <span className="edit-activity-code">{a.code}</span><span className="edit-activity-copy">{a.main_activity && <span className="edit-activity-main">{a.main_activity}</span>}<span className="edit-activity-title">{a.title}</span></span>
            </button>) : <p className="p-3 text-sm text-stone-500">ไม่พบกิจกรรมที่ตรงกับคำค้น</p>}
          </div>}
        </div>
        {selectedEditActivity && <div className="edit-activity-selected mt-2 rounded-lg border border-teal-200 bg-teal-50 p-3 text-sm"><b>{selectedEditActivity.code}</b>{selectedEditActivity.main_activity && <div className="edit-activity-main">{selectedEditActivity.main_activity}</div>}<div className="edit-activity-title">{selectedEditActivity.title}</div></div>}
      </label>
      {(() => { const a = acts.find((x:any) => x.code === form.activity_code); return a ? <div className={`rounded-xl border p-3 text-sm ${a.need_evidence ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-slate-50'}`}><b>{a.need_evidence ? 'หลักฐานที่ต้องใช้สำหรับกิจกรรมนี้ (จำเป็น)' : 'หลักฐานประกอบ'}</b><p className="mt-1 whitespace-pre-wrap">{a.definition || (a.need_evidence ? 'กรุณาระบุหลักฐานอ้างอิงที่ตรวจสอบได้' : 'สามารถระบุเอกสารหรือรูปถ่ายประกอบได้')}</p>{a.need_evidence && <p className="mt-2 text-xs">ต้องกรอกรายละเอียดหลักฐาน หรือมีรูปหลักฐานอย่างน้อย 1 อย่าง</p>}</div> : null })()}
      <label className="field-label">จำนวน ({acts.find((a:any) => a.code === form.activity_code)?.uom || editing.uom || 'หน่วย'})<input type="number" min="1" step="1" inputMode="numeric" className="inp mt-1" value={form.qty} onChange={e => { const v = e.target.value; if (v === '' || /^\d+$/.test(v)) setForm({...form, qty:v}) }} /></label>
      {selectedEditActivity && <div className="rounded-xl border border-teal-200 bg-teal-50 p-3 text-sm" aria-live="polite"><b>คะแนนตามกิจกรรมและจำนวนที่เลือก</b><div className="mt-1">อัตราคะแนนต่อหน่วย: {nf(editPointsPerUnit)} คะแนน</div><div>คะแนนรวมก่อนตรวจเพดานและเงื่อนไข: <b>{nf(editPointsTotal)} คะแนน</b></div><p className="mt-1 text-xs text-stone-600">คะแนนคำนวณจากเวลามาตรฐานและคะแนนต่อนาทีของสายงาน โดยไม่ใช้ตัวคูณบทบาท โดยระบบยังตรวจเงื่อนไขและเพดานคะแนนตามปกติ</p></div>}
      
      <label className="field-label">รายละเอียดกิจกรรมย่อย / รายละเอียดการดำเนินงาน <span className="required-mark">*</span><textarea required aria-required="true" className="inp mt-1 min-h-24" value={form.sub_activity} onChange={e => setForm({...form, sub_activity:e.target.value})} placeholder="จำเป็นต้องกรอก: ระบุชื่องานย่อย รายละเอียดสิ่งที่ทำ ผลลัพธ์ หรือขอบเขตงาน" /></label>
      <label className="field-label">รายละเอียดหลักฐาน {acts.find((a:any) => a.code === form.activity_code)?.need_evidence && <span className="text-red-700">* จำเป็น</span>}<textarea className="inp mt-1 min-h-24" value={form.evidence} onChange={e => setForm({...form, evidence:e.target.value})} placeholder={acts.find((a:any) => a.code === form.activity_code)?.need_evidence ? 'ระบุหลักฐานตามรายการที่แสดงด้านบน เช่น เลขที่เอกสาร วันที่ ผู้รับรอง หรือชื่อเอกสาร' : 'ระบุเอกสารอ้างอิงหรือคำอธิบายหลักฐาน (ถ้ามี)'} /></label>
      <div className="space-y-1"><label className="field-label">แนบรูปถ่ายหลักฐาน {acts.find((a:any) => a.code === form.activity_code)?.need_evidence && <span className="text-slate-600">(หรือกรอกรายละเอียดหลักฐานด้านบน)</span>}</label>
        <input className="inp" type="file" accept="image/*" capture="environment" onChange={e => { const f = e.target.files?.[0] || null; if (f && (!f.type.startsWith('image/') || f.size > 5 * 1024 * 1024)) { setEditError('กรุณาเลือกไฟล์รูปภาพ ขนาดไม่เกิน 5 MB'); e.target.value = ''; setEditEvidenceFile(null); return } setEditError(''); setEditEvidenceFile(f) }} />
        <p className="field-hint">แนบรูปใหม่ได้ 1 รูปต่อรายการ ขนาดไม่เกิน 5 MB</p>
        {editEvidenceFile && <p className="text-xs text-teal-800">ไฟล์ใหม่ที่เลือก: {editEvidenceFile.name}</p>}
      </div>
      {editing.evidence_image_path && <p className="text-xs text-stone-600">มีรูปหลักฐานเดิม: <button className="underline text-teal-800" onClick={() => openEvidence(sb, editing.evidence_image_path)}>ดูรูปหลักฐานเดิม</button>{editEvidenceFile ? ' · เมื่อบันทึก รูปใหม่จะถูกใช้แทนรูปเดิมในรายการ' : ' · หากไม่เลือกรูปใหม่ รูปเดิมจะคงอยู่'}</p>}
      <div className="rounded-lg bg-slate-50 p-3 text-sm">แต้มจะคำนวณใหม่ตามกิจกรรม จำนวน และบทบาทที่แก้ไข</div>
      <div className="flex flex-wrap gap-2"><button className="btn" disabled={saving} onClick={saveEdit}>{saving ? 'กำลังบันทึก…' : 'บันทึกการแก้ไข'}</button><button className="btn sec" disabled={saving} onClick={() => { setEditing(null); setEditEvidenceFile(null) }}>ยกเลิก</button>{isReturnedPending(editing) && <button type="button" className="btn sec !text-red-700 sm:ml-auto" disabled={saving} onClick={async () => { if (await del(editing.id)) { setEditing(null); setEditEvidenceFile(null) } }}>ลบรายการนี้</button>}</div>
    </div></div>}
  </div>
}

function ActivityLibrary({ sb, acts, positions, isAdmin, reloadActs, myLine, seeAll }: any) {
  const [query, setQuery] = useState('')
  const allLines = [...new Set([...(positions || []).map((p: any) => p.grp), ...(acts || []).flatMap((a: any) => a.eligible || [])])].filter((g: any) => g && g !== NO_LINE) as string[]
  const lines: string[] = seeAll ? [...LINE_ORDER.filter(l => allLines.includes(l)), ...allLines.filter(l => !LINE_ORDER.includes(l))] : ([myLine].filter((l: any) => l && l !== NO_LINE) as string[])
  const [line, setLine] = useState<string>(myLine && lines.includes(myLine) ? myLine : lines[0] || '')
  useEffect(() => { if (!lines.includes(line)) setLine(myLine && lines.includes(myLine) ? myLine : lines[0] || '') }, [lines.join('|')])
  const [showAdd, setShowAdd] = useState(false)
  const [editingCode, setEditingCode] = useState<string | null>(null)
  const [printingActivities, setPrintingActivities] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const groups = [...new Set((positions || []).map((p: any) => p.grp).filter((g: any) => g && g !== NO_LINE))] as string[]
  const [formLine, setFormLine] = useState<string>(line || '')
  const emptyForm = (_selectedLine: string = formLine) => ({ code: '', title: '', uom: '', minutes: '1', coLines: [] as string[], need_evidence: false, definition: '', note: '' })
  const [form, setForm] = useState<any>(() => emptyForm(line || ''))
  const codeRank = (c: string) => ({ ADM: 0, SVC: 1, ACD: 2 } as any)[String(c).slice(0, 3)] ?? 3
  const byCode = (a: any, b: any) => codeRank(a.code) - codeRank(b.code) || String(a.code).localeCompare(String(b.code))
  const inLine = (acts || []).filter((a: any) => (a.eligible || []).includes(line))
  const activityPrintSet = [...inLine].sort(byCode)
  const summaryHeaders = ['ลำดับ', 'กิจกรรม', 'หน่วยนับ', 'เวลามาตรฐาน (นาที)', 'คะแนนต่อนาที', 'คุณค่างาน', 'คะแนนปรับแล้ว (Workpoint)']
  // อัตราคะแนนต่อนาทีของสายงาน = ค่าที่พบมากที่สุดในตำแหน่งของสายงานนั้น
  const lineRateOf = (grp: string) => {
    const rates = (positions || []).filter((p: any) => p.grp === grp).map((p: any) => Number(p.rate)).filter((r: number) => r > 0)
    if (!rates.length) return 0
    const count = new Map<number, number>(); rates.forEach((r: number) => count.set(r, (count.get(r) || 0) + 1))
    return [...count.entries()].sort((x, y) => y[1] - x[1] || x[0] - y[0])[0][0]
  }
  const ratePerMinute = lineRateOf(line)
  const activityDescription = (a: any) => [String(a.main_activity || '').trim(), String(a.title || '').trim().replace(/\s+(?=\d+\s*[.)]\s*\S)/g, '\n')].filter(Boolean).join('\n')
  const activityRows = (items: any[]) => items.map((a, index) => [index + 1, activityDescription(a), a.uom || '', Math.round(Number(a.minutes || 0)), ratePerMinute, 1, Math.round(Number(a.minutes || 0) * ratePerMinute * 100) / 100])
  const codePrefixOf = (l: string) => {
    if (LINE_CODE_PREFIX[l]) return LINE_CODE_PREFIX[l]
    const own = (acts || []).find((x: any) => (x.eligible || [])[0] === l && /^[A-Za-z]+-/.test(String(x.code || '')))
    return own ? String(own.code).match(/^([A-Za-z]+)-/)![1].toUpperCase() : 'ACT'
  }
  // รหัสถัดไปของสายงาน = ตัวนำหน้าสายงาน + เลขรันสูงสุดที่มีอยู่ + 1 (3 หลัก)
  const nextCodeFor = (l: string, codes: string[]) => {
    const prefix = codePrefixOf(l)
    const max = codes.map(c => String(c || '').toUpperCase()).filter(c => c.startsWith(prefix + '-')).map(c => Number(c.match(/(\d+)$/)?.[1] || 0)).reduce((m: number, n: number) => Math.max(m, n), 0)
    return prefix + '-' + String(max + 1).padStart(3, '0')
  }
  const localCodes = (acts || []).map((x: any) => x.code)
  const formRate = lineRateOf(formLine)
  const shownCode = editingCode ? form.code : (formLine ? nextCodeFor(formLine, localCodes) : '')
  const formWorkpoint = Math.round(Number(form.minutes || 0) * formRate * 1 * 100) / 100
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const filtered = inLine.filter((a: any) => terms.every(t => [a.code, a.main_activity, a.title, a.definition, a.note].join(' ').toLowerCase().includes(t))).sort(byCode)
  const exportActivitySet = () => {
    const esc = (value: any) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
    const col = (n: number) => { let s = ''; while (n) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26) } return s }
    const allRows: any[][] = [summaryHeaders, ...activityRows(activityPrintSet)]
    const xmlRows = allRows.map((row, ri) => `<row r="${ri + 1}">${row.map((value, ci) => {
      const ref = `${col(ci + 1)}${ri + 1}`
      const style = ri === 0 ? 1 : ci === 4 ? 4 : ci === 6 ? 3 : 2
      return typeof value === 'number' ? `<c r="${ref}" s="${style}"><v>${value}</v></c>` : `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${esc(value)}</t></is></c>`
    }).join('')}</row>`).join('')
    const sheetName = (LINE_LABEL[line] || line || 'กิจกรรม').replace(/[\\/?*:[\]]/g, ' ').slice(0, 31)
    const files: [string, string][] = [
      ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
      ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${esc(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
      ['xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="0.000"/><numFmt numFmtId="165" formatCode="0.00"/></numFmts><fonts count="2"><font><sz val="10"/><name val="Arial"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="10"/><name val="Arial"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF404040"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FF777777"/></left><right style="thin"><color rgb="FF777777"/></right><top style="thin"><color rgb="FF777777"/></top><bottom style="thin"><color rgb="FF777777"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="1" applyBorder="1"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" applyBorder="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="165" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1"><alignment horizontal="right" vertical="top"/></xf><xf numFmtId="164" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1"><alignment horizontal="right" vertical="top"/></xf></cellXfs></styleSheet>'],
      ['xl/worksheets/sheet1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="7" customWidth="1"/><col min="2" max="2" width="55" customWidth="1"/><col min="3" max="3" width="16" customWidth="1"/><col min="4" max="7" width="18" customWidth="1"/></cols><sheetData>${xmlRows}</sheetData><autoFilter ref="A1:G${allRows.length}"/><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/><pageSetup orientation="portrait" paperSize="9"/></worksheet>`]
    ]
    const encoder = new TextEncoder()
    const crcTable = new Uint32Array(256)
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0 }
    const crc32 = (bytes: Uint8Array) => { let c = 0xffffffff; for (const b of bytes) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
    const chunks: Uint8Array[] = []; const central: Uint8Array[] = []; let offset = 0
    const u16 = (v: number) => [v & 255, (v >>> 8) & 255]; const u32 = (v: number) => [...u16(v & 65535), ...u16(Math.floor(v / 65536))]
    for (const [name, content] of files) {
      const nb = encoder.encode(name), data = encoder.encode(content), crc = crc32(data)
      const local = new Uint8Array([...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(nb.length), ...u16(0), ...nb, ...data])
      const dir = new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(nb.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset), ...nb])
      chunks.push(local); central.push(dir); offset += local.length
    }
    const centralSize = central.reduce((n, a) => n + a.length, 0)
    chunks.push(...central, new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(centralSize), ...u32(offset), ...u16(0)]))
    const url = URL.createObjectURL(new Blob(chunks, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
    const link = document.createElement('a')
    const safeLine = (LINE_LABEL[line] || line || 'สายงาน').replace(/[\\/:*?"<>|]/g, '_')
    link.href = url
    link.download = `คลังกิจกรรม_P4P_${safeLine}_${today()}.xlsx`
    document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url)
  }
  useEffect(() => {
    if (!printingActivities) return
    const afterPrint = () => { document.body.classList.remove('print-activity-library'); setPrintingActivities(false) }
    window.addEventListener('afterprint', afterPrint)
    const timer = window.setTimeout(() => window.print(), 100)
    return () => { window.clearTimeout(timer); window.removeEventListener('afterprint', afterPrint) }
  }, [printingActivities])
  // แก้ไขเฉพาะช่องที่อยู่ในฟอร์ม: กิจกรรมหลัก / ด้าน / ขีดจำกัดต่อวัน-เดือน ของกิจกรรมเดิมจะไม่ถูกแตะ
  const buildPayload = () => ({
    title: form.title.trim(), uom: form.uom.trim(), minutes: Number(form.minutes),
    // สายงานหลักอยู่ลำดับแรก ตามด้วยสายงานที่มีสิทธิ์ทำร่วม
    eligible: [formLine, ...(form.coLines || []).filter((l: string) => l && l !== formLine)],
    need_evidence: form.need_evidence, definition: form.definition.trim() || null,
    use_role_mult: false, note: form.note.trim() || null
  })
  const validateForm = () => {
    if (!formLine) return 'กรุณาเลือกสายงานก่อน'
    if (!form.title.trim() || !form.uom.trim()) return 'กรุณากรอกชื่อกิจกรรมและหน่วยนับให้ครบ'
    if (!form.minutes || Number(form.minutes) <= 0) return 'เวลามาตรฐาน (นาที) ต้องมากกว่า 0'
    if (form.need_evidence && !form.definition.trim()) return 'กิจกรรมที่บังคับแนบหลักฐาน ต้องระบุรายละเอียด/หลักฐานที่ต้องใช้ให้ชัดเจนก่อนบันทึก'
    return ''
  }
  const add = async () => {
    setMsg('')
    const problem = validateForm()
    if (problem) { setMsg(problem); return }
    setBusy(true)
    // นับรหัสต่อจากฐานข้อมูลจริง (รวมกิจกรรมที่ถูกเพิกถอน) เพื่อไม่ให้ซ้ำ
    const prefix = codePrefixOf(formLine)
    const { data: existing, error: codeError } = await sb.from('activities').select('code').ilike('code', prefix + '-%')
    if (codeError) { setBusy(false); setMsg('ตรวจรหัสกิจกรรมไม่สำเร็จ: ' + codeError.message); return }
    const code = nextCodeFor(formLine, (existing || []).map((r: any) => r.code))
    const { error } = await sb.from('activities').insert({ ...buildPayload(), code, domain: 'บริการ', category: null, main_activity: null, max_day: null, max_month: null, active: true })
    setBusy(false)
    if (error) { setMsg(error.code === '23505' ? 'รหัสกิจกรรมซ้ำกับที่เพิ่งมีการเพิ่ม กรุณากดบันทึกอีกครั้ง' : 'เพิ่มกิจกรรมไม่สำเร็จ: ' + error.message); return }
    setForm(emptyForm()); setShowAdd(false); setMsg(`เพิ่มกิจกรรม ${code} สำเร็จ`); reloadActs()
  }
  const beginEditActivity = (a: any) => {
    const elig: string[] = Array.isArray(a.eligible) ? a.eligible : []
    setEditingCode(a.code)
    setFormLine(elig[0] || line || '')
    setForm({ code: a.code, title: a.title || '', uom: a.uom || '', minutes: String(a.minutes ?? 1), coLines: elig.slice(1), need_evidence: Boolean(a.need_evidence), definition: a.definition || '', note: a.note || '' })
    setShowAdd(true)
    setMsg('')
  }
  const saveActivityEdit = async () => {
    setMsg('')
    if (!editingCode) return
    const problem = validateForm()
    if (problem) { setMsg(problem); return }
    setBusy(true)
    const { error } = await sb.from('activities').update(buildPayload()).eq('code', editingCode)
    setBusy(false)
    if (error) { setMsg('แก้ไขกิจกรรมไม่สำเร็จ: ' + error.message); return }
    setForm(emptyForm()); setShowAdd(false); setEditingCode(null); setMsg(`บันทึกการแก้ไขกิจกรรม ${editingCode} สำเร็จ`); reloadActs()
  }
  const cancelForm = () => { setShowAdd(false); setEditingCode(null); setFormLine(line || ''); setForm(emptyForm(line || '')); setMsg('') }
  const toggleCoLine = (l: string, on: boolean) => setForm({ ...form, coLines: on ? [...new Set([...(form.coLines || []), l])] : (form.coLines || []).filter((x: string) => x !== l) })
  const deactivate = async (a: any) => {
    if (!(await appConfirm(`ยืนยันเพิกถอนกิจกรรม ${a.code} — ${a.title} หรือไม่? กิจกรรมจะไม่ปรากฏในรายการบันทึกใหม่ แต่ประวัติที่บันทึกไว้จะยังคงอยู่`))) return
    const { error } = await sb.from('activities').update({ active: false }).eq('code', a.code)
    if (error) { setMsg('เพิกถอนกิจกรรมไม่สำเร็จ: ' + error.message); return }
    setMsg(`เพิกถอนกิจกรรม ${a.code} แล้ว`); reloadActs()
  }
  return <div className="space-y-4">
    <div className="card space-y-3">
      <div className="flex flex-wrap items-center gap-3"><div className="mr-auto"><h2 className="text-lg font-bold">คลังกิจกรรม P4P</h2><p className="text-sm text-stone-600">{seeAll ? 'ค้นหาและศึกษารายละเอียด เกณฑ์การนับแต้ม และหลักฐานประกอบ แยกตามสายงาน (เห็นทุกสายงาน)' : 'แสดงเฉพาะกิจกรรมของตำแหน่งของคุณ ค้นหาและศึกษาเกณฑ์การนับแต้มและหลักฐานประกอบ'}</p></div>
      {isAdmin && <button className="btn" onClick={() => { if (showAdd) cancelForm(); else { setFormLine(line || ''); setForm(emptyForm(line || '')); setShowAdd(true); setMsg('') } }}>{showAdd ? 'ปิดแบบฟอร์ม' : '+ เพิ่มกิจกรรม'}</button>}</div>
      {msg && !showAdd && <p role="status" className="rounded-lg border border-teal-200 bg-teal-50 p-3 text-sm text-teal-900">{msg}</p>}
      {showAdd && isAdmin && <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-4 space-y-3">
        <h3 className="font-bold">{editingCode ? `แก้ไขกิจกรรม ${editingCode}` : 'เพิ่มกิจกรรมเข้าคลัง'}</h3>
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="field-label">1. เลือกสายงาน<select className="inp mt-1" value={formLine} disabled={Boolean(editingCode)} onChange={e => { const l = e.target.value; setFormLine(l); setForm({ ...form, coLines: (form.coLines || []).filter((x: string) => x !== l) }) }}><option value="">-- เลือกสายงานก่อน --</option>{groups.map((g: string) => <option key={g} value={g}>{g}</option>)}</select></label>
          <label className="field-label">2. รหัสกิจกรรม (นับต่ออัตโนมัติตามสายงาน)<input className="inp mt-1 bg-stone-100" value={shownCode} readOnly placeholder="เลือกสายงานก่อน" /><span className="mt-1 block text-xs text-stone-500">ระบบนับต่อจากรหัสล่าสุดของสายงานที่เลือก และตรวจซ้ำอีกครั้งตอนบันทึก</span></label>
          <label className="field-label sm:col-span-2">3. ชื่อกิจกรรม<input className="inp mt-1" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="ชื่อกิจกรรม (ใช้ค้นหาตอนบันทึก)" /></label>
          <label className="field-label">4. หน่วยนับ<input className="inp mt-1" value={form.uom} onChange={e => setForm({ ...form, uom: e.target.value })} placeholder="เช่น ครั้ง, ราย, ชั่วโมง" /></label>
          <label className="field-label">5. เวลามาตรฐาน (นาที)<input type="number" min="0.01" step="0.01" className="inp mt-1" value={form.minutes} onChange={e => setForm({ ...form, minutes: e.target.value })} /></label>
          <label className="field-label">6. คะแนนต่อนาที (ตามอัตราของสายงาน)<input className="inp mt-1 bg-stone-100" readOnly value={formLine ? formRate.toFixed(3) : ''} placeholder="เลือกสายงานก่อน" />{formLine && !formRate && <span className="mt-1 block text-xs text-red-700">สายงานนี้ยังไม่มีอัตราคะแนนต่อนาที โปรดตั้งค่าที่แท็บ "ตั้งค่า"</span>}</label>
          <label className="field-label">7. คุณค่างาน (กำหนดตายตัว)<input className="inp mt-1 bg-stone-100" readOnly value="1" /></label>
          <label className="field-label sm:col-span-2">8. คะแนนปรับแล้ว (Workpoint) — คำนวณอัตโนมัติ<input className="inp mt-1 bg-stone-100 font-semibold" readOnly value={formLine ? formWorkpoint.toFixed(2) : ''} placeholder="เลือกสายงานก่อน" /><span className="mt-1 block text-xs text-stone-500">= เวลามาตรฐาน × คะแนนต่อนาที × คุณค่างาน</span></label>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.need_evidence} onChange={e => setForm({ ...form, need_evidence: e.target.checked })} />9. บังคับแนบหลักฐานประกอบ</label>
        <label className="field-label">10. รายละเอียดกิจกรรม / หลักฐานที่ต้องใช้{form.need_evidence && <span className="text-red-700"> *</span>}<textarea className="inp mt-1 min-h-24" value={form.definition} onChange={e => setForm({ ...form, definition: e.target.value })} placeholder="อธิบายขอบเขต เกณฑ์การนับ และเอกสาร/หลักฐานที่ต้องแนบให้ตรวจสอบได้" /></label>
        <label className="field-label">11. หมายเหตุ<textarea className="inp mt-1 min-h-16" value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} /></label>
        <fieldset className="rounded-lg border border-stone-300 bg-white p-3"><legend className="field-label px-1">12. สายงานที่มีสิทธิ์ทำกิจกรรมร่วม (นอกเหนือจากสายงานหลัก) เลือกได้หลายสายงาน</legend>
          {!formLine ? <p className="text-sm text-stone-500">เลือกสายงานหลักด้านบนก่อน</p> : <div className="grid sm:grid-cols-2 gap-1">{groups.filter((g: string) => g !== formLine).map((g: string) => <label key={g} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={(form.coLines || []).includes(g)} onChange={e => toggleCoLine(g, e.target.checked)} />{g}</label>)}</div>}
          <p className="mt-2 text-xs text-stone-500">สายงานหลัก: <b>{formLine || '—'}</b>{(form.coLines || []).length > 0 && <> · ทำร่วมได้: <b>{(form.coLines || []).join(', ')}</b></>} · ผลตามที่เลือกทันที: ตำแหน่งในสายงานเหล่านี้จะเห็นและบันทึกกิจกรรมนี้ได้ และนับคะแนนตามอัตราของสายงานตนเอง</p>
        </fieldset>
        {msg && <p role="alert" className="text-sm text-red-700">{msg}</p>}
        <div className="flex flex-wrap gap-2"><button className="btn" disabled={busy} onClick={editingCode ? saveActivityEdit : add}>{busy ? 'กำลังบันทึก…' : editingCode ? 'บันทึกการแก้ไข' : 'บันทึกกิจกรรมใหม่'}</button><button className="btn sec" disabled={busy} onClick={cancelForm}>ยกเลิก</button></div>
      </div>}
      <div className="grid gap-3">
        {lines.length > 1 ? <div className="flex flex-wrap gap-2" role="tablist" aria-label="สายงาน">{lines.map(l => { const on = line === l; const n = (acts || []).filter((a: any) => (a.eligible || []).includes(l)).length
          return <button key={l} type="button" role="tab" aria-selected={on} onClick={() => setLine(l)} className={'rounded-lg border px-3 py-1.5 text-sm font-semibold ' + (on ? 'border-teal-700 bg-teal-700 text-white' : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50')}>{LINE_LABEL[l] || l}<span className="ml-1.5 text-xs opacity-80">{n}</span></button> })}</div>
          : <p className="text-sm text-stone-700">ชุดกิจกรรมของตำแหน่งคุณ: <b className="text-teal-900">{LINE_LABEL[line] || line || 'ยังไม่กำหนด'}</b>{!line && ' · ตำแหน่งนี้ยังไม่มีชุดกิจกรรม โปรดแจ้งผู้ดูแลระบบ'}</p>}
        <div className="flex flex-wrap items-center gap-2"><input className="inp min-w-[220px] flex-1" value={query} onChange={e => setQuery(e.target.value)} placeholder="ค้นหา: รหัส กิจกรรมหลัก กิจกรรมย่อย หรือหลักฐาน (พิมพ์หลายคำได้)…" /><button type="button" className="btn sec whitespace-nowrap" disabled={!line || !activityPrintSet.length} onClick={() => { document.body.classList.add('print-activity-library'); setPrintingActivities(true) }}>พิมพ์ชุดกิจกรรม</button><button type="button" className="btn sec whitespace-nowrap" disabled={!line || !activityPrintSet.length} onClick={exportActivitySet}>ส่งออก Excel (.xlsx)</button></div>
      </div>
      <p className="text-xs text-stone-500">สายงาน {LINE_LABEL[line] || line} · แสดง {filtered.length} รายการ</p>
    </div>
    {filtered.length === 0 ? <div className="card text-center text-stone-500">ไม่พบกิจกรรมที่ตรงกับคำค้นหา</div> :
      <div className="card overflow-x-auto p-0">
        <table className={`activity-library-table w-full ${isAdmin ? 'admin-table min-w-[960px]' : 'min-w-[760px]'} border-collapse text-sm`}>
          <thead><tr>{summaryHeaders.map(h => <th key={h}>{h}</th>)}{isAdmin && <th>จัดการ</th>}</tr></thead>
          <tbody>{filtered.map((a: any, index: number) => <tr key={a.code} className="align-top">
            <td className="whitespace-nowrap text-center">{index + 1}</td>
            <td><div className="whitespace-pre-line font-medium">{activityDescription(a)}</div></td>
            <td>{a.uom || '—'}</td><td className="text-right">{Math.round(Number(a.minutes || 0))}</td><td className="text-right">{ratePerMinute.toFixed(3)}</td><td className="text-right">1</td><td className="text-right">{(Number(a.minutes || 0) * ratePerMinute).toFixed(2)}</td>
            {isAdmin && <td className="whitespace-nowrap"><div className="flex flex-col items-start gap-1"><button className="btn sec !py-0.5" onClick={() => beginEditActivity(a)}>แก้ไข</button><button className="btn sec !py-0.5 !text-red-700" onClick={() => deactivate(a)}>เพิกถอน</button></div></td>}
          </tr>)}</tbody>
        </table>
      </div>}
    {printingActivities && createPortal(<div className="activity-library-print"><h1>คลังกิจกรรม P4P</h1><h2>{LINE_LABEL[line] || line}</h2><p>รายการกิจกรรมทั้งหมดในชุดสายงาน · {activityPrintSet.length} รายการ · พิมพ์วันที่ {formatThaiShortDate(today())}</p><table><thead><tr>{summaryHeaders.map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>{activityRows(activityPrintSet).map((row, ri) => <tr key={ri}>{row.map((value, ci) => <td key={ci} className={ci === 1 ? 'activity-description' : 'activity-number'}>{value}</td>)}</tr>)}</tbody></table></div>, document.body)}
  </div>
}

function GroupHeadsReport({ sb, profile, groupName, people = [], allPeople = [], month, positions = [], units = [], acts = [] }: any) {
  // กลุ่มงานวิจัยและพัฒนาการพยาบาลไม่มีหน่วยงานย่อย: แสดงบุคลากรทั้งหมดของกลุ่มงาน (ไม่จำกัดเฉพาะผู้ที่มี org_role = หัวหน้ากลุ่มงาน)
  const normGroupText = (v: any) => String(v || '').normalize('NFC').replace(/\s+/g, ' ').trim()
  const isResearchDevelopmentGroup = normGroupText(groupName) === 'กลุ่มงานวิจัยและพัฒนาการพยาบาล'
  const [heads, setHeads] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [detailFor, setDetailFor] = useState<any>(null)
  const [printReport, setPrintReport] = useState(false)
  const [monthClosed, setMonthClosed] = useState<boolean | null>(null)
  useEffect(() => {
    if (!month) { setMonthClosed(false); return }
    let alive = true
    setMonthClosed(null)
    sb.rpc('p4p_month_is_closed', { p_month: month + '-01' }).then(({ data, error }: any) => {
      if (alive) setMonthClosed(!error && data === true)
    }).catch(() => { if (alive) setMonthClosed(false) })
    return () => { alive = false }
  }, [sb, month])
  const [leaveReportOpen, setLeaveReportOpen] = useState(false)
  const [groupLeaveData, setGroupLeaveData] = useState<Record<string, any>>({})
  const [groupLeaveDrafts, setGroupLeaveDrafts] = useState<Record<string, any>>({})
  const [groupLeaveSaving, setGroupLeaveSaving] = useState<Record<string, boolean>>({})
  const [groupLeaveMessages, setGroupLeaveMessages] = useState<Record<string, string>>({})
  const [groupLeaveEditing, setGroupLeaveEditing] = useState<Record<string, boolean>>({})
  const [printingPerson, setPrintingPerson] = useState<any>(null)
  const [rates, setRates] = useState<Record<string, number>>({})
  const [payGroups, setPayGroups] = useState<any[]>([])
  const [closedPayoutLines, setClosedPayoutLines] = useState<any[]>([])
  useEffect(() => {
    let alive = true
    if (!month) { setClosedPayoutLines([]); return () => { alive = false } }
    sb.from('p4p_closed_months').select('result').eq('month', month + '-01').maybeSingle().then(({ data, error }: any) => {
      if (!alive) return
      if (error) { console.error('โหลด Snapshot การจ่ายเงินกลุ่มงานไม่สำเร็จ:', error); setClosedPayoutLines([]); return }
      const lines = Array.isArray(data?.result?.lines) ? data.result.lines : []
      setClosedPayoutLines(lines)
    }).catch((error: any) => { if (alive) { console.error('โหลด Snapshot การจ่ายเงินกลุ่มงานไม่สำเร็จ:', error); setClosedPayoutLines([]) } })
    return () => { alive = false }
  }, [sb, month])
  // Load only the selected group's head activities instead of the whole hospital.
  // This avoids monthly RPC timeouts that made existing approved scores appear as zero.
  const headPersonIds = heads.map((p: any) => p.id || p.person_id).filter((id: any) => !!id).map((id: any) => String(id))
  const [rowsAll, reload, logsState] = useLogs(sb, month, headPersonIds, null)
  const calendarWorkingDays = useCalendarWorkingDays(sb, month)
  useEffect(() => {
    let alive = true
    setLoading(true)
    sb.rpc('directory_group_staff', { p_group_name: groupName }).then(({ data, error }: any) => {
      if (!alive) return
      if (error) { console.error('โหลดหัวหน้ากลุ่มงานไม่สำเร็จ', error); setHeads([]) }
      else setHeads((Array.isArray(data) ? data : [])
        .filter((p: any) => isResearchDevelopmentGroup
          ? normGroupText(p.nursing_group) === 'กลุ่มงานวิจัยและพัฒนาการพยาบาล' && p.active !== false
          : String(p.org_role || '').includes('หัวหน้ากลุ่มงาน'))
        .map((p: any) => {
          const displayName = p.full_name || `${p.prefix || ''}${p.first_name || ''} ${p.last_name || ''}`.trim()
          const personRecords = [...(allPeople || []), ...(people || [])].filter((x: any, i: number, a: any[]) => a.findIndex((y: any) => y.id === x.id) === i)
          const normPersonKey = (v: any) => String(v || '').normalize('NFC').replace(/\s+/g, '').trim()
          const linked = personRecords.find((x: any) => (p.person_id && String(x.id) === String(p.person_id)) || (p.source_row != null && Number(x.staff_directory_id) === Number(p.source_row)) || normPersonKey(x.name) === normPersonKey(displayName))
          return { ...linked, ...p, id: linked?.id || p.person_id || null, name: displayName || linked?.name, displayName, group_name: groupName, staff_directory_id: p.source_row ?? linked?.staff_directory_id, unit_id: linked?.unit_id ?? p.unit_id ?? null, position: p.position || linked?.position, org_role: p.org_role || linked?.org_role, active: p.active !== false }
        })
        .filter((p: any) => p.displayName)
        .filter((p: any, i: number, a: any[]) => a.findIndex((x: any) => x.displayName === p.displayName) === i)
        .sort((a: any, b: any) => a.displayName.localeCompare(b.displayName, 'th')))
      setLoading(false)
    })
    return () => { alive = false }
  }, [sb, groupName, people, allPeople, isResearchDevelopmentGroup])
  useEffect(() => {
    let alive = true
    sb.from('pay_groups').select('id,full_amount').order('id').then(({ data, error }: any) => {
      if (alive) setPayGroups(!error && Array.isArray(data) ? data : [])
    })
    return () => { alive = false }
  }, [sb])
  useEffect(() => {
    let alive = true
    const groupUnitIds = (units || []).filter((u: any) => String(u.parent_group || '').trim() === String(groupName || '').trim()).map((u: any) => Number(u.id)).filter(Number.isFinite)
    if (!groupUnitIds.length || !month) { setRates({}); return }
    sb.from('unit_settings').select('unit_id,baht_per_point').in('unit_id', groupUnitIds).eq('month', month + '-01').then(({ data, error }: any) => {
      if (!alive) return
      if (error) { console.error('โหลดอัตราเงินเพิ่มของกลุ่มงานไม่สำเร็จ', error); setRates({}); return }
      setRates(Object.fromEntries((data || []).map((x: any) => [String(x.unit_id), Number(x.baht_per_point || 0)])))
    })
    return () => { alive = false }
  }, [sb, groupName, month, units])
  const monthText = month ? new Date(month + '-01T00:00:00').toLocaleDateString('th-TH', { month: 'long', year: 'numeric' }) : ''
  useEffect(() => {
    let alive = true
    if (!groupName || !month) { setGroupLeaveData({}); setGroupLeaveDrafts({}); return () => { alive = false } }
    const headStaffIds = heads.map((p: any) => Number(p.staff_directory_id ?? p.directory_source_row)).filter((id: number) => Number.isFinite(id) && id > 0)
    Promise.all([
      sb.from('p4p_group_monthly_leave').select('staff_directory_id,personal_leave_days,sick_leave_days,annual_leave_days,other_notes')
        .eq('group_name', groupName).eq('month', month + '-01'),
      headStaffIds.length
        ? sb.from('p4p_monthly_leave').select('staff_directory_id,personal_leave_days,sick_leave_days,annual_leave_days,other_notes').in('staff_directory_id', headStaffIds).eq('month', month + '-01')
        : Promise.resolve({ data: [], error: null })
    ]).then(([groupResult, unitResult]: any[]) => {
      if (!alive) return
      if (groupResult.error) console.error('โหลดข้อมูลวันลากลุ่มงานไม่สำเร็จ:', groupResult.error)
      if (unitResult.error) console.error('โหลดข้อมูลวันลารายหน่วยงานไม่สำเร็จ:', unitResult.error)
      const toLeaveMap = (data: any[]) => Object.fromEntries((data || []).map((x: any) => [String(x.staff_directory_id), {
        personal_leave_days: Number(x.personal_leave_days || 0), sick_leave_days: Number(x.sick_leave_days || 0), annual_leave_days: Number(x.annual_leave_days || 0), other_notes: String(x.other_notes || '')
      }]))
      // ใช้ข้อมูลรายหน่วยงานเป็นหลัก หากไม่มีจึงใช้ข้อมูลที่เคยบันทึกในระดับกลุ่มงาน
      const mapped = { ...toLeaveMap(groupResult.data || []), ...toLeaveMap(unitResult.data || []) }
      setGroupLeaveData(mapped)
      setGroupLeaveDrafts(Object.fromEntries(Object.entries(mapped).map(([k, v]) => [k, {
        personal_leave_days: String((v as any).personal_leave_days), sick_leave_days: String((v as any).sick_leave_days), annual_leave_days: String((v as any).annual_leave_days), other_notes: String((v as any).other_notes || '')
      }])))
      setGroupLeaveEditing({})
    })
    return () => { alive = false }
  }, [sb, groupName, month, heads])
  const saveGroupLeave = async (person: any) => {
    const staffId = Number(person.staff_directory_id ?? person.directory_source_row)
    if (!staffId) { appAlert('ไม่พบรหัสบุคลากรจากทะเบียนกลาง จึงยังบันทึกข้อมูลวันลาไม่ได้'); return }
    const key = String(staffId)
    const draft = groupLeaveDrafts[key] || { personal_leave_days: '0', sick_leave_days: '0', annual_leave_days: '0', other_notes: '' }
    const values: any = {}
    for (const field of ['personal_leave_days', 'sick_leave_days', 'annual_leave_days']) {
      const raw = String(draft[field] ?? '0').trim()
      const value = raw === '' ? 0 : Number(raw)
      if (!Number.isFinite(value) || value < 0) { setGroupLeaveMessages(v => ({ ...v, [key]: 'กรุณากรอกจำนวนวันลาเป็นตัวเลขตั้งแต่ 0 ขึ้นไป' })); return }
      values[field] = value
    }
    setGroupLeaveSaving(v => ({ ...v, [key]: true })); setGroupLeaveMessages(v => ({ ...v, [key]: '' }))
    values.other_notes = String(draft.other_notes || '').trim()
    const personSummary = sum.find((x: any) => Number(x.p.staff_directory_id ?? x.p.directory_source_row) === staffId)
    const leaveDays = values.personal_leave_days + values.sick_leave_days + values.annual_leave_days
    const eligibleDays = calculateNetWorkDays(personSummary?.rs || [], calendarWorkingDays, leaveDays)
    if (eligibleDays <= 0 && !values.other_notes) { setGroupLeaveMessages(v => ({ ...v, [key]: 'กรุณาระบุหมายเหตุอื่นๆ เนื่องจากบุคลากรรายนี้ไม่มีสิทธิ์รับเงิน' })); return }
    const { error } = await sb.from('p4p_group_monthly_leave').upsert({ staff_directory_id: staffId, group_name: groupName, month: month + '-01', ...values }, { onConflict: 'staff_directory_id,group_name,month' })
    setGroupLeaveSaving(v => ({ ...v, [key]: false }))
    if (error) setGroupLeaveMessages(v => ({ ...v, [key]: 'บันทึกไม่สำเร็จ: ' + error.message }))
    else {
      setGroupLeaveData(v => ({ ...v, [key]: values }))
      window.dispatchEvent(new CustomEvent('p4p-leave-saved'))
      setGroupLeaveMessages(v => ({ ...v, [key]: 'บันทึกแล้ว' }))
      setGroupLeaveEditing(v => ({ ...v, [key]: false }))
    }
  }
  const groupRateValues = [...new Set(Object.values(rates).map((n: number) => Number(n)).filter((n: number) => Number.isFinite(n) && n > 0))]
  const groupRate = groupRateValues[0] || 0
  const sum = useMemo(() => heads.map((p: any, index: number) => {
    const rs = rowsAll.filter((r: any) => String(r.person_id) === String(p.id) || (p.person_id && String(r.person_id) === String(p.person_id)))
    const approved = rs.filter((r: any) => r.status === 'approved')
    const submitted = rs.filter((r: any) => r.status === 'pending' || r.status === 'approved')
    const workPoints = approved.reduce((t: number, r: any) => t + Number(r.counted_points || 0), 0)
    const submittedRawPoints = submitted.reduce((t: number, r: any) => t + Number(r.counted_points || 0), 0)
    const g = guaranteeForPosition(p.position, positions, p.org_role)
    const unitName = p.unit_name || units.find((u: any) => Number(u.id) === Number(p.unit_id))?.name || ''
    const scoring = scoreBreakdown(p.position, positions, p.org_role, workPoints, month, unitName)
    const submittedPoints = scoreBreakdown(p.position, positions, p.org_role, submittedRawPoints, month, unitName).activityPoints
    const roleGuarantee = scoring.roleGuarantee
    const displayedWorkPoints = scoring.activityPoints
    const performancePoints = Math.min(scoring.performance, scoring.totalPerformanceCap)
    const excess = scoring.excess
    const positionInfo = (positions || []).find((x: any) => String(x.name || '').normalize('NFC').replace(/[\s　]+/g, '').trim() === String(p.position || '').normalize('NFC').replace(/[\s　]+/g, '').trim())
    const allocation = Number(payGroups.find((x: any) => Number(x.id) === Number(positionInfo?.pay_group))?.full_amount || 0)
    const rate = p.unit_id != null && rates[String(p.unit_id)] != null ? Number(rates[String(p.unit_id)]) : groupRate
    const staffId = Number(p.staff_directory_id ?? p.directory_source_row)
    const leaveKey = String(staffId || '')
    const leave = groupLeaveDrafts[leaveKey] || groupLeaveData[leaveKey] || {}
    const leaveDays = Number(leave.personal_leave_days || 0) + Number(leave.sick_leave_days || 0) + Number(leave.annual_leave_days || 0)
    const days = calculateNetWorkDays(approved, calendarWorkingDays, leaveDays)
    const paymentEligible = days > 0
    const estimatedBasePay = basePayoutForMonth(month, allocation, performancePoints, g, paymentEligible)
    const snapshotLine = closedPayoutLines.find((line: any) =>
      (staffId > 0 && Number(line.staff_directory_id) === staffId) ||
      (p.id && String(line.id || '') === String(p.id)) ||
      (p.person_id && String(line.id || '') === String(p.person_id))
    )
    const basePay = snapshotLine ? Number(snapshotLine.activity ?? snapshotLine.base_amount ?? estimatedBasePay) : estimatedBasePay
    const extraPay = snapshotLine ? Number(snapshotLine.extra ?? snapshotLine.extra_amount ?? 0) : (paymentEligible ? excess * rate : 0)
    const payout = snapshotLine ? Number(snapshotLine.total ?? snapshotLine.total_amount ?? (basePay + extraPay)) : (paymentEligible ? basePay + extraPay : 0)
    const pendingWorkDays = countWorkDays(rs.filter((r: any) => r.status === 'pending'))
    return { p, order: index + 1, g, roleGuarantee, workPoints: displayedWorkPoints, submittedPoints, pendingWorkDays, days, performancePoints, excess, rate, allocation, basePay, extraPay, payout, rs }
  }), [heads, rowsAll, positions, rates, groupRate, payGroups, month, calendarWorkingDays, groupLeaveData, groupLeaveDrafts, closedPayoutLines])
  const groupHeadTitle = String(groupName || '').includes('ผู้คลอด')
    ? 'รักษาการหัวหน้ากลุ่มงาน' + String(groupName).replace(/^กลุ่มงาน/, '')
    : 'หัวหน้ากลุ่มงาน' + String(groupName || '').replace(/^กลุ่มงาน/, '')
  useEffect(() => {
    if (!printReport) return
    const afterPrint = () => { document.body.classList.remove('print-unit-report', 'unit-report-preview-open'); setPrintReport(false) }
    window.addEventListener('afterprint', afterPrint)
    return () => window.removeEventListener('afterprint', afterPrint)
  }, [printReport])
  const openPrintReport = () => {
    if (!sum.length) { appAlert('ไม่พบข้อมูลรายงานของกลุ่มงาน'); return }
    document.body.classList.remove('print-unit-report', 'print-individual-report', 'unit-report-preview-open')
    document.body.classList.add('unit-report-preview-open')
    setPrintReport(true)
  }
  const startPrintReport = () => {
    document.body.classList.remove('unit-report-preview-open', 'print-individual-report')
    document.body.classList.add('print-unit-report')
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => window.print()))
  }
  const closePrintReport = () => { document.body.classList.remove('print-unit-report', 'unit-report-preview-open'); setPrintReport(false) }
  return <div className="card space-y-3">
    <div><h2 className="text-lg font-bold">สรุปรายงานหน่วยงาน · {groupName}</h2><p className="text-sm text-stone-600">{isResearchDevelopmentGroup ? 'แสดงรายชื่อบุคลากรทั้งหมดในกลุ่มงานนี้ (ไม่มีหน่วยงานย่อย)' : 'แสดงเฉพาะรายชื่อหัวหน้ากลุ่มงาน โดยไม่รวมบุคลากรของหน่วยงานย่อย'} · ประจำเดือน {monthText}</p></div>
    <P4PSubmissionControl sb={sb} profile={profile} unitId={null} groupName={groupName} scopeLabel={groupName} month={month} scopeType="group" />
    <div className="flex flex-wrap gap-2">
      <button type="button" className="btn" onClick={openPrintReport} disabled={loading || logsState.loading || !!logsState.error || !sum.length}><Printer size={16} className="inline mr-1 -mt-0.5" />พิมพ์รายงานกลุ่มงาน</button>
      <button type="button" className={leaveReportOpen ? 'btn sec' : 'btn'} onClick={() => setLeaveReportOpen(v => !v)} disabled={loading || !sum.length}>{leaveReportOpen ? 'กลับสรุปรายงานกลุ่มงาน' : 'สรุปผลการปฏิบัติงาน (เอกสารส่งเบิก)'}</button>
      <PaymentMemo sb={sb} profile={profile} groupName={groupName} month={month} amount={sum.reduce((total: number, person: any) => total + Number(person.payout || 0), 0)} />
    </div>
    {leaveReportOpen && <div className="space-y-3">
      <div className="rounded-xl border border-stone-200 bg-white p-3"><h3 className="font-bold">สรุปผลการปฏิบัติงาน (เอกสารส่งเบิก)</h3><p className="text-sm text-stone-600">{groupName} · ประจำเดือน {monthText} · วันทำการพื้นฐานตามปฏิทิน {calendarWorkingDays ?? '…'} วัน · วันทำการ/เดือน = จำนวนเวรที่รับรองแล้ว − วันลาทั้งหมด และไม่เกินวันทำการพื้นฐานตามปฏิทิน · แสดงเฉพาะหัวหน้ากลุ่มงาน</p></div>
      <div className="overflow-x-auto rounded-xl border border-stone-200"><table className="w-full min-w-[1250px] text-sm"><thead><tr><th>ลำดับ</th><th>ชื่อ-สกุล</th><th>ตำแหน่งที่ปฏิบัติงาน</th><th>วันทำการ/เดือน</th><th>ลากิจ (วัน)</th><th>ลาป่วย (วัน)</th><th>ลาพักผ่อน (วัน)</th><th>หมายเหตุอื่นๆ</th><th>สิทธิ์รับเงิน</th><th>บันทึกข้อมูล</th><th>พิมพ์</th></tr></thead><tbody>
        {sum.map((x: any) => {
          const staffId = Number(x.p.staff_directory_id ?? x.p.directory_source_row)
          const key = String(staffId || '')
          const saved = groupLeaveData[key] || { personal_leave_days: 0, sick_leave_days: 0, annual_leave_days: 0, other_notes: '' }
          const draft = groupLeaveDrafts[key] || { personal_leave_days: String(saved.personal_leave_days), sick_leave_days: String(saved.sick_leave_days), annual_leave_days: String(saved.annual_leave_days), other_notes: String(saved.other_notes || '') }
          const leaveDays = Number(draft.personal_leave_days || 0) + Number(draft.sick_leave_days || 0) + Number(draft.annual_leave_days || 0)
          const netWorkDays = calculateNetWorkDays(x.rs || [], calendarWorkingDays, leaveDays)
          const workDays = netWorkDays
          const paymentEligible = netWorkDays > 0
          const setLeave = (field: string, value: string) => setGroupLeaveDrafts(v => ({ ...v, [key]: { ...(v[key] || draft), [field]: value } }))
          return <tr key={x.p.id || key}>
            <td className="p-2 text-center">{x.order}</td><td className="p-2 font-semibold">{x.p.displayName}</td><td className="p-2">{x.p.position || '—'}</td><td className="p-2 text-center font-semibold">{workDays}</td>
            <td className="p-2"><input disabled={!groupLeaveEditing[key]} aria-label={'ลากิจของ ' + x.p.displayName} type="number" min="0" step="0.5" className="inp !w-24" value={draft.personal_leave_days} onChange={e => setLeave('personal_leave_days', e.target.value)} /></td>
            <td className="p-2"><input disabled={!groupLeaveEditing[key]} aria-label={'ลาป่วยของ ' + x.p.displayName} type="number" min="0" step="0.5" className="inp !w-24" value={draft.sick_leave_days} onChange={e => setLeave('sick_leave_days', e.target.value)} /></td>
            <td className="p-2"><input disabled={!groupLeaveEditing[key]} aria-label={'ลาพักผ่อนของ ' + x.p.displayName} type="number" min="0" step="0.5" className="inp !w-24" value={draft.annual_leave_days} onChange={e => setLeave('annual_leave_days', e.target.value)} /></td>
            <td className="p-2"><textarea disabled={!groupLeaveEditing[key]} aria-label={'หมายเหตุอื่นๆ ของ ' + x.p.displayName} className="inp min-w-48 min-h-16" value={draft.other_notes || ''} onChange={e => setGroupLeaveDrafts(v => ({ ...v, [key]: { ...(v[key] || draft), other_notes: e.target.value } }))} placeholder="ระบุหมายเหตุรายบุคคล" /></td>
             <td className="p-2 text-center"><span className={paymentEligible ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>{paymentEligible ? 'มีสิทธิ์' : 'ไม่มีสิทธิ์'}</span></td>
            <td className="p-2"><button type="button" className="btn !py-1" disabled={!staffId || !!groupLeaveSaving[key]} onClick={() => groupLeaveEditing[key] ? saveGroupLeave(x.p) : setGroupLeaveEditing(v => ({ ...v, [key]: true }))}>{groupLeaveSaving[key] ? 'กำลังบันทึก…' : groupLeaveEditing[key] ? 'บันทึกข้อมูล' : 'แก้ไข'}</button>{groupLeaveMessages[key] && <div className={'mt-1 text-xs ' + (groupLeaveMessages[key].startsWith('บันทึกแล้ว') ? 'text-emerald-700' : 'text-red-700')}>{groupLeaveMessages[key]}</div>}</td>
            <td className="p-2"><button type="button" className="btn sec !py-1" disabled={!x.p.id} onClick={() => setPrintingPerson({ ...x.p, name: x.p.displayName, group_name: groupName, staff_directory_id: staffId || x.p.staff_directory_id })}>พิมพ์</button></td>
          </tr>
        })}
        {!sum.length && <tr><td colSpan={9} className="py-6 text-center text-stone-500">{isResearchDevelopmentGroup ? 'ไม่พบรายชื่อบุคลากรในกลุ่มงานนี้' : 'ไม่พบรายชื่อหัวหน้ากลุ่มงาน'}</td></tr>}
      </tbody></table></div>
    </div>}
    {logsState.loading && <p className="text-sm text-teal-700">กำลังโหลดคะแนนกิจกรรมของหัวหน้ากลุ่มงาน…</p>}
    {!!logsState.error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">โหลดคะแนนกิจกรรมไม่สำเร็จ จึงยังไม่แสดง/พิมพ์รายงานเพื่อป้องกันยอดคะแนนคลาดเคลื่อน: {logsState.error}</p>}
    {loading ? <p className="text-sm text-stone-500">กำลังโหลดรายชื่อ…</p> : sum.length ? <div className="card overflow-x-auto p-0"><table className="unit-report-table unit-report-screen-table w-full text-sm"><thead>
<tr><th rowSpan={2}>ลำดับ</th><th rowSpan={2}>ชื่อ-สกุล</th><th rowSpan={2}>ตำแหน่งที่ปฏิบัติงาน</th><th rowSpan={2}>แต้มประกัน/เดือน</th><th rowSpan={2}>จำนวนเงินประกันต่อเดือน</th><th colSpan={2}>ผลการปฏิบัติงาน/เดือน</th><th rowSpan={2}>รวมผลการปฏิบัติงาน</th><th rowSpan={2}>แต้มที่ได้มากกว่า<br/>แต้มประกัน</th><th rowSpan={2}>จำนวนเงินที่ได้มากกว่าแต้มประกัน</th><th rowSpan={2}>จำนวนเงิน<br/>ตามผลงาน</th><th rowSpan={2}>จำนวนเงิน<br/>ที่ได้รับ</th><th rowSpan={2}>ลายมือชื่อผู้รับเงิน</th><th rowSpan={2}>วัน/เดือน/ปี<br/>ที่ได้รับเงิน</th></tr>
<tr><th>แต้มการันตี</th><th>แต้มการปฏิบัติงาน</th></tr></thead><tbody>
{sum.filter((x: any) => Number(x.g || 0) > 0 && Number(x.days || 0) > 0).map((x: any, index: number) => { const insurancePay = Number(x.basePay || 0); const extraPay = Number(x.extraPay || 0); const pending = monthClosed !== true; return <tr key={x.p.id || x.p.displayName} onClick={() => x.p.id && setDetailFor(x.p)} className={"cursor-pointer hover:bg-teal-50 " + (x.performancePoints <= 0 ? "text-red-700" : x.performancePoints < x.g ? "text-amber-700" : "")}><td>{index + 1}</td><td><b>{x.p.displayName || x.p.name}</b></td><td>{x.p.position || '—'}</td><td>{nf(x.g, 0)}</td><td>{nf(insurancePay)}</td><td>{nf(x.roleGuarantee)}</td><td>{nf(x.workPoints)}</td><td className="font-semibold">{nf(x.performancePoints)}</td><td>{nf(x.excess)}</td><td>{pending ? 'รอผล' : nf(truncateMoney2(Number(x.excess || 0) * Number(x.rate || 0)))}</td><td>{pending ? 'รอผล' : nf(insurancePay + extraPay)}</td><td className="font-semibold">{pending ? 'รอผล' : nf(x.payout)}</td><td></td><td></td></tr>})}
<tr className="unit-report-total"><td colSpan={3}>รวม</td><td>{nf(sum.filter((x: any) => Number(x.g || 0) > 0 && Number(x.days || 0) > 0).reduce((v: number, x: any) => v + x.g, 0))}</td><td>{nf(sum.filter((x: any) => Number(x.g || 0) > 0 && Number(x.days || 0) > 0).reduce((v: number, x: any) => v + Number(x.basePay || 0), 0))}</td><td>{nf(sum.filter((x: any) => Number(x.g || 0) > 0 && Number(x.days || 0) > 0).reduce((v: number, x: any) => v + x.roleGuarantee, 0))}</td><td>{nf(sum.filter((x: any) => Number(x.g || 0) > 0 && Number(x.days || 0) > 0).reduce((v: number, x: any) => v + x.workPoints, 0))}</td><td>{nf(sum.filter((x: any) => Number(x.g || 0) > 0 && Number(x.days || 0) > 0).reduce((v: number, x: any) => v + x.performancePoints, 0))}</td><td>{nf(sum.filter((x: any) => Number(x.g || 0) > 0 && Number(x.days || 0) > 0).reduce((v: number, x: any) => v + x.excess, 0))}</td><td>{monthClosed === true ? nf(sum.filter((x: any) => Number(x.g || 0) > 0 && Number(x.days || 0) > 0).reduce((v: number, x: any) => v + truncateMoney2(Number(x.excess || 0) * Number(x.rate || 0)), 0)) : 'รอผล'}</td><td>{monthClosed === true ? nf(sum.filter((x: any) => Number(x.g || 0) > 0 && Number(x.days || 0) > 0).reduce((v: number, x: any) => v + Number(x.payout || 0), 0)) : 'รอผล'}</td><td>{monthClosed === true ? nf(sum.filter((x: any) => Number(x.g || 0) > 0 && Number(x.days || 0) > 0).reduce((v: number, x: any) => v + Number(x.payout || 0), 0)) : 'รอผล'}</td><td></td><td></td></tr></tbody></table></div> : <p className="text-sm text-stone-600">ไม่พบรายชื่อหัวหน้ากลุ่มงานในกลุ่มงานนี้</p>}
    {printReport && createPortal(<div className="unit-report-print">
      <div className="unit-report-toolbar no-print"><span>ตัวอย่างก่อนพิมพ์</span><button type="button" className="btn" onClick={startPrintReport}><Printer size={16} className="inline mr-1 -mt-0.5" />พิมพ์</button><button type="button" className="btn sec" onClick={closePrintReport}>ปิด</button></div>
      <div className="unit-report-page">
        {monthClosed !== true && <div className="unit-report-watermark" aria-hidden="true"><div className="unit-report-watermark-text"><span>คณะกรรมการ P4P กลุ่มการพยาบาล</span><span>ยังไม่ตรวจสอบปิดงวดประจำเดือน</span></div></div>}
        <table className="unit-report-table">
          <colgroup><col className="unit-col-order" /><col className="unit-col-name" /><col className="unit-col-position" /><col className="unit-col-guarantee" /><col className="unit-col-base-pay" /><col className="unit-col-role-guarantee" /><col className="unit-col-work" /><col className="unit-col-performance-total" /><col className="unit-col-excess" /><col className="unit-col-rate" /><col className="unit-col-base-pay" /><col className="unit-col-payout" /><col className="unit-col-signature" /><col className="unit-col-date" /></colgroup>
          <thead>
            <tr className="unit-report-heading-row"><th colSpan={14}><h1>หลักฐานการจ่ายค่าตอบแทนตามผลการปฏิบัติงานของเจ้าหน้าที่ที่ปฏิบัติงานให้กับหน่วยบริการในสังกัดกระทรวงสาธารณสุข/แบบสรุปผลการปฏิบัติงาน</h1><div className="unit-report-subtitle"><span>{(String(groupName || '').normalize('NFC').replace(/[\s　]+/g, '').trim() === 'กลุ่มการพยาบาล' || String(groupName || '').normalize('NFC').replace(/[\s　]+/g, '').trim() === 'กลุ่มงานการพยาบาล' || String(groupName || '').normalize('NFC').replace(/[\s　]+/g, '').trim().includes('ภารกิจด้านการพยาบาล')) ? 'กลุ่มการพยาบาล ภารกิจด้านการพยาบาล' : `กลุ่มงาน${String(groupName || '').replace(/^กลุ่มงาน/, '')} กลุ่มการพยาบาล`} ประจำเดือน {month ? new Date(month + '-01T00:00:00').toLocaleDateString('th-TH', { month: 'long' }) : '........................'} พ.ศ. {month ? Number(month.slice(0,4)) + 543 : '........'}</span></div></th></tr>
            <tr><th rowSpan={2}>ลำดับ</th><th rowSpan={2}>ชื่อ-สกุล</th><th rowSpan={2}>ตำแหน่งที่ปฏิบัติงาน</th><th rowSpan={2}>แต้มประกัน/เดือน</th><th rowSpan={2}>จำนวนเงินประกันต่อเดือน</th><th colSpan={2}>ผลการปฏิบัติงาน/เดือน</th><th rowSpan={2}>รวมผลการปฏิบัติงาน</th><th rowSpan={2}>แต้มที่ได้มากกว่า<br/>แต้มประกัน</th><th rowSpan={2}>จำนวนเงินที่ได้มากกว่าแต้มประกัน</th><th rowSpan={2}>จำนวนเงิน<br/>ตามผลงาน</th><th rowSpan={2} className="unit-col-payout-received">จำนวนเงิน<br/>ที่ได้รับ</th><th rowSpan={2}>ลายมือชื่อผู้รับเงิน</th><th rowSpan={2} className="unit-col-date">วัน/เดือน/ปี<br/>ที่ได้รับเงิน</th></tr>
            <tr><th>แต้มการันตี</th><th>แต้มการปฏิบัติงาน</th></tr>
          </thead>
          <tbody>
            {sum.filter((x: any) => Number(x.g || 0) > 0 && Number(x.days || 0) > 0).map((x: any, index: number) => { const insurancePay = Number(x.basePay || 0); const extraPay = Number(x.extraPay || 0); const pending = monthClosed !== true; return <tr key={x.p.id || x.p.displayName} className={x.performancePoints <= 0 ? 'text-red-700' : x.performancePoints < x.g ? 'text-amber-700' : ''}><td>{index + 1}</td><td className="unit-report-name">{x.p.displayName || x.p.name}</td><td className="unit-report-position">{String(x.p.position || '—').replace(/[\s　]+/g, ' ').trim()}</td><td>{nf(x.g, 0)}</td><td>{nf(insurancePay)}</td><td>{nf(x.roleGuarantee)}</td><td>{nf(x.workPoints)}</td><td>{nf(x.performancePoints)}</td><td>{nf(x.excess)}</td><td>{pending ? 'รอผล' : nf(truncateMoney2(Number(x.excess || 0) * Number(x.rate || 0)))}</td><td>{pending ? 'รอผล' : nf(insurancePay + extraPay)}</td><td>{pending ? 'รอผล' : nf(insurancePay + extraPay)}</td><td className="unit-report-sign-cell"></td><td className="unit-report-date-cell"></td></tr>})}
            <tr className="unit-report-total"><td colSpan={3}>รวม</td><td>{nf(sum.filter((x: any) => Number(x.g || 0) > 0 && Number(x.days || 0) > 0).reduce((v: number, x: any) => v + x.g, 0))}</td><td>{nf(sum.filter((x: any) => Number(x.g || 0) > 0 && Number(x.days || 0) > 0).reduce((v: number, x: any) => v + Number(x.basePay || 0), 0))}</td><td>{nf(sum.filter((x: any) => Number(x.g || 0) > 0 && Number(x.days || 0) > 0).reduce((v: number, x: any) => v + x.roleGuarantee, 0))}</td><td>{nf(sum.filter((x: any) => Number(x.g || 0) > 0 && Number(x.days || 0) > 0).reduce((v: number, x: any) => v + x.workPoints, 0))}</td><td>{nf(sum.filter((x: any) => Number(x.g || 0) > 0 && Number(x.days || 0) > 0).reduce((v: number, x: any) => v + x.performancePoints, 0))}</td><td>{nf(sum.filter((x: any) => Number(x.g || 0) > 0 && Number(x.days || 0) > 0).reduce((v: number, x: any) => v + x.excess, 0))}</td><td>{monthClosed === true ? nf(sum.filter((x: any) => Number(x.g || 0) > 0 && Number(x.days || 0) > 0).reduce((v: number, x: any) => v + truncateMoney2(Number(x.excess || 0) * Number(x.rate || 0)), 0)) : 'รอผล'}</td><td>{monthClosed === true ? nf(sum.filter((x: any) => Number(x.g || 0) > 0 && Number(x.days || 0) > 0).reduce((v: number, x: any) => v + Number(x.payout || 0), 0)) : 'รอผล'}</td><td>{monthClosed === true ? nf(sum.filter((x: any) => Number(x.g || 0) > 0 && Number(x.days || 0) > 0).reduce((v: number, x: any) => v + Number(x.payout || 0), 0)) : 'รอผล'}</td><td></td><td></td></tr>
          </tbody>
        </table>
        <div className="unit-report-grand-total">รวม {monthClosed === true ? nf(sum.filter((x: any) => Number(x.g || 0) > 0 && Number(x.days || 0) > 0).reduce((v: number, x: any) => v + Number(x.payout || 0), 0)) : 'รอผล'}{monthClosed === true ? ' บาท (' + thaiBahtText(sum.filter((x: any) => Number(x.g || 0) > 0 && Number(x.days || 0) > 0).reduce((v: number, x: any) => v + Number(x.payout || 0), 0)) + ')' : ''}</div>
        <div className="unit-report-certification">ขอรับรองว่าผู้มีรายนามข้างต้น ได้ปฏิบัติงานจริง</div>
        <div className="unit-report-signatures">{String(groupName || '').normalize('NFC').replace(/[\s　]+/g, '').includes('วิจัยและพัฒนาการพยาบาล') ? <><div>ลงชื่อ ................................................<br/>(นางสาวมัณฑนา เพชรคำ)<div>พยาบาลวิชาชีพชำนาญการพิเศษ</div><span>หัวหน้ากลุ่มงานวิจัยและพัฒนาการพยาบาล</span></div><div>ลงชื่อ ................................................<br/>(นางสาวมัณฑนา เพชรคำ)<div>พยาบาลวิชาชีพชำนาญการพิเศษ</div><span>รักษาการหัวหน้าภารกิจด้านการพยาบาล</span></div><div>ลงชื่อ ................................................<br/>(................................................)<div>ผู้จ่ายเงิน</div></div></> : <div>ลงชื่อ ................................................<br/> (นางสาวมัณฑนา เพชรคำ)<div>พยาบาลวิชาชีพชำนาญการพิเศษ</div><div>รักษาการหัวหน้าภารกิจด้านการพยาบาล</div></div>}</div>
        <div className="unit-report-approval-row"><div className="unit-report-committee-sign">ลงชื่อ ........................................................<br/>(........................................................)<br/>กรรมการตรวจสอบค่าคะแนนผลการปฏิบัติงาน</div><div className="unit-report-approver">ลงชื่อ ........................................................ ผู้อนุมัติ<br/>(นายพันธ์นพ ควรดำรงธรรม)<br/>ผู้อำนวยการโรงพยาบาลสมเด็จพระยุพราชสว่างแดนดิน</div></div>
      </div>
    </div>, document.body)}
    {detailFor && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 p-2 sm:p-5" role="dialog" aria-modal="true" aria-label={`รายการกิจกรรมของ ${detailFor.displayName || detailFor.name}`}><div className="w-full max-w-[96rem] max-h-[94vh] overflow-y-auto rounded-2xl bg-white p-3 shadow-2xl sm:p-5 space-y-3"><div className="flex items-start justify-between gap-3"><div><h2 className="text-lg font-bold">สรุปผลรายบุคคลและรายการกิจกรรม</h2><p className="text-sm text-stone-600">{detailFor.displayName || detailFor.name} · ประจำเดือน {monthText} · แสดงเฉพาะกิจกรรมที่รับรองแล้ว</p></div><div className="flex gap-2"><button type="button" className="btn" onClick={() => setPrintingPerson({ ...detailFor, name: detailFor.displayName || detailFor.name, group_name: groupName, staff_directory_id: detailFor.staff_directory_id ?? detailFor.directory_source_row })}><Printer size={16} className="inline mr-1 -mt-0.5" />พิมพ์รายบุคคล</button><button type="button" className="btn sec" onClick={() => setDetailFor(null)}>ปิด</button></div></div>{(() => { const x = sum.find((item: any) => String(item.p.id) === String(detailFor.id) || (item.p.staff_directory_id != null && String(item.p.staff_directory_id) === String(detailFor.staff_directory_id ?? detailFor.directory_source_row))); return x ? <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">{[['แต้มประกัน', nf(x.g)], ['แต้มการันตี', nf(x.roleGuarantee)], ['แต้มกิจกรรมที่ส่งแล้ว', nf(x.submittedPoints)], ['รวมผลการปฏิบัติงาน', nf(x.performancePoints)], ['แต้มส่วนเกิน', nf(x.excess)], ['จำนวนเงินที่ได้รับ', nf(x.payout) + ' บาท']].map(([label, value]) => <div key={label} className="rounded-lg border border-slate-200 bg-slate-50 p-3"><div className="text-xs text-slate-600">{label}</div><div className="font-bold">{value}</div></div>)}</div> : null })()}<LogTable sb={sb} rows={rowsAll.filter((r: any) => r.status === 'approved' && detailFor.id != null && String(r.person_id) === String(detailFor.id))} reload={reload} canApprove={true} acts={acts} month={month} showName={false} /></div></div>}
    {printingPerson && <PrintSheet sb={sb} person={printingPerson} rows={rowsAll.filter((r: any) => String(r.person_id) === String(printingPerson.id))} month={month} units={units} positions={positions} leaveDataOverride={groupLeaveData[String(printingPerson.staff_directory_id ?? printingPerson.directory_source_row)] || { personal_leave_days: 0, sick_leave_days: 0, annual_leave_days: 0 }} onClose={() => setPrintingPerson(null)} />}
  </div>
}

function ReviewPage({ sb, profile, people, allPeople = [], unit, month, acts, positions, audit, units, canPrint, reportOnly = false, certificationOnly = false }: any) {
  const [detailFor, setDetailFor] = useState<any>(null)
  const [printingPerson, setPrintingPerson] = useState<any>(null)
  const [directoryPeople, setDirectoryPeople] = useState<any[]>([])
  const [signaturePeople, setSignaturePeople] = useState<any[]>([])
  const [unitRate, setUnitRate] = useState(0)
  const [payGroups, setPayGroups] = useState<any[]>([])
  const [octoberPayoutLines, setOctoberPayoutLines] = useState<any[] | null>(null)
  const [octoberPayoutError, setOctoberPayoutError] = useState('')
  const [dialysisFundApproved, setDialysisFundApproved] = useState(false)
  useEffect(() => {
    let alive = true
    if (month !== '2026-10') { setOctoberPayoutLines(null); setOctoberPayoutError(''); setDialysisFundApproved(false); return () => { alive = false } }
    setOctoberPayoutLines(null); setOctoberPayoutError('')
    sb.rpc('p4p_report_lines', { p_month: month + '-01' }).then(({ data, error }: any) => {
      if (!alive) return
      if (error || !Array.isArray(data?.lines)) {
        setOctoberPayoutLines([])
        setDialysisFundApproved(false)
        setOctoberPayoutError(error?.message || 'ไม่พบผลจัดสรรเงินของเดือนตุลาคม')
      } else { setOctoberPayoutLines(data.lines); setDialysisFundApproved(Number(data.dialysis_tier2_pool || 0) > 0) }
    }).catch((error: any) => {
      if (alive) { setOctoberPayoutLines([]); setDialysisFundApproved(false); setOctoberPayoutError(error?.message || 'โหลดผลจัดสรรเงินไม่สำเร็จ') }
    })
    return () => { alive = false }
  }, [sb, month])
  const [actingChief, setActingChief] = useState<any>({ name: 'นางสาวมัณฑนา เพชรคำ', position: 'พยาบาลวิชาชีพชำนาญการพิเศษ' })
  const [printReport, setPrintReport] = useState(false)
  const [monthClosed, setMonthClosed] = useState<boolean | null>(null)
  useEffect(() => {
    if (!month) { setMonthClosed(false); return }
    let alive = true
    setMonthClosed(null)
    sb.rpc('p4p_month_is_closed', { p_month: month + '-01' }).then(({ data, error }: any) => {
      if (alive) setMonthClosed(!error && data === true)
    }).catch(() => { if (alive) setMonthClosed(false) })
    return () => { alive = false }
  }, [sb, month])
  const [leaveReportOpen, setLeaveReportOpen] = useState(false)
  const [leaveDrafts, setLeaveDrafts] = useState<Record<string, any>>({})
  const [eligibilityNotes, setEligibilityNotes] = useState<Record<string, string>>({})
  const [leaveSaving, setLeaveSaving] = useState<Record<string, boolean>>({})
  const [leaveMessages, setLeaveMessages] = useState<Record<string, string>>({})
  const [leaveEditing, setLeaveEditing] = useState<Record<string, boolean>>({})
  const [certificationSearch, setCertificationSearch] = useState('')
  const [certificationSearchOpen, setCertificationSearchOpen] = useState(false)
  const ap = useContext(ApproverCtx); const me = useContext(MeCtx)
  // รวม person_id ของบุคลากรในหน่วยงานจาก people และเชื่อมบัญชีหัวหน้ากลุ่มงานที่ unit_id ว่างผ่าน staff_directory_id
  // เรียก useLogs ด้วย person IDs โดยไม่ส่ง p_unit_id เพื่อไม่ให้ RPC ตัดกิจกรรมของหัวหน้ากลุ่มงานออก
  const unitLogPersonIds = useMemo(() => {
    const ids = new Set<string>()
    const records = [...(allPeople || []), ...(people || [])]
    for (const p of records) {
      if (p?.id && Number(p.unit_id) === Number(unit)) ids.add(String(p.id))
    }
    const selectedName = (units || []).find((u: any) => Number(u.id) === Number(unit))?.name || ''
    const norm = (v: any) => String(v || '').normalize('NFC').replace(/\\s+/g, '').trim()
    for (const d of directoryPeople || []) {
      if (norm(d.unit_name) !== norm(selectedName)) continue
      const linked = records.find((p: any) => Number(p.staff_directory_id ?? p.directory_source_row) === Number(d.source_row))
      if (linked?.id) ids.add(String(linked.id))
    }
    return Array.from(ids)
  }, [allPeople, people, directoryPeople, unit, units])
  const [rowsAll, reload, logsState] = useLogs(sb, month, unitLogPersonIds, null)
  const calendarWorkingDays = useCalendarWorkingDays(sb, month)
  useEffect(() => {
    let alive = true
    if (!unit || !month) { setLeaveDrafts({}); return () => { alive = false } }
    const selectedGroupName = String((units || []).find((u: any) => Number(u.id) === Number(unit))?.parent_group || '').trim()
    Promise.all([
      sb.from('p4p_monthly_leave').select('staff_directory_id,personal_leave_days,sick_leave_days,annual_leave_days,other_notes')
        .eq('unit_id', unit).eq('month', month + '-01'),
      selectedGroupName
        ? sb.from('p4p_group_monthly_leave').select('staff_directory_id,personal_leave_days,sick_leave_days,annual_leave_days,other_notes').eq('group_name', selectedGroupName).eq('month', month + '-01')
        : Promise.resolve({ data: [], error: null })
    ]).then(([unitResult, groupResult]: any[]) => {
      if (!alive) return
      if (unitResult.error) console.error('โหลดข้อมูลวันลารายหน่วยงานไม่สำเร็จ:', unitResult.error)
      if (groupResult.error) console.error('โหลดข้อมูลวันลากลุ่มงานสำรองไม่สำเร็จ:', groupResult.error)
      const toLeaveMap = (data: any[]) => Object.fromEntries((data || []).map((x: any) => [String(x.staff_directory_id), {
        personal_leave_days: String(x.personal_leave_days ?? 0), sick_leave_days: String(x.sick_leave_days ?? 0), annual_leave_days: String(x.annual_leave_days ?? 0), other_notes: String(x.other_notes || '')
      }]))
      // ข้อมูลรายหน่วยงานมีลำดับความสำคัญสูงกว่า ส่วนวันลาที่บันทึกไว้ระดับกลุ่มงานใช้เป็นข้อมูลสำรอง
      setLeaveDrafts({ ...toLeaveMap(groupResult.data || []), ...toLeaveMap(unitResult.data || []) })
      setLeaveEditing({})
    })
    return () => { alive = false }
  }, [sb, unit, month, units])
  useEffect(() => { let alive = true; sb.from('pay_groups').select('id,full_amount').order('id').then(({ data, error }: any) => { if (alive) setPayGroups(!error && Array.isArray(data) ? data : []) }); return () => { alive = false } }, [sb])
  useEffect(() => {
    let alive = true
    const unitName = (units || []).find((u: any) => Number(u.id) === Number(unit))?.name
    const parentGroup = (units || []).find((u: any) => Number(u.id) === Number(unit))?.parent_group || ''
    if (!unit || !unitName) { setDirectoryPeople([]); setSignaturePeople([]); setUnitRate(0); return }
    const normalizeUnit = (v: any) => String(v || '').normalize('NFC').replace(/\s+/g, '').trim().toLocaleLowerCase('th')
    const unitKey = normalizeUnit(unitName)
    const splitNames = (v: any) => String(v || '').split(/[,;|]/).map(normalizeUnit).filter(Boolean)
    const loadDirectoryRoster = async () => {
      // ดึงทั้ง RPC และทะเบียนกลางโดยตรง เพื่อไม่ให้รายชื่อที่ไม่มีบัญชีใช้งานหายไปเมื่อ RPC ล้มเหลว
      const rpcPromise = sb.rpc('directory_staff', { p_unit_name: unitName })
        .then(({ data, error }: any) => {
          if (error) { console.error('โหลด directory_staff ไม่สำเร็จ', error); return [] }
          return Array.isArray(data) ? data.filter((d: any) => d.active !== false) : []
        }).catch((error: any) => { console.error('โหลด directory_staff ไม่สำเร็จ', error); return [] })
      const fetchAllActive = async () => {
        const all: any[] = []
        const pageSize = 1000
        for (let offset = 0; ; offset += pageSize) {
          const { data, error } = await sb.from('staff_directory')
            .select('source_row,prefix,first_name,last_name,position,org_role,unit_name,extra_unit_names,nursing_group,extra_nursing_group_names,active')
            .eq('active', true).range(offset, offset + pageSize - 1)
          if (error) { console.error('โหลดทะเบียน staff_directory ไม่สำเร็จ', error); break }
          const page = Array.isArray(data) ? data : []
          all.push(...page)
          if (page.length < pageSize) break
        }
        // การจัดสังกัดยึดหน่วยงานหลักเท่านั้น ไม่ใช้หน่วยงาน/กลุ่มงานเพิ่มเติมในการจัดรายชื่อซ้ำ
        return all.filter((d: any) => normalizeUnit(d.unit_name) === unitKey)
      }
      const [rpcRows, directRows] = await Promise.all([rpcPromise, fetchAllActive()])
      if (!alive) return
      const personKey = (d: any) => normalizeUnit(d.full_name || `${d.prefix || ''}${d.first_name || ''} ${d.last_name || ''}`)
      const samePerson = (a: any, b: any) =>
        (a.source_row != null && b.source_row != null && Number(a.source_row) === Number(b.source_row)) ||
        (a.person_id != null && b.person_id != null && String(a.person_id) === String(b.person_id)) ||
        (!!personKey(a) && personKey(a) === personKey(b))
      // ใช้ทะเบียนหลักเป็นตัวกำหนดสมาชิกของหน่วยงาน แล้วรับข้อมูลจาก RPC เฉพาะคนที่อยู่ในทะเบียนหลักชุดเดียวกัน
      // เพื่อไม่ให้ RPC เพิ่มคนจาก extra_unit_names เข้ามาเป็นสมาชิกหน่วยงานอื่น
      // รวมสมาชิกจากทั้งทะเบียนหลักและ RPC: บางแถวอาจถูก RPC ส่งกลับมา
      // แต่ไม่ปรากฏในผล query ตรง (เช่นข้อมูลสังกัด/สถานะที่ RPC จัดการไว้ต่างกัน)
      // รับ RPC เฉพาะหน่วยงานหลักที่ตรงกับหน่วยงานที่เลือก เพื่อไม่ดึง extra_unit_names
      // มาทำให้บุคลากรไปซ้ำอยู่ในหลายหน่วยงาน
      const primaryRows = directRows.map((d: any) => {
        const extra = rpcRows.find((r: any) => samePerson(r, d))
        return extra ? { ...extra, ...d } : d
      })
      for (const rpcRow of rpcRows) {
        if (normalizeUnit(rpcRow.unit_name) !== unitKey) continue
        const existingIndex = primaryRows.findIndex((d: any) => samePerson(d, rpcRow))
        if (existingIndex >= 0) primaryRows[existingIndex] = { ...rpcRow, ...primaryRows[existingIndex] }
        else primaryRows.push(rpcRow)
      }
      const unique = primaryRows.filter((d: any, i: number, arr: any[]) =>
        arr.findIndex((x: any) => samePerson(x, d)) === i
      )
      setDirectoryPeople(unique)
    }
    loadDirectoryRoster()
    // ใช้ทะเบียนบุคลากรเป็นแหล่งข้อมูลผู้ลงนาม ไม่ต้องมีบัญชีผู้ใช้ และใช้ RPC กลุ่มงานเพื่อรวมหัวหน้ากลุ่มงานที่ unit_name เป็น NULL
    const signerLookup = parentGroup
      ? sb.rpc('directory_group_staff', { p_group_name: parentGroup })
      : sb.rpc('directory_staff', { p_unit_name: unitName })
    // โหลดหัวหน้าทุกหน่วย/กลุ่มจากทะเบียนกลางด้วย เพื่อให้ลงนามได้แม้ผู้รับผิดชอบหลักอยู่อีกหน่วยหรืออีกกลุ่ม
    const allLeadersLookup = sb.from('staff_directory')
      .select('source_row,prefix,first_name,last_name,position,org_role,unit_name,extra_unit_names,nursing_group,extra_nursing_group_names,active')
      .eq('active', true)
      .or('org_role.ilike.%หัวหน้างาน%,org_role.ilike.%หัวหน้ากลุ่มงาน%')
    Promise.all([signerLookup, allLeadersLookup]).then(([groupResult, leadersResult]: any[]) => {
      if (!alive) return
      const local = !groupResult.error && Array.isArray(groupResult.data) ? groupResult.data : []
      const leaders = !leadersResult.error && Array.isArray(leadersResult.data) ? leadersResult.data : []
      // รวมข้อมูลจาก RPC กับทะเบียนกลางเป็นแถวเดียวต่อคน: RPC กลุ่มงานไม่ส่ง extra_unit_names/extra_nursing_group_names
      // ถ้าเก็บเฉพาะแถวแรกจะทำให้หัวหน้างานของหน่วยงานเพิ่มเติม (เช่น งานการพยาบาลผู้ป่วยในพิเศษปาริฉัตร) หาไม่เจอ
      const bySourceRow = new Map<number, any>()
      for (const d of [...local, ...leaders]) {
        const key = Number(d.source_row)
        const prev = bySourceRow.get(key)
        if (!prev) { bySourceRow.set(key, { ...d }); continue }
        const next: any = { ...prev }
        for (const [field, value] of Object.entries(d)) {
          if (value !== null && value !== undefined && value !== '') next[field] = value
        }
        bySourceRow.set(key, next)
      }
      setSignaturePeople(Array.from(bySourceRow.values()))
    })
    sb.from('staff_directory').select('prefix,first_name,last_name,position,org_role,unit_name').eq('active', true).or('org_role.ilike.%รักษาการหัวหน้าภารกิจด้านการพยาบาล%,org_role.ilike.%รักษาการหัวหน้าพยาบาล%').limit(20).then(({ data, error }: any) => {
      if (!alive || error || !Array.isArray(data)) return
      const chief = data.find((d: any) => String(d.org_role || '').includes('รักษาการหัวหน้าภารกิจด้านการพยาบาล')) || data.find((d: any) => String(d.org_role || '').includes('รักษาการหัวหน้าพยาบาล'))
      if (chief) setActingChief({ name: `${chief.prefix || ''}${chief.first_name || ''} ${chief.last_name || ''}`.trim(), position: chief.position || '' })
    })
    const monthDate = month + '-01'
    sb.from('unit_settings').select('baht_per_point').eq('unit_id', unit).eq('month', monthDate).maybeSingle().then(({ data, error }: any) => {
      if (!alive) return
      setUnitRate(!error && data ? Number(data.baht_per_point || 0) : 0)
    })
    return () => { alive = false }
  }, [sb, unit, month, units])
  const roster = useMemo(() => {
    const result = (people || []).filter((p: any) => Number(p.unit_id) === Number(unit) && Number(p.staff_directory_id ?? p.directory_source_row) !== 2).map((p: any) => ({ ...p }))
    for (const d of directoryPeople) {
      if (Number(d.source_row) === 2) continue
      const fullName = String(d.full_name || `${d.prefix || ''}${d.first_name || ''} ${d.last_name || ''}`).trim()
      // หากบุคลากรมีบัญชีใน people แต่ unit_id ว่าง (เช่น หัวหน้ากลุ่มงาน)
      // ต้องเชื่อมด้วย staff_directory_id เพื่อใช้ person_id เดิมและดึงกิจกรรมที่รับรองแล้ว
      // people คือรายชื่อที่ถูกกรองตาม unit_id สำหรับสิทธิ์/หน้าจอ แต่หัวหน้ากลุ่มงานบางรายไม่มี unit_id
      // จึงต้องค้นหาบัญชีเดิมจาก allPeople ด้วย staff_directory_id เพื่อผูก person_id และดึงกิจกรรม/ยอดจ่ายเดิม
      const registered = [...(allPeople || []), ...(people || [])].find((p: any) => Number(p.staff_directory_id ?? p.directory_source_row) === Number(d.source_row))
      const found = result.find((p: any) => (d.person_id && p.id === d.person_id) || (p.staff_directory_id && Number(p.staff_directory_id) === Number(d.source_row)) || String(p.name || '').trim() === fullName)
        || registered
      if (found) {
        const merged = { ...found, unit_id: found.unit_id ?? unit, unit_name: found.unit_name || d.unit_name || '' }
        merged.org_role = merged.org_role || d.org_role
        merged.staff_directory_id = merged.staff_directory_id || d.source_row
        merged.fromDirectory = d.registered !== true
        if (!merged.position) merged.position = d.position
        const existingIndex = result.findIndex((p: any) => Number(p.staff_directory_id ?? p.directory_source_row) === Number(d.source_row))
        if (existingIndex >= 0) result[existingIndex] = { ...result[existingIndex], ...merged }
        else result.push(merged)
      } else result.push({ id: d.person_id || `dir:${d.source_row}`, directory_source_row: d.source_row, staff_directory_id: d.source_row, name: fullName, prefix: d.prefix, first_name: d.first_name, last_name: d.last_name, position: d.position, org_role: d.org_role, unit_id: unit, active: true, fromDirectory: d.registered !== true })
    }
    // เพิ่มหัวหน้ากลุ่มงานการพยาบาลผู้ป่วยอายุรกรรมในรายงานของหน่วยผู้ป่วยในอายุรกรรมชาย
    // ใช้ตัวตน/รหัสบุคลากรจากทะเบียนเดิมเพื่อดึงคะแนนและยอดจ่ายของบุคคลเดิม ไม่สร้างข้อมูลการเงินซ้ำ
    const selectedUnitName = (units || []).find((u: any) => Number(u.id) === Number(unit))?.name || ''
    const isTargetUnit = String(selectedUnitName).normalize('NFC').replace(/\\s+/g, '').includes('งานการพยาบาลผู้ป่วยในอายุรกรรมชาย')
    const groupLeader = (signaturePeople || []).find((d: any) => {
      const fullName = String(d.full_name || `${d.prefix || ''}${d.first_name || ''} ${d.last_name || ''}`).normalize('NFC').replace(/\\s+/g, '').trim()
      return fullName === 'นางจรัญญานาคบุตรศรี' &&
        String(d.org_role || '').replace(/\\s+/g, '').includes('หัวหน้ากลุ่มงาน') &&
        Number(d.source_row) !== 2
    })
    if (isTargetUnit && groupLeader) {
      const fullName = String(groupLeader.full_name || `${groupLeader.prefix || ''}${groupLeader.first_name || ''} ${groupLeader.last_name || ''}`).trim()
      const exists = result.some((p: any) =>
        (groupLeader.person_id && String(p.id) === String(groupLeader.person_id)) ||
        (groupLeader.source_row != null && Number(p.staff_directory_id ?? p.directory_source_row) === Number(groupLeader.source_row))
      )
      if (!exists) result.push({
        id: groupLeader.person_id || `dir:${groupLeader.source_row}`,
        directory_source_row: groupLeader.source_row,
        staff_directory_id: groupLeader.source_row,
        name: fullName,
        prefix: groupLeader.prefix,
        first_name: groupLeader.first_name,
        last_name: groupLeader.last_name,
        position: groupLeader.position,
        org_role: groupLeader.org_role,
        unit_id: unit,
        active: true,
        fromDirectory: groupLeader.registered !== true
      })
    }
    return result.sort((a: any, b: any) => {
      const aLeader = String(a.name || '').normalize('NFC').replace(/\\s+/g, '') === 'นางจรัญญานาคบุตรศรี'
      const bLeader = String(b.name || '').normalize('NFC').replace(/\\s+/g, '') === 'นางจรัญญานาคบุตรศรี'
      return Number(bLeader) - Number(aLeader) || String(a.name || '').localeCompare(String(b.name || ''), 'th')
    })
  }, [people, allPeople, directoryPeople, signaturePeople, unit, units])
  useEffect(() => {
    let alive = true
    const personIds = (roster || []).map((p: any) => p.id).filter((id: any) => typeof id === 'string' && !String(id).startsWith('dir:'))
    if (!month || !personIds.length) { setEligibilityNotes({}); return () => { alive = false } }
    sb.from('person_eligibility').select('person_id,eligible,note').eq('month', month + '-01').in('person_id', personIds)
      .then(({ data, error }: any) => {
        if (!alive) return
        if (error) { console.error('โหลดหมายเหตุสิทธิ์ P4P ไม่สำเร็จ:', error); setEligibilityNotes({}); return }
        setEligibilityNotes(Object.fromEntries((data || []).map((x: any) => [String(x.person_id), String(x.note || '')])))
      })
    return () => { alive = false }
  }, [sb, month, roster])
  const rows = useMemo(() => rowsAll.filter((r: any) => r.status !== 'draft'), [rowsAll])   // แบบร่างยังไม่ถึงหัวหน้า
  const [sel, setSel] = useState<string>('')
  const sum = useMemo(() => {
    const positionRank = (p: any) => {
      // Normalize Unicode, whitespace and parentheses so DB labels with/without spaces match consistently.
      const normalize = (value: any) => String(value || '').normalize('NFC').replace(/[\s　]+/g, '').replace(/[()（）]/g, '').trim()
      const role = normalize(p.org_role)
      const pos = normalize(p.position)
      if (role.includes('หัวหน้ากลุ่มงาน')) return 0
      if (role.includes('หัวหน้างาน')) return 1
      if (pos.includes('พยาบาลวิชาชีพ') && !pos.includes('นักวิชาการสาธารณสุข')) {
        if (pos.includes('ชำนาญการพิเศษ')) return 2
        if (pos.includes('ชำนาญการ')) return 3
        if (pos.includes('ปฏิบัติการ')) return 4
        return 5
      }
      if (pos.includes('นักวิชาการสาธารณสุข')) {
        if (pos.includes('พยาบาลวิชาชีพ')) return 6
        if (pos.includes('พาราเมดิก')) return 7
        return 8
      }
      if (pos.includes('เจ้าพนักงานสาธารณสุขชำนาญงาน') && pos.includes('EMT')) return 9
      // ชื่อใน staff_directory จริงคือ "เจ้าพนักงานสาธารณสุขปฏิบัติงาน (EMT)"
      if (pos.includes('เจ้าพนักงานสาธารณสุขปฏิบัติงาน') && pos.includes('EMT')) return 10
      if (pos.includes('เจ้าพนักงานสาธารณสุข') && pos.includes('EMT')) return 11
      const ordered = ['พนักงานช่วยเหลือคนไข้','พนักงานประจำตึก','พนักงานเปล','พนักงานธุรการ','ผู้ช่วยช่างทั่วไป']
      const idx = ordered.findIndex((title) => pos.includes(normalize(title)))
      return idx < 0 ? 99 : idx + 12
    }
    const isPriorityGroupHead = (p: any) => String(p.name || '').normalize('NFC').replace(/\\s+/g, '').trim() === 'นางจรัญญานาคบุตรศรี'
    const sortedRoster = [...roster].sort((a: any, b: any) =>
      Number(isPriorityGroupHead(b)) - Number(isPriorityGroupHead(a)) ||
      positionRank(a) - positionRank(b) ||
      String(a.name || '').localeCompare(String(b.name || ''), 'th')
    )
    return sortedRoster.map((p: any, index: number) => {
    const rs = rows.filter((r: any) => r.person_id === p.id); const g = guaranteeForPosition(p.position, positions, p.org_role)
    const approved = rs.filter((r: any) => r.status === 'approved')
    const d = (x: string) => rs.filter((r: any) => r.domain === x).reduce((s: number, r: any) => s + Number(r.counted_points), 0)
    const tot = d('บริหาร') + d('บริการ') + d('วิชาการ')
    const workPoints = approved.reduce((t: number, r: any) => t + Number(r.counted_points || 0), 0)
    const submitted = rs.filter((r: any) => r.status === 'pending' || r.status === 'approved')
    const submittedRawPoints = submitted.reduce((t: number, r: any) => t + Number(r.counted_points || 0), 0)
    const unitName = p.unit_name || units.find((u: any) => Number(u.id) === Number(p.unit_id))?.name || ''
    const submittedPoints = scoreBreakdown(p.position, positions, p.org_role, submittedRawPoints, month, unitName).activityPoints
    const pendingWorkDays = countWorkDays(rs.filter((r: any) => r.status === 'pending'))
    const scoring = scoreBreakdown(p.position, positions, p.org_role, workPoints, month, unitName)
    const roleGuarantee = scoring.roleGuarantee
    const displayedWorkPoints = scoring.activityPoints
    const performancePoints = Math.min(scoring.performance, scoring.totalPerformanceCap)
    const excess = scoring.excess
    const staffId = Number(p.staff_directory_id ?? p.directory_source_row)
    const leave = leaveDrafts[String(staffId || '')] || {}
    const leaveDays = Number(leave.personal_leave_days || 0) + Number(leave.sick_leave_days || 0) + Number(leave.annual_leave_days || 0)
    const days = calculateNetWorkDays(approved, calendarWorkingDays, leaveDays)
    const paymentEligible = days > 0
    const positionInfo = (positions || []).find((x: any) => String(x.name || '').replace(/\s+/g, '').trim() === String(p.position || '').replace(/\s+/g, '').trim())
    const allocation = Number(payGroups.find((x: any) => Number(x.id) === Number(positionInfo?.pay_group))?.full_amount || 0)
    const octoberLine = month === '2026-10' ? (octoberPayoutLines || []).find((line: any) =>
      String(line.id || '') === String(p.id || '') ||
      (staffId > 0 && Number(line.staff_directory_id) === staffId) ||
      (staffId > 0 && String(line.id || '') === `dir:${staffId}`)
    ) : null
    const basePay = month === '2026-10'
      ? Number(octoberLine?.activity || 0)
      : basePayoutForMonth(month, allocation, performancePoints, g, paymentEligible)
    const extraPay = month === '2026-10' ? Number(octoberLine?.extra || 0) : excess * unitRate
    const tier1Extra = month === '2026-10' ? Number(octoberLine?.tier1_extra ?? octoberLine?.extra ?? 0) : extraPay
    const tier2Extra = month === '2026-10' ? Number(octoberLine?.tier2_extra || 0) : 0
    const payout = month === '2026-10'
      ? Number(octoberLine?.total || 0)
      : (paymentEligible ? basePay + extraPay : 0)
    const effectiveRate = month === '2026-10' ? (excess > 0 ? extraPay / excess : 0) : unitRate
    const staffKey = String(p.staff_directory_id ?? p.directory_source_row ?? '')
    const eligibilityNote = String(eligibilityNotes[String(p.id)] || '').trim()
    const otherNote = String(leaveDrafts[staffKey]?.other_notes || '').trim()
    // รายงานพิมพ์แสดงเฉพาะหมายเหตุที่บันทึกไว้ โดยไม่เติมข้อความสถานะสิทธิ์รับเงิน
    const reportNote = eligibilityNote || otherNote
    return { p, reportNote, order: index + 1, allocation, payGroupId: Number(positionInfo?.pay_group || 0), tier1Extra, tier2Extra, adm: d('บริหาร'), svc: d('บริการ'), acd: d('วิชาการ'), tot, submittedPoints, pendingWorkDays, workPoints: displayedWorkPoints, performancePoints, roleGuarantee, excess, days, rate: effectiveRate, basePay, payout, g, appr: displayedWorkPoints, n: rs.length, err: rs.filter((r: any) => r.errors.length).length,
      warn: rs.filter((r: any) => r.warnings.length).length, pend: rs.filter((r: any) => r.status === 'pending').length }
    })
  }, [rows, roster, positions, unitRate, payGroups, calendarWorkingDays, month, leaveDrafts, octoberPayoutLines, eligibilityNotes])
  const avg = (pos: string) => { const a = sum.filter((x: any) => x.p.position === pos && x.tot > 0); return a.length ? a.reduce((s: number, x: any) => s + x.tot, 0) / a.length : 0 }
  const saveLeaveData = async (person: any) => {
    const staffId = Number(person.staff_directory_id ?? person.directory_source_row)
    if (!staffId) { appAlert('ไม่พบรหัสบุคลากรจากทะเบียนกลาง จึงยังบันทึกข้อมูลวันลาไม่ได้'); return }
    const draft = leaveDrafts[String(staffId)] || {}
    const values: any = {}
    for (const field of ['personal_leave_days', 'sick_leave_days', 'annual_leave_days']) {
      const raw = String(draft[field] ?? '0').trim()
      const value = raw === '' ? 0 : Number(raw)
      if (!Number.isFinite(value) || value < 0) { setLeaveMessages(v => ({ ...v, [staffId]: 'กรุณากรอกจำนวนวันลาเป็นตัวเลขตั้งแต่ 0 ขึ้นไป' })); return }
      values[field] = value
    }
    setLeaveSaving(v => ({ ...v, [staffId]: true })); setLeaveMessages(v => ({ ...v, [staffId]: '' }))
    values.other_notes = String(draft.other_notes || '').trim()
    const personRows = rows.filter((r: any) => String(r.person_id) === String(person.id))
    const leaveDays = values.personal_leave_days + values.sick_leave_days + values.annual_leave_days
    const eligibleDays = calculateNetWorkDays(personRows, calendarWorkingDays, leaveDays)
    if (eligibleDays <= 0 && !values.other_notes) { setLeaveMessages(v => ({ ...v, [String(staffId)]: 'กรุณาระบุหมายเหตุอื่นๆ เนื่องจากบุคลากรรายนี้ไม่มีสิทธิ์รับเงิน' })); return }
    const { error } = await sb.from('p4p_monthly_leave').upsert({ staff_directory_id: staffId, unit_id: Number(unit), month: month + '-01', ...values }, { onConflict: 'staff_directory_id,month' })
    setLeaveSaving(v => ({ ...v, [staffId]: false }))
    setLeaveMessages(v => ({ ...v, [staffId]: error ? 'บันทึกไม่สำเร็จ: ' + error.message : 'บันทึกแล้ว' }))
    if (!error) { setLeaveEditing(v => ({ ...v, [String(staffId)]: false })); window.dispatchEvent(new CustomEvent('p4p-leave-saved')) }
  }
  const selectedUnit = (units || []).find((u: any) => Number(u.id) === Number(unit))
  const unitName = selectedUnit?.name || ''
  const groupName = selectedUnit?.parent_group || ''
  const allocatedBudget = sum.reduce((v: number, x: any) => v + Number(x.allocation || 0), 0)
  const totalPaid = sum.reduce((v: number, x: any) => v + Number(x.payout || 0), 0)
  // เอกสารสรุปผลการปฏิบัติงานแสดงเฉพาะบุคลากรที่มีสิทธิ์ได้รับเงินในเดือนนั้น
  const reportEligibleSum = sum.filter((x: any) => Number(x.days || 0) > 0)
  const fixedInsurancePay = (x: any) => fixedInsurancePayForGroup(x.payGroupId)
  const showDialysisTierColumns = month === '2026-10' && Number(unit) === 13 && dialysisFundApproved
  const signers = [...signaturePeople, ...directoryPeople]
  const monthText = month ? new Date(month + '-01T00:00:00').toLocaleDateString('th-TH', { month: 'long', year: 'numeric' }) : ''
  const isUnitHeadRole = (d: any) => String(d.org_role || '').replace(/\s+/g, '').includes('หัวหน้างาน')
  const sameName = (a: any, b: any) => String(a || '').normalize('NFC').replace(/\s+/g, '').trim() === String(b || '').normalize('NFC').replace(/\s+/g, '').trim()
  // หัวหน้าประจำหน่วยงานหลักมาก่อน ถ้าไม่มีให้ใช้หัวหน้างานที่ได้รับมอบหมายหน่วยงานเพิ่มเติมนี้
  const unitHead = signers.find((d: any) => isUnitHeadRole(d) && sameName(d.unit_name, unitName))
    || signers.find((d: any) => isUnitHeadRole(d) && String(d.extra_unit_names || '').split(/[,;|]/).some((n: string) => sameName(n, unitName)))
  const groupHead = signers.find((d: any) => String(d.org_role || '').replace(/\s+/g, '').includes('หัวหน้ากลุ่มงาน') && [d.nursing_group, d.extra_nursing_group_names].some((groups: any) => String(groups || '').split(/[,;|]/).some((g: string) => g.trim() === groupName)))
  const signerName = (d: any) => d?.full_name || ((d?.prefix || '') + (d?.first_name || '') + ' ' + (d?.last_name || '')).trim()
  const unitHeadName = signerName(unitHead)
  const groupHeadName = signerName(groupHead)
  const groupHeadTitle = String(groupName || '').includes('ผู้คลอด')
    ? 'รักษาการหัวหน้ากลุ่มงาน' + String(groupName).replace(/^กลุ่มงาน/, '')
    : 'หัวหน้ากลุ่มงาน' + String(groupName || '').replace(/^กลุ่มงาน/, '')
  useEffect(() => {
    if (!printReport) return
    const afterPrint = () => { document.body.classList.remove('print-unit-report', 'unit-report-preview-open'); setPrintReport(false) }
    window.addEventListener('afterprint', afterPrint)
    return () => { window.removeEventListener('afterprint', afterPrint) }
  }, [printReport])
  const printUnitReport = () => {
    if (!unit || !sum.length) { appAlert('ไม่พบข้อมูลรายงานของหน่วยงาน กรุณาเลือกหน่วยงานและตรวจสอบข้อมูลก่อน'); return }
    // เปิดหน้าตัวอย่างโดยล้างคลาสพิมพ์เก่าทุกโหมดก่อน ป้องกัน CSS รายงานรายบุคคลมาบังรายงานหน่วยงาน
    document.body.classList.remove('print-unit-report', 'print-individual-report', 'unit-report-preview-open')
    document.body.classList.add('unit-report-preview-open')
    setPrintReport(true)
  }
  const startUnitReportPrint = () => {
    // แยกโหมดพิมพ์รายงานหน่วยงานออกจากรายงานรายบุคคล
    document.body.classList.remove('unit-report-preview-open', 'print-individual-report')
    document.body.classList.add('print-unit-report')
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => window.print()))
  }
  const closeUnitReportPreview = () => {
    document.body.classList.remove('print-unit-report', 'unit-report-preview-open')
    setPrintReport(false)
  }
  const bulk = async () => {
    const ids = rows.filter((r: any) => r.status === 'pending' && !r.errors.length && !r.warnings.length && canDecideRow(ap, me, r)).map((r: any) => r.id)
    if (!ids.length) return appAlert('ไม่มีรายการ ✓ ที่รอรับรอง')
    if (await appConfirm(`รับรอง ${ids.length} รายการที่ผ่านการตรวจอัตโนมัติ (✓) ทั้งหมด?`)) { await sb.from('logs').update({ status: 'approved' }).in('id', ids); reload() }
  }
  const csv = () => {
    const h = ['ลำดับ', 'ชื่อ-สกุล', 'ตำแหน่งที่ปฏิบัติงาน', 'แต้มประกัน/เดือน', 'วันทำการที่รับรองแล้ว', 'วันที่มีกิจกรรมรอรับรอง', 'แต้มการันตี', 'แต้มกิจกรรมที่ส่งแล้ว', 'แต้มกิจกรรมที่รับรองแล้ว', 'รวมผลการปฏิบัติงานที่รับรองแล้ว', 'แต้มที่ได้มากกว่าแต้มประกัน', 'จำนวนเงิน/แต้ม', 'จำนวนเงินตามผลงานที่ได้รับ', 'เงินเพิ่มโดยประมาณ', 'เงินที่ได้รับ']
    const b = sum.map((x: any) => [x.order, x.p.name, x.p.position, x.g, x.days, x.pendingWorkDays, x.roleGuarantee, x.submittedPoints, x.workPoints, x.performancePoints, x.excess, x.rate, x.basePay, Math.max(0, Number(x.payout || 0) - fixedInsurancePay(x)), x.basePay])
    const blob = new Blob(['\ufeff' + [h, ...b].map(r => r.join(',')).join('\n')], { type: 'text/csv' }); const a = document.createElement('a')
    a.href = URL.createObjectURL(blob); a.download = `p4p_${month}.csv`; a.click()
  }
  const shown = sel ? rows.filter((r: any) => r.person_id === sel) : rows
  const stat = (l: string, v: any) => <div className="card text-center"><div className="text-xs text-stone-600">{l}</div><div className="text-xl font-bold">{v}</div></div>
  const certificationPeople = useMemo(() => {
    const query = certificationSearch.trim().toLocaleLowerCase('th')
    if (!query) return []
    return roster.filter((p: any) =>
      String(p.name || p.displayName || '').toLocaleLowerCase('th').includes(query)
    ).map((p: any) => {
      const pendingCount = rows.filter((r: any) =>
        r.status === 'pending' && canDecideRow(ap, me, r) &&
        (String(r.person_id) === String(p.id) ||
          (p.staff_directory_id != null && String(r.staff_directory_id || r.directory_source_row || '') === String(p.staff_directory_id)))
      ).length
      return { ...p, pendingCount }
    })
  }, [roster, rows, ap, me, certificationSearch])
  const certificationRows = useMemo(() => rows.filter((r: any) =>
    r.status === 'pending' &&
    canDecideRow(ap, me, r) &&
    (!certificationSearch.trim() || String(r.person_name || roster.find((p: any) => String(p.id) === String(r.person_id))?.name || '').toLocaleLowerCase('th').includes(certificationSearch.trim().toLocaleLowerCase('th')))
  ), [rows, ap, me, roster, certificationSearch])
  return <div className="space-y-4">
    {reportOnly && <P4PSubmissionControl sb={sb} profile={profile} unitId={Number(unit)} groupName={groupName} scopeLabel={(units || []).find((u: any) => Number(u.id) === Number(unit))?.name || groupName} month={month} scopeType="unit" />}
    {logsState.loading && <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-800" role="status">กำลังโหลดรายการกิจกรรมของเดือน {monthText}…</div>}
    {logsState.error && <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800" role="alert"><div className="font-semibold">โหลดรายการกิจกรรมไม่สำเร็จ</div><div className="mt-1 break-words">{logsState.error}</div><button type="button" className="btn sec mt-2" onClick={reload}>ลองโหลดอีกครั้ง</button></div>}
    {month === '2026-10' && octoberPayoutLines === null && <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-800" role="status">กำลังโหลดผลจัดสรรเงินเดือนตุลาคมจากฐานข้อมูล…</div>}
    {month === '2026-10' && !!octoberPayoutError && <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800" role="alert">ไม่สามารถอ่านผลจัดสรรเงินเดือนตุลาคมได้ จึงปิดการพิมพ์รายงานชั่วคราวเพื่อป้องกันยอดคลาดเคลื่อน: {octoberPayoutError}</div>}
    {certificationOnly && <div className="space-y-3">
      <div className="card space-y-3">
        <div><h2 className="text-lg font-bold">รายการกิจกรรมที่รอรับรอง</h2><p className="text-sm text-stone-600">หน่วยงาน {unitName || '—'} · ประจำเดือน {monthText} · แสดงเฉพาะรายการที่อยู่ในขอบเขตสิทธิ์รับรองของบัญชีนี้</p></div>
        <input className="inp w-full" type="search" value={certificationSearch} onChange={e => setCertificationSearch(e.target.value)} placeholder="ค้นหาชื่อเจ้าหน้าที่หรือผู้บันทึก" />
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>บุคลากรในหน่วยงาน {roster.length.toLocaleString('th-TH')} คน · รายการที่คุณรับรองได้ {certificationRows.length.toLocaleString('th-TH')} รายการ</span><button type="button" className="btn sec" onClick={() => setCertificationSearch('')}>ล้างคำค้นหา</button></div>
        {!logsState.loading && !logsState.error && certificationRows.length === 0 && <p className="rounded-lg bg-stone-50 p-3 text-sm text-stone-600">ไม่พบรายการกิจกรรมที่รอรับรองในขอบเขตสิทธิ์ของคุณ</p>}
      </div>
      <LogTable sb={sb} rows={certificationRows} reload={reload} canApprove={true} acts={acts} positions={positions} people={roster} month={month} />
    </div>}
    {!certificationOnly && <>
      {!reportOnly && <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {stat('บุคลากร', roster.length)}{stat('รายการไม่นับแต้ม', rows.filter((r: any) => r.errors.length).length)}{stat('รายการต้องตรวจทาน', rows.filter((r: any) => r.warnings.length).length)}
        {stat('รายการรอรับรอง', rows.filter((r: any) => r.status === 'pending').length)}{stat('คะแนนที่รับรองแล้ว', nf(sum.reduce((t: number, x: any) => t + x.appr, 0)))}
      </div>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={printUnitReport} disabled={!unit || !sum.length || (month === '2026-10' && (octoberPayoutLines === null || !!octoberPayoutError))}>พิมพ์รายงานหน่วยงาน</button>
        <button type="button" className="btn sec" onClick={csv}>ส่งออก CSV</button>
        {reportOnly && <PaymentMemo sb={sb} profile={profile} groupName={groupName} unitName={unitName} month={month} amount={sum.reduce((total: number, person: any) => total + Number(person.payout || 0), 0)} />}
        {reportOnly && <button type="button" className={leaveReportOpen ? 'btn sec' : 'btn'} onClick={() => setLeaveReportOpen(v => !v)}>{leaveReportOpen ? 'กลับสรุปรายงานหน่วยงาน' : 'สรุปผลการปฏิบัติงาน (เอกสารส่งเบิก)'}</button>}
      </div>
      {leaveReportOpen && reportOnly && <div className="space-y-3">
        <div className="card space-y-1"><h2 className="text-lg font-bold">สรุปผลการปฏิบัติงาน (เอกสารส่งเบิก)</h2><p className="text-sm text-stone-600">{unitName} · ประจำเดือน {monthText} · วันทำการพื้นฐานตามปฏิทิน {calendarWorkingDays ?? '…'} วัน · วันทำการ/เดือน = จำนวนเวรที่รับรองแล้ว − วันลาทั้งหมด และไม่เกินวันทำการพื้นฐานตามปฏิทิน</p></div>
        <div className="card overflow-x-auto p-0"><table className="w-full min-w-[1300px]"><thead><tr><th>ลำดับ</th><th>ชื่อ-สกุล</th><th>ตำแหน่งที่ปฏิบัติงาน</th><th>วันทำการ/เดือน</th><th>ลากิจ (วัน)</th><th>ลาป่วย (วัน)</th><th>ลาพักผ่อน (วัน)</th><th>หมายเหตุอื่นๆ</th><th>สิทธิ์รับเงิน</th><th>บันทึกข้อมูล</th><th>พิมพ์</th></tr></thead><tbody>
          {sum.map((x: any) => {
            const staffId = Number(x.p.staff_directory_id ?? x.p.directory_source_row)
            const key = String(staffId || '')
            const draft = leaveDrafts[key] || { personal_leave_days: '0', sick_leave_days: '0', annual_leave_days: '0', other_notes: '' }
            const personRows = rows.filter((r: any) => String(r.person_id) === String(x.p.id))
            const leaveDays = Number(draft.personal_leave_days || 0) + Number(draft.sick_leave_days || 0) + Number(draft.annual_leave_days || 0)
            const netWorkDays = calculateNetWorkDays(personRows, calendarWorkingDays, leaveDays)
            const workDays = netWorkDays
            const paymentEligible = netWorkDays > 0
            const setLeave = (field: string, value: string) => setLeaveDrafts(v => ({ ...v, [key]: { ...(v[key] || draft), [field]: value } }))
            return <tr key={x.p.id}>
              <td className="text-center">{x.order}</td><td className="font-semibold">{x.p.name}</td><td>{x.p.position || '—'}</td><td className="text-center font-semibold">{workDays}</td>
              <td><input disabled={!leaveEditing[key]} aria-label={'ลากิจของ ' + x.p.name} type="number" min="0" step="0.5" className="inp !w-24" value={draft.personal_leave_days} onChange={e => setLeave('personal_leave_days', e.target.value)} /></td>
              <td><input disabled={!leaveEditing[key]} aria-label={'ลาป่วยของ ' + x.p.name} type="number" min="0" step="0.5" className="inp !w-24" value={draft.sick_leave_days} onChange={e => setLeave('sick_leave_days', e.target.value)} /></td>
              <td><input disabled={!leaveEditing[key]} aria-label={'ลาพักผ่อนของ ' + x.p.name} type="number" min="0" step="0.5" className="inp !w-24" value={draft.annual_leave_days} onChange={e => setLeave('annual_leave_days', e.target.value)} /></td>
              <td><textarea disabled={!leaveEditing[key]} aria-label={'หมายเหตุอื่นๆ ของ ' + x.p.name} className="inp min-w-48 min-h-16" value={draft.other_notes || ''} onChange={e => setLeaveDrafts(v => ({ ...v, [key]: { ...(v[key] || draft), other_notes: e.target.value } }))} placeholder="ระบุหมายเหตุรายบุคคล" /></td>
              <td className="text-center"><span className={paymentEligible ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>{paymentEligible ? 'มีสิทธิ์' : 'ไม่มีสิทธิ์'}</span></td>
              <td><button type="button" className="btn !py-1" disabled={!staffId || !!leaveSaving[key]} onClick={() => leaveEditing[key] ? saveLeaveData(x.p) : setLeaveEditing(v => ({ ...v, [key]: true }))}>{leaveSaving[key] ? 'กำลังบันทึก…' : leaveEditing[key] ? 'บันทึกข้อมูล' : 'แก้ไข'}</button>{leaveMessages[key] && <div className={'mt-1 text-xs ' + (leaveMessages[key].startsWith('บันทึกแล้ว') ? 'text-emerald-700' : 'text-red-700')}>{leaveMessages[key]}</div>}</td>
              <td><button type="button" className="btn sec !py-1" onClick={() => setPrintingPerson({ ...x.p, staff_directory_id: staffId || x.p.staff_directory_id })}>พิมพ์</button></td>
            </tr>
          })}
          {!sum.length && <tr><td colSpan={9} className="py-6 text-center text-stone-500">ไม่พบรายชื่อบุคลากรในหน่วยงานนี้</td></tr>}
        </tbody></table></div>
      </div>}
      {!leaveReportOpen && <>
          <div className="card overflow-x-auto p-0"><table className="unit-report-table unit-report-screen-table w-full"><thead><tr><th rowSpan={2}>ลำดับ</th><th rowSpan={2}>ชื่อ-สกุล</th><th rowSpan={2}>ตำแหน่งที่ปฏิบัติงาน</th><th rowSpan={2}>แต้มประกัน/เดือน</th><th rowSpan={2}>จำนวนเงินประกันต่อเดือน</th><th colSpan={2}>ผลการปฏิบัติงาน/เดือน</th><th rowSpan={2}>รวมผลการปฏิบัติงาน</th><th rowSpan={2}>แต้มที่ได้มากกว่า<br/>แต้มประกัน</th><th rowSpan={2}>จำนวนเงินที่ได้มากกว่าแต้มประกัน</th>{showDialysisTierColumns && <th rowSpan={2}>เงินเพิ่มของหน่วยงาน</th>}<th rowSpan={2}>จำนวนเงิน<br/>ตามผลงาน</th><th rowSpan={2}>จำนวนเงิน<br/>ที่ได้รับ</th><th rowSpan={2}>ลายมือชื่อผู้รับเงิน</th><th rowSpan={2}>วัน/เดือน/ปี<br/>ที่ได้รับเงิน</th></tr><tr><th>แต้มการันตี</th><th>แต้มการปฏิบัติงาน</th></tr></thead><tbody>
{sum.map((x: any, index: number) => { const insurancePay = fixedInsurancePay(x); const extraPay = Math.max(0, Number(x.payout || 0) - insurancePay); const pending = monthClosed !== true; return <tr key={x.p.id} onClick={() => setDetailFor(x.p)} className={"cursor-pointer hover:bg-teal-50 " + (x.performancePoints <= 0 ? "text-red-700" : x.performancePoints < x.g ? "text-amber-700" : "")}><td>{index + 1}</td><td><b>{x.p.name}</b>{x.p.fromDirectory && <div className="text-xs text-stone-500">ยังไม่ลงทะเบียนใช้งาน</div>}</td><td>{x.p.position || '—'}</td><td>{nf(x.g, 0)}</td><td>{nf(insurancePay)}</td><td>{nf(x.roleGuarantee)}</td><td>{nf(x.workPoints)}</td><td className="font-semibold">{nf(x.performancePoints)}</td><td>{nf(x.excess)}</td><td>{pending ? 'รอผล' : nf(truncateMoney2(Number(x.excess || 0) * Number(x.rate || 0)))}</td>{showDialysisTierColumns && <td>{pending ? 'รอผล' : nf(x.tier2Extra)}</td>}<td>{pending ? 'รอผล' : nf(showDialysisTierColumns ? x.basePay + x.tier1Extra : insurancePay + extraPay)}</td><td className="font-semibold">{pending ? 'รอผล' : nf(x.payout)}</td><td></td><td></td></tr>})}
<tr className="unit-report-total"><td colSpan={3}>รวม</td><td>{nf(sum.reduce((v: number, x: any) => v + x.g, 0))}</td><td>{nf(sum.reduce((v: number, x: any) => v + fixedInsurancePay(x), 0))}</td><td>{nf(sum.reduce((v: number, x: any) => v + x.roleGuarantee, 0))}</td><td>{nf(sum.reduce((v: number, x: any) => v + x.workPoints, 0))}</td><td>{nf(sum.reduce((v: number, x: any) => v + x.performancePoints, 0))}</td><td>{nf(sum.reduce((v: number, x: any) => v + x.excess, 0))}</td><td>{monthClosed === true ? nf(sum.reduce((v: number, x: any) => v + truncateMoney2(Number(x.excess || 0) * Number(x.rate || 0)), 0)) : 'รอผล'}</td>{showDialysisTierColumns && <td>{monthClosed === true ? nf(sum.reduce((v: number, x: any) => v + Number(x.tier2Extra || 0), 0)) : 'รอผล'}</td>}<td>{monthClosed === true ? nf(sum.reduce((v: number, x: any) => v + (showDialysisTierColumns ? Number(x.basePay || 0) + Number(x.tier1Extra || 0) : Number(x.payout || 0)), 0)) : 'รอผล'}</td><td>{monthClosed === true ? nf(sum.reduce((v: number, x: any) => v + Number(x.payout || 0), 0)) : 'รอผล'}</td><td></td><td></td></tr></tbody></table></div>
          {printReport && createPortal(<div className="unit-report-print">
      <div className="unit-report-toolbar no-print"><span>ตัวอย่างก่อนพิมพ์</span><button type="button" className="btn" onClick={startUnitReportPrint}><Printer size={16} className="inline mr-1 -mt-0.5" />พิมพ์</button><button type="button" className="btn sec" onClick={closeUnitReportPreview}>ปิด</button></div>
      <div className="unit-report-page">{monthClosed !== true && <div className="unit-report-watermark" aria-hidden="true"><div className="unit-report-watermark-text"><span>คณะกรรมการ P4P กลุ่มการพยาบาล</span><span>ยังไม่ตรวจสอบปิดงวดประจำเดือน</span></div></div>}<table className="unit-report-table"><colgroup><col className="unit-col-order" /><col className="unit-col-name" /><col className="unit-col-position" /><col className="unit-col-guarantee" /><col className="unit-col-base-pay" /><col className="unit-col-role-guarantee" /><col className="unit-col-work" /><col className="unit-col-performance-total" /><col className="unit-col-excess" /><col className="unit-col-rate" />{showDialysisTierColumns && <col className="unit-col-rate" />}<col className="unit-col-base-pay" /><col className="unit-col-payout" /><col className="unit-col-signature" /><col className="unit-col-date" /></colgroup><thead><tr className="unit-report-heading-row"><th colSpan={showDialysisTierColumns ? 15 : 14}><h1>หลักฐานการจ่ายค่าตอบแทนตามผลการปฏิบัติงานของเจ้าหน้าที่ที่ปฏิบัติงานให้กับหน่วยบริการในสังกัดกระทรวงสาธารณสุข/แบบสรุปผลการปฏิบัติงาน</h1><div className="unit-report-subtitle"><span>{String(unitName || '').normalize('NFC').replace(/[\s　]+/g, '').includes('ศูนย์เครื่องมือแพทย์') ? 'ศูนย์เครื่องมือแพทย์ ภารกิจด้านการพยาบาล' : isNursingGroupUnitName(unitName) ? 'กลุ่มการพยาบาล ภารกิจด้านการพยาบาล' : `งาน${String(unitName || '').replace(/^งาน/, '')} กลุ่มงาน${String(groupName || '').replace(/^กลุ่มงาน/, '')} กลุ่มการพยาบาล`} ประจำเดือน {month ? new Date(month + '-01T00:00:00').toLocaleDateString('th-TH', { month: 'long' }) : '........................'} พ.ศ. {month ? Number(month.slice(0,4)) + 543 : '........'}</span></div></th></tr><tr><th rowSpan={2}>ลำดับ</th><th rowSpan={2}>ชื่อ-สกุล</th><th rowSpan={2}>ตำแหน่งที่ปฏิบัติงาน</th><th rowSpan={2}>แต้มประกัน/เดือน</th><th rowSpan={2}>จำนวนเงินประกันต่อเดือน</th><th colSpan={2}>ผลการปฏิบัติงาน/เดือน</th><th rowSpan={2}>รวมผลการปฏิบัติงาน</th><th rowSpan={2}>แต้มที่ได้มากกว่า<br/>แต้มประกัน</th><th rowSpan={2}>จำนวนเงินที่ได้มากกว่าแต้มประกัน</th>{showDialysisTierColumns && <th rowSpan={2}>เงินเพิ่มของหน่วยงาน</th>}<th rowSpan={2}>จำนวนเงิน<br/>ตามผลงาน</th><th rowSpan={2} className="unit-col-payout-received">จำนวนเงิน<br/>ที่ได้รับ</th><th rowSpan={2}>ลายมือชื่อผู้รับเงิน</th><th rowSpan={2} className="unit-col-date">วัน/เดือน/ปี<br/>ที่ได้รับเงิน</th></tr><tr><th>แต้มการันตี</th><th>แต้มการปฏิบัติงาน</th></tr></thead><tbody>{reportEligibleSum.map((x: any, index: number) => { const insurancePay = fixedInsurancePay(x); const extraPay = Math.max(0, Number(x.payout || 0) - insurancePay); const pending = monthClosed !== true; return <tr key={x.p.id} className={[x.performancePoints <= 0 ? 'text-red-700' : x.performancePoints < x.g ? 'text-amber-700' : ''].filter(Boolean).join(' ')}><td>{index + 1}</td><td className="unit-report-name">{x.p.name}</td><td className="unit-report-position">{String(x.p.position || '—').replace(/[\s　]+/g, ' ').trim()}</td><td>{nf(x.g, 0)}</td><td>{nf(insurancePay)}</td><td>{nf(x.roleGuarantee)}</td><td>{nf(x.workPoints)}</td><td>{nf(x.performancePoints)}</td><td>{nf(x.excess)}</td><td>{pending ? 'รอผล' : nf(truncateMoney2(Number(x.excess || 0) * Number(x.rate || 0)))}</td>{showDialysisTierColumns && <td>{pending ? 'รอผล' : nf(x.tier2Extra)}</td>}<td>{pending ? 'รอผล' : nf(showDialysisTierColumns ? x.basePay + x.tier1Extra : insurancePay + extraPay)}</td><td>{pending ? 'รอผล' : nf(x.payout)}</td><td className="unit-report-sign-cell"></td><td className="unit-report-date-cell"></td></tr>})}<tr className="unit-report-total"><td colSpan={3}>รวม</td><td>{nf(reportEligibleSum.reduce((v: number, x: any) => v + x.g, 0))}</td><td>{nf(reportEligibleSum.reduce((v: number, x: any) => v + fixedInsurancePay(x), 0))}</td><td>{nf(reportEligibleSum.reduce((v: number, x: any) => v + x.roleGuarantee, 0))}</td><td>{nf(reportEligibleSum.reduce((v: number, x: any) => v + x.workPoints, 0))}</td><td>{nf(reportEligibleSum.reduce((v: number, x: any) => v + x.performancePoints, 0))}</td><td>{nf(reportEligibleSum.reduce((v: number, x: any) => v + x.excess, 0))}</td><td>{monthClosed === true ? nf(reportEligibleSum.reduce((v: number, x: any) => v + truncateMoney2(Number(x.excess || 0) * Number(x.rate || 0)), 0)) : 'รอผล'}</td>{showDialysisTierColumns && <td>{monthClosed === true ? nf(reportEligibleSum.reduce((v: number, x: any) => v + Number(x.tier2Extra || 0), 0)) : 'รอผล'}</td>}<td>{monthClosed === true ? nf(reportEligibleSum.reduce((v: number, x: any) => v + (showDialysisTierColumns ? Number(x.basePay || 0) + Number(x.tier1Extra || 0) : Number(x.payout || 0)), 0)) : 'รอผล'}</td><td>{monthClosed === true ? nf(reportEligibleSum.reduce((v: number, x: any) => v + Number(x.payout || 0), 0)) : 'รอผล'}</td><td></td><td></td></tr></tbody></table>
      <div className="unit-report-footer">
      <div className="unit-report-grand-total">รวม {monthClosed === true ? nf(reportEligibleSum.reduce((v: number, x: any) => v + Number(x.payout || 0), 0)) : 'รอผล'}{monthClosed === true ? ' บาท (' + thaiBahtText(reportEligibleSum.reduce((v: number, x: any) => v + Number(x.payout || 0), 0)) + ')' : ''}</div>
      <div className="unit-report-certification">ขอรับรองว่าผู้มีรายนามข้างต้น ได้ปฏิบัติงานจริง</div>
      <div className="unit-report-signatures">
        <div>ลงชื่อ ................................................<br/>({(String(unitName || '').normalize('NFC').replace(/[\s　]+/g, '').includes('ศูนย์เครื่องมือแพทย์') || isNursingGroupUnitName(unitName)) ? 'นางสาวมัณฑนา เพชรคำ' : unitHeadName || '................................................'})<div>{(String(unitName || '').normalize('NFC').replace(/[\s　]+/g, '').includes('ศูนย์เครื่องมือแพทย์') || isNursingGroupUnitName(unitName)) ? 'พยาบาลวิชาชีพชำนาญการพิเศษ' : unitHead?.position || ''}</div>{String(unitName || '').normalize('NFC').replace(/[\s　]+/g, '').includes('ศูนย์เครื่องมือแพทย์') ? <span>หัวหน้าศูนย์เครื่องมือแพทย์</span> : isNursingGroupUnitName(unitName) ? null : <span>หัวหน้า{unitName}</span>}</div>
        <div>ลงชื่อ ................................................<br/>({(isNursingGroupUnitName(unitName) || String(groupName || '').normalize('NFC').replace(/[\s　]+/g, '').trim() === 'กลุ่มการพยาบาล' || String(groupName || '').normalize('NFC').replace(/[\s　]+/g, '').trim() === 'กลุ่มงานการพยาบาล' || String(groupName || '').normalize('NFC').replace(/[\s　]+/g, '').trim().includes('ภารกิจด้านการพยาบาล')) ? 'นางสาวมัณฑนา เพชรคำ' : groupHeadName || '................................................'})<div>{(isNursingGroupUnitName(unitName) || String(groupName || '').normalize('NFC').replace(/[\s　]+/g, '').trim() === 'กลุ่มการพยาบาล' || String(groupName || '').normalize('NFC').replace(/[\s　]+/g, '').trim() === 'กลุ่มงานการพยาบาล' || String(groupName || '').normalize('NFC').replace(/[\s　]+/g, '').trim().includes('ภารกิจด้านการพยาบาล')) ? 'พยาบาลวิชาชีพชำนาญการพิเศษ' : groupHead?.position || ''}</div><span>{(isNursingGroupUnitName(unitName) || String(groupName || '').normalize('NFC').replace(/[\s　]+/g, '').trim() === 'กลุ่มการพยาบาล' || String(groupName || '').normalize('NFC').replace(/[\s　]+/g, '').trim() === 'กลุ่มงานการพยาบาล' || String(groupName || '').normalize('NFC').replace(/[\s　]+/g, '').trim().includes('ภารกิจด้านการพยาบาล')) ? 'รักษาการหัวหน้าภารกิจด้านการพยาบาล' : groupHeadTitle}</span></div>
        <div>ลงชื่อ ................................................<br/>(................................................)<div>ผู้จ่ายเงิน</div></div>
      </div>
      <div className="unit-report-approval-row"><div className="unit-report-committee-sign">ลงชื่อ ........................................................<br/>(........................................................)<br/>กรรมการตรวจสอบค่าคะแนนผลการปฏิบัติงาน</div><div className="unit-report-approver">ลงชื่อ ........................................................ ผู้อนุมัติ<br/>(นายพันธ์นพ ควรดำรงธรรม)<br/>ผู้อำนวยการโรงพยาบาลสมเด็จพระยุพราชสว่างแดนดิน</div></div></div></div></div>, document.body)}
      <h2 className="font-bold">{sel ? 'รายการของ ' + roster.find((p: any) => p.id === sel)?.name + ' (คลิกแถวอีกครั้งเพื่อดูทั้งหมด)' : 'รายการทั้งหมดของหน่วยงาน'}</h2>
      <LogTable sb={sb} rows={shown} reload={reload} canApprove={!audit} readOnly={audit} acts={acts} />
    </>}
    {detailFor && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 p-2 sm:p-5" role="dialog" aria-modal="true" aria-label={`รายการกิจกรรมของ ${detailFor.name}`}><div className="w-full max-w-[96rem] max-h-[94vh] overflow-y-auto rounded-2xl bg-white p-3 shadow-2xl sm:p-5 space-y-3"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-bold">รายการกิจกรรมรายบุคคล</h2><p className="text-sm text-stone-600">{detailFor.name} · ประจำเดือน {monthText} · แสดงเฉพาะกิจกรรมที่รับรองแล้ว</p></div><div className="flex flex-wrap gap-2">{canPrint && <button type="button" className="btn" onClick={() => setPrintingPerson(detailFor)}><Printer size={16} className="inline mr-1 -mt-0.5" />พิมพ์ใบสรุปรายบุคคล</button>}<button type="button" className="btn sec" onClick={() => setDetailFor(null)}>ปิด</button></div></div><LogTable sb={sb} rows={rows.filter((r: any) => r.status === 'approved' && String(r.person_id) === String(detailFor.id))} reload={reload} canApprove={!audit} readOnly={!!audit} acts={acts} month={month} showName={false} allowReopenApproved={reportOnly && !audit} /></div></div>}
    {printingPerson && <PrintSheet sb={sb} person={printingPerson} rows={rows.filter((r: any) => String(r.person_id) === String(printingPerson.id))} month={month} units={units} positions={positions} onClose={() => setPrintingPerson(null)} />}
    </>}
  </div>
}

const isNursingGroupUnitName = (v: any) => { const s = String(v || '').normalize('NFC').replace(/[\s　]+/g, '').replace(/^งาน/, '').replace(/^กลุ่มงาน/, 'กลุ่ม'); return s === 'กลุ่มการพยาบาล' }
function GroupHeadsCertification({ sb, groupName, people, month, acts }: any) {
  const ap = useContext(ApproverCtx); const me = useContext(MeCtx)
  const [directoryRows, setDirectoryRows] = useState<any[]>([])
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let alive = true
    setLoading(true)
    sb.rpc('directory_group_staff', { p_group_name: groupName }).then(({ data, error }: any) => {
      if (!alive) return
      if (error) { console.error('โหลดหัวหน้ากลุ่มงานไม่สำเร็จ', error); setDirectoryRows([]) }
      else setDirectoryRows(Array.isArray(data) ? data.filter((d: any) => d.active !== false) : [])
      setLoading(false)
    })
    return () => { alive = false }
  }, [sb, groupName])
  const norm = (v: any) => String(v || '').normalize('NFC').replace(/\s+/g, '').toLocaleLowerCase('th')
  const groupHeads = useMemo(() => {
    const candidates = (people || []).filter((p: any) => Number(ap?.personLevel?.[p.id] || 0) === 2)
    return directoryRows.map((d: any) => {
      const name = d.full_name || `${d.prefix || ''}${d.first_name || ''} ${d.last_name || ''}`.trim()
      return candidates.find((p: any) =>
        (d.person_id && String(p.id) === String(d.person_id)) ||
        (d.source_row != null && p.staff_directory_id != null && Number(p.staff_directory_id) === Number(d.source_row)) ||
        (name && norm(p.name) === norm(name))
      )
    }).filter(Boolean).filter((p: any, i: number, a: any[]) => a.findIndex((x: any) => String(x.id) === String(p.id)) === i)
  }, [people, directoryRows, ap?.personLevel])
  const ids = useMemo(() => groupHeads.map((p: any) => String(p.id)), [groupHeads])
  const [rows, reload] = useLogs(sb, month, ids.length ? ids : ['00000000-0000-0000-0000-000000000000'])
  const filtered = rows.filter((r: any) => r.status === 'pending' && canDecideRow(ap, me, r) &&
    (!search.trim() || String(r.person_name || groupHeads.find((p: any) => String(p.id) === String(r.person_id))?.name || '').toLocaleLowerCase('th').includes(search.trim().toLocaleLowerCase('th'))))
  return <div className="space-y-4">
    <div className="card space-y-3">
      <div><h2 className="font-bold text-lg">รายการกิจกรรมของหัวหน้ากลุ่มงานที่รอรับรอง</h2><p className="text-sm text-stone-600">กลุ่มงาน {groupName} · รับรองได้โดยผู้มีสิทธิ์ระดับเหนือกว่าหัวหน้ากลุ่มงานเท่านั้น และไม่สามารถรับรองรายการของตนเอง</p></div>
      <input className="inp w-full" type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="ค้นหาชื่อหัวหน้ากลุ่มงาน" />
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>หัวหน้ากลุ่มงาน {groupHeads.length} คน · รายการที่รับรองได้ {filtered.length.toLocaleString('th-TH')} รายการ</span><button type="button" className="btn sec" onClick={() => setSearch('')}>ล้างคำค้นหา</button></div>
      {loading && <p className="text-sm text-stone-500">กำลังโหลดรายชื่อหัวหน้ากลุ่มงาน…</p>}
      {!loading && groupHeads.length === 0 && <p className="text-sm text-amber-800">ไม่พบรายชื่อหัวหน้ากลุ่มงานที่เชื่อมโยงกับบัญชีบุคลากรในกลุ่มงานนี้ กรุณาตรวจสอบทะเบียนบุคลากรและสิทธิ์ระดับการรับรอง</p>}
      {!loading && groupHeads.length > 0 && filtered.length === 0 && <p className="text-sm text-stone-500">ไม่พบรายการกิจกรรมที่รอรับรองในขอบเขตสิทธิ์ของคุณ</p>}
    </div>
    <LogTable sb={sb} rows={filtered} reload={reload} canApprove={true} acts={acts} month={month} />
  </div>
}

function PeoplePage({ sb, people, unit, positions, reload }: any) {
  const [pf, setPf] = useState('นางสาว'); const [fn, setFn] = useState(''); const [ln, setLn] = useState(''); const [pos, setPos] = useState(''); const [sub, setSub] = useState(''); const [err, setErr] = useState('')
  const add = async () => {
    const { error } = await sb.from('people').insert({ prefix: pf, first_name: fn.trim(), last_name: ln.trim(), name: pf + fn.trim() + ' ' + ln.trim(), position: pos, unit_id: unit, sub_unit: sub || null })
    if (error) setErr(error.message); else { setFn(''); setLn(''); setSub(''); setErr(''); reload() }
  }
  const off = async (id: string) => { if (await appConfirm('ปิดการใช้งานบุคลากรนี้ (ข้อมูลเดิมยังอยู่)?')) { await sb.from('people').update({ active: false }).eq('id', id); reload() } }
  return <div className="grid lg:grid-cols-[22rem_1fr] gap-4">
    <div className="card space-y-2 self-start"><h2 className="font-bold">เพิ่มบุคลากร</h2>
      <select className="inp" value={pf} onChange={e => setPf(e.target.value)}>{PREFIXES.map(x => <option key={x}>{x}</option>)}</select>
      <input className="inp" placeholder="ชื่อ" value={fn} onChange={e => setFn(e.target.value)} /><input className="inp" placeholder="สกุล" value={ln} onChange={e => setLn(e.target.value)} />
      <select className="inp" value={pos} onChange={e => setPos(e.target.value)}><option value="">เลือกตำแหน่ง</option>{positions.map((p: any) => <option key={p.name}>{p.name}</option>)}</select>
      <input className="inp" placeholder="งาน/หน่วยย่อย (ไม่บังคับ)" value={sub} onChange={e => setSub(e.target.value)} />
      <button className="btn" disabled={!fn || !ln || !pos} onClick={add}>เพิ่ม</button>{err && <p className="text-sm text-red-700">{err}</p>}
      <p className="text-xs text-stone-600">เมื่อเจ้าหน้าที่ลงทะเบียนด้วยชื่อ-สกุลและหน่วยงานที่ตรงกัน ระบบจะผูกบัญชีให้อัตโนมัติ</p></div>
    <div className="card p-0 overflow-x-auto"><table className="w-full"><thead><tr><th>ชื่อ</th><th>ตำแหน่ง</th><th>งานย่อย</th><th>บัญชี</th><th></th></tr></thead>
      <tbody>{people.map((p: any) => <tr key={p.id}><td>{p.name}</td><td>{p.position}</td><td>{p.sub_unit}</td><td>{p.user_id ? '✓ ผูกแล้ว' : '—'}</td><td><button className="text-xs underline" onClick={() => off(p.id)}>ปิดใช้งาน</button></td></tr>)}</tbody></table></div>
  </div>
}

const GLOBAL_SETTINGS: [string, string, string][] = [
  ['cap_shift_points', 'เพดานคะแนนต่อเวร (คะแนน) รวมแสตนด์เช้า', 'สูงสุด 90 คะแนนต่อเวร คะแนนเกินเพดานบันทึกได้แต่ไม่นับ นับรวมทุกด้าน (บริหาร บริการ วิชาการ)'],
  ['cap_day_points', 'เพดานคะแนนรวมต่อวัน (คะแนน)', 'เวรผลัดรวมทุกเวรในวันเดียวกัน (เวรดึก 00.00–08.00 นับเป็นวันที่นั้น)']
]

// ตั้งค่าระบบ (แอดมิน): ส่วนที่ 1 ใช้ทั้งระบบ  ส่วนที่ 2 ใช้ตามหน่วยงานและเดือน (เหมือนแผ่น "ตั้งค่า" ใน Excel)
function SettingsPage({ sb }: any) {
  const [g, setG] = useState<any>({}); const [gMsg, setGMsg] = useState('')
  const [emergencyEnabled, setEmergencyEnabled] = useState(false)
  const [emergencyMsg, setEmergencyMsg] = useState('')
  const [emergencyBusy, setEmergencyBusy] = useState(false)
  const [calendarYear, setCalendarYear] = useState(String(new Date().getFullYear()))
  const [calendarRows, setCalendarRows] = useState<any[]>([])
  const [calendarDate, setCalendarDate] = useState(today())
  const [calendarDescription, setCalendarDescription] = useState('')
  const [calendarIsWorkingDay, setCalendarIsWorkingDay] = useState(false)
  const [calendarMessage, setCalendarMessage] = useState('')
  const [calendarBusy, setCalendarBusy] = useState(false)
  const [calendarVersion, setCalendarVersion] = useState(0)
  useEffect(() => {
    sb.from('app_settings').select('key,value').then((r: any) => setG(Object.fromEntries((r.data || []).map((x: any) => [x.key, String(x.value)]))))
    sb.from('p4p_recording_policy').select('emergency_enabled').eq('id', true).maybeSingle().then(({ data, error }: any) => {
      if (error) setEmergencyMsg('โหลดสถานะโหมดฉุกเฉินไม่สำเร็จ: ' + error.message)
      else setEmergencyEnabled(Boolean(data?.emergency_enabled))
    })
  }, [sb])
  useEffect(() => {
    let alive = true
    sb.from('p4p_calendar_overrides').select('*').gte('calendar_date', `${calendarYear}-01-01`).lte('calendar_date', `${calendarYear}-12-31`).order('calendar_date')
      .then(({ data, error }: any) => { if (!alive) return; if (error) setCalendarMessage('โหลดปฏิทินไม่สำเร็จ: ' + error.message); else setCalendarRows(data || []) })
    return () => { alive = false }
  }, [sb, calendarYear, calendarVersion])
  const saveCalendarOverride = async () => {
    if (!calendarDate || !calendarDescription.trim()) { setCalendarMessage('กรุณาระบุวันที่และรายละเอียด'); return }
    setCalendarBusy(true); setCalendarMessage('')
    const { error } = await sb.from('p4p_calendar_overrides').upsert({ calendar_date: calendarDate, is_working_day: calendarIsWorkingDay, description: calendarDescription.trim(), updated_at: new Date().toISOString() }, { onConflict: 'calendar_date' })
    setCalendarBusy(false)
    if (error) { setCalendarMessage('บันทึกปฏิทินไม่สำเร็จ: ' + error.message); return }
    setCalendarDescription(''); setCalendarVersion(v => v + 1); setCalendarMessage(calendarIsWorkingDay ? 'เพิ่มวันทำงานพิเศษแล้ว' : 'บันทึกวันหยุดแล้ว')
  }
  const deleteCalendarOverride = async (date: string) => {
    if (!(await appConfirm(`ยืนยันลบการกำหนดพิเศษวันที่ ${date} ? ระบบจะกลับไปใช้วันจันทร์-ศุกร์เป็นวันทำการอัตโนมัติ`))) return
    const { error } = await sb.from('p4p_calendar_overrides').delete().eq('calendar_date', date)
    setCalendarMessage(error ? 'ลบรายการไม่สำเร็จ: ' + error.message : 'ลบรายการกำหนดพิเศษแล้ว')
    if (!error) setCalendarVersion(v => v + 1)
  }
  const toggleEmergency = async () => {
    const next = !emergencyEnabled
    if (!(await appConfirm(next ? 'ยืนยันเปิดโหมดฉุกเฉิน? ผู้ใช้จะสามารถบันทึกกิจกรรมย้อนหลังได้แม้พ้นวันที่ 5 ของเดือนถัดไป' : 'ยืนยันปิดโหมดฉุกเฉิน? ระบบจะกลับไปใช้กำหนดปิดรับย้อนหลังวันที่ 5 ของเดือนถัดไปทันที'))) return
    setEmergencyBusy(true); setEmergencyMsg('')
    const { error } = await sb.from('p4p_recording_policy').update({ emergency_enabled: next, updated_at: new Date().toISOString() }).eq('id', true)
    setEmergencyBusy(false)
    if (error) { setEmergencyMsg('เปลี่ยนสถานะไม่สำเร็จ: ' + error.message); return }
    setEmergencyEnabled(next)
    setEmergencyMsg(next ? 'เปิดโหมดฉุกเฉินแล้ว' : 'ปิดโหมดฉุกเฉินแล้ว ระบบกลับสู่กำหนดปกติ')
  }
  const saveG = async () => {
    setGMsg('')
    for (const [k, l] of GLOBAL_SETTINGS) {
      const v = Number(g[k]); const ok = k === 'cap_shift_points' ? v > 0 && v <= 90 : k === 'cap_day_points' ? v > 0 && v <= 180 : v > 0 && v <= 10
      if (!(String(g[k] ?? '').trim() !== '' && ok)) { setGMsg(`ค่า "${l}" ไม่ถูกต้อง`); return }
    }
    if (!(await appConfirm('การเปลี่ยนค่าเหล่านี้มีผลกับการคำนวณแต้มของทุกหน่วยงานและทุกเดือน รวมรายการที่รับรองแล้วด้วย ยืนยันบันทึก?'))) return
    const res = await Promise.all(GLOBAL_SETTINGS.map(([k]) => sb.from('app_settings').update({ value: Number(g[k]) }).eq('key', k)))
    const bad = res.find((r: any) => r.error)
    setGMsg(bad ? 'บันทึกไม่สำเร็จ: ' + bad.error.message : 'บันทึกแล้ว')
  }

  const gField = ([k, l, h]: [string, string, string]) => <label key={k} className="field-label block">{l}
    <input className="inp mt-1" inputMode="decimal" value={g[k] ?? ''} onChange={e => setG({ ...g, [k]: e.target.value })} />{h && <span className="field-hint block">{h}</span>}</label>
  return <div className="grid xl:grid-cols-2 gap-4 items-start">
    <div className="card space-y-3 xl:col-span-2">
      <div><h2 className="text-lg font-bold">ปฏิทินวันทำการ</h2><p className="text-sm text-stone-600">ระบบนับวันจันทร์–ศุกร์เป็นวันทำการอัตโนมัติ และใช้รายการนี้กำหนดวันหยุดราชการ/วันหยุดพิเศษ หรือวันทำงานพิเศษของโรงพยาบาล จำนวนวันทำการในรายงานจะไม่เกินปฏิทิน แต่ไม่ตัดกิจกรรมหรือคะแนน</p></div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
        <label className="field-label">ปี พ.ศ.<select className="inp mt-1" value={calendarYear} onChange={e => setCalendarYear(e.target.value)}>{Array.from({ length: 11 }, (_, i) => new Date().getFullYear() - 5 + i).map(y => <option key={y} value={String(y)}>{y + 543}</option>)}</select></label>
        <label className="field-label">วันที่<input className="inp mt-1" type="date" value={calendarDate} onChange={e => setCalendarDate(e.target.value)} /></label>
        <label className="field-label">รายละเอียด<input className="inp mt-1" value={calendarDescription} onChange={e => setCalendarDescription(e.target.value)} placeholder="เช่น วันหยุดราชการ / วันทำงานชดเชย" /></label>
        <div className="space-y-2"><select className="inp" value={calendarIsWorkingDay ? 'work' : 'holiday'} onChange={e => setCalendarIsWorkingDay(e.target.value === 'work')}><option value="holiday">กำหนดเป็นวันหยุด</option><option value="work">กำหนดเป็นวันทำงานพิเศษ</option></select><button type="button" className="btn w-full" disabled={calendarBusy} onClick={saveCalendarOverride}>{calendarBusy ? 'กำลังบันทึก…' : 'บันทึกปฏิทิน'}</button></div>
      </div>
      <p className="text-sm font-semibold">รายการกำหนดพิเศษ ปี พ.ศ. {Number(calendarYear) + 543}</p>
      <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><th>วันที่</th><th>ประเภท</th><th>รายละเอียด</th><th>จัดการ</th></tr></thead><tbody>
        {calendarRows.map((r: any) => <tr key={r.calendar_date}><td className="whitespace-nowrap">{new Date(r.calendar_date + 'T00:00:00').toLocaleDateString('th-TH')}</td><td>{r.is_working_day ? 'วันทำงานพิเศษ' : 'วันหยุด'}</td><td>{r.description}</td><td><button type="button" className="btn sec !py-1" onClick={() => deleteCalendarOverride(r.calendar_date)}>ลบ</button></td></tr>)}
        {!calendarRows.length && <tr><td colSpan={4} className="py-4 text-center text-stone-500">ยังไม่มีรายการกำหนดพิเศษ</td></tr>}
      </tbody></table></div>
      {calendarMessage && <p role="status" className="text-sm text-teal-800">{calendarMessage}</p>}
    </div>
    <div className="card space-y-3 xl:col-span-2">
      <div><h2 className="text-lg font-bold">กำหนดเวลาบันทึกกิจกรรมย้อนหลัง</h2><p className="text-sm text-stone-600">ระบบเปิดให้บันทึกย้อนหลังของเดือนก่อนหน้าได้ถึงวันที่ 5 ของเดือนปัจจุบันโดยอัตโนมัติ และปิดตั้งแต่วันที่ 6 เป็นต้นไป</p></div>
      <div className={`rounded-lg border p-3 text-sm ${emergencyEnabled ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-teal-200 bg-teal-50 text-teal-900'}`}>
        <div className="font-semibold">{emergencyEnabled ? 'โหมดฉุกเฉิน: เปิดใช้งาน' : 'โหมดฉุกเฉิน: ปิดใช้งาน'}</div>
        <p className="mt-1">{emergencyEnabled ? 'อนุญาตให้ผู้ใช้ทุกคนบันทึกย้อนหลังได้แม้พ้นกำหนดปกติ จนกว่าแอดมินจะปิดโหมดนี้' : 'ระบบบังคับใช้วันปิดรับย้อนหลังอัตโนมัติ ไม่มีการขยายเวลาโดยอัตโนมัติ'}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={emergencyEnabled ? 'btn sec' : 'btn'} disabled={emergencyBusy} onClick={toggleEmergency}>{emergencyBusy ? 'กำลังบันทึก...' : emergencyEnabled ? 'ปิดโหมดฉุกเฉิน' : 'เปิดโหมดฉุกเฉิน'}</button>
        {emergencyMsg && <span role="status" className="text-sm">{emergencyMsg}</span>}
      </div>
      <p className="text-xs text-stone-500">การเปิดโหมดฉุกเฉินมีผลทันทีต่อการบันทึกใหม่และการแก้ไขวันที่กิจกรรม ส่วนการอนุมัติรายการเดิมยังทำได้ตามขั้นตอนปกติ</p>
    </div>
    <div className="card space-y-3">
      <div><h2 className="text-lg font-bold">ตั้งค่าทั้งระบบ</h2><p className="text-sm text-stone-600">ใช้กับทุกหน่วยงานและทุกเดือน</p></div>
      <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">แต้มคำนวณสดจากค่าเหล่านี้ การแก้ตัวคูณมีผลกับแต้มของเดือนที่ผ่านมาและรายการที่รับรองแล้วด้วย ควรแก้เมื่อไม่มีการจ่ายเงินค้างอยู่</p>
      {GLOBAL_SETTINGS.map(gField)}
      <div className="flex items-center gap-3"><button className="btn" onClick={saveG}>บันทึกการตั้งค่า</button>{gMsg && <span role="status" className="text-sm text-teal-900">{gMsg}</span>}</div>
    </div>
    <PayGroupsCard sb={sb} />
  </div>
}

// กลุ่มวิชาชีพและยอดค่าตอบแทน (ตารางที่ 1 / 1ก / 1ข ของหลักเกณฑ์) + จับคู่ตำแหน่งกับกลุ่ม
function PayGroupsCard({ sb }: any) {
  const [gs, setGs] = useState<any[]>([]); const [pos, setPos] = useState<any[]>([]); const [msg, setMsg] = useState('')
  const [editing, setEditing] = useState<any>(null)
  const [draft, setDraft] = useState<any>(null)
  const [busy, setBusy] = useState(false)
  const load = () => { sb.from('pay_groups').select('*').order('id').then((r: any) => setGs(r.data || [])); sb.from('positions').select('name,pay_group,grp,rate,guarantee').order('pay_group').then((r: any) => setPos(r.data || [])) }
  useEffect(load, [])
  const fields: [string, string][] = [['rate', 'แต้ม/นาที'], ['guarantee', 'แต้มประกัน'], ['cap_mult', 'เพดาน (เท่า)'], ['full_amount', 'ยอดจัดสรรต่อคน (บาท)'], ['reserve_pct', 'เงินกันเฉลี่ยคืน %']]
  const save = async () => {
    if (!editing || !draft) return
    const body: any = {}
    for (const [k, label] of fields) {
      const v = Number(draft[k])
      if (!(v > 0)) { setMsg(`กลุ่ม ${editing.id}: ค่า "${label}" ต้องมากกว่า 0`); return }
      body[k] = v
    }
    if (Number(draft.reserve_pct) > 100) { setMsg('เงินกันเฉลี่ยคืนต้องไม่เกิน 100%'); return }
    if (Number(draft.cap_mult) > 10) { setMsg('เพดานคะแนนต้องไม่เกิน 10 เท่า'); return }
    setBusy(true); setMsg('')
    if (editing.id === 1) body.fixed_pay = truncateMoney2(Number(draft.full_amount) * 0.97 * 0.77)
    const { error } = await sb.from('pay_groups').update(body).eq('id', editing.id)
    if (error) { setBusy(false); setMsg('บันทึกไม่สำเร็จ: ' + error.message); return }
    const { error: rateError } = await sb.from('positions').update({ rate: Number(draft.rate) }).eq('pay_group', editing.id)
    setBusy(false)
    if (rateError) { setMsg('บันทึกกลุ่มแล้ว แต่ปรับอัตราตำแหน่งไม่สำเร็จ: ' + rateError.message); load(); return }
    setMsg(`บันทึกกลุ่ม ${editing.id} และซิงก์อัตราตำแหน่งแล้ว`); setEditing(null); setDraft(null); load()
  }
  const openEdit = (g: any, row: any) => { setEditing({ ...g, row }); setDraft({ ...g }) }
  const setPosLine = async (name: string, grp: string) => { const { error } = await sb.from('positions').update({ grp }).eq('name', name); setMsg(error ? 'บันทึกไม่สำเร็จ: ' + error.message : `กำหนดชุดกิจกรรมของ "${name}" เป็น ${grp} แล้ว`); load() }
  const setPosGroup = async (name: string, id: number) => {
    const target = gs.find((g: any) => Number(g.id) === Number(id))
    if (!target) { setMsg('ไม่พบข้อมูลกลุ่มค่าตอบแทน'); return }
    const { error } = await sb.from('positions').update({ pay_group: id, rate: Number(target.rate) }).eq('name', name)
    setMsg(error ? 'บันทึกไม่สำเร็จ: ' + error.message : `ย้าย "${name}" ไปกลุ่ม ${id} และซิงก์อัตราแล้ว`)
    load()
  }
  const groupOneRows = [
    { label: 'พยาบาลวิชาชีพ หัวหน้ากลุ่มงาน', guarantee: 1200, key: 'leader', roleGuarantee: 240 },
    { label: 'พยาบาลวิชาชีพหัวหน้างาน', guarantee: 1200, key: 'supervisor', roleGuarantee: 120 },
    { label: 'พยาบาลวิชาชีพ ผู้ปฏิบัติ', guarantee: 1200, key: 'staff', roleGuarantee: 0 },
  ]
  const minimumPay = (g: any) => fixedInsurancePayForGroup(g.id)
  const thresholdPay = (g: any) => truncateMoney2(Number(g.full_amount || 0) * 0.97)
  return <div className="card xl:col-span-2 space-y-3">
    <div><h2 className="text-lg font-bold">กลุ่มวิชาชีพและยอดค่าตอบแทน</h2><p className="text-sm text-stone-600">เงินจ่ายขั้นต่ำเมื่อคะแนนต่ำกว่าแต้มประกัน: กลุ่ม 1 = 2,228 บาท · กลุ่ม 2 = 1,782 บาท · กลุ่ม 3 = 891 บาท · กลุ่ม 4–5 = 446 บาท</p></div>
    <div className="overflow-x-auto"><table className="w-full"><thead><tr><th>กลุ่มวิชาชีพ / ประเภทบุคลากร</th>{fields.map(([, l]) => <th key={l}>{l}</th>)}<th>เงินจ่ายขั้นต่ำ (บาท)</th><th>แต้มการันตี</th><th>จัดการ</th></tr></thead>
      <tbody>{gs.map(g => {
        const rows = g.id === 1 ? groupOneRows : [{ label: g.name, guarantee: Number(g.guarantee), key: 'group' }]
        return rows.map((row) => <tr key={`${g.id}-${row.key}`}>
          <td className="min-w-[16rem]"><b>{row.label}</b>{g.id === 1 && <div className="text-xs text-stone-500">กลุ่ม 1 พยาบาลวิชาชีพ</div>}</td>
          <td>{nf(g.rate, 3)}</td>
          <td>{nf(row.guarantee, 0)}</td>
          <td>{nf(g.cap_mult, 2)}</td>
          <td>{nf(g.full_amount)}</td>
          <td>{nf(g.reserve_pct, 0)}%</td>
          <td className="font-semibold whitespace-nowrap">{nf(minimumPay(g))}</td>
          <td>{nf(row.roleGuarantee || 0, 0)}</td>
          <td><button className="btn sec" onClick={() => openEdit(g, row)}>แก้ไข</button></td>
        </tr>)
      })}</tbody></table></div>
    {msg && <p role="status" className="text-sm text-teal-900">{msg}</p>}
    {editing && draft && <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-3 sm:p-6" role="dialog" aria-modal="true" aria-labelledby="pay-group-edit-title">
      <div className="w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl space-y-4">
        <div className="flex items-start gap-3"><div className="flex-1"><h3 id="pay-group-edit-title" className="text-lg font-bold">แก้ไขรายละเอียดค่าตอบแทน</h3><p className="text-sm text-stone-600">{editing.row.label}</p></div><button type="button" className="btn sec" onClick={() => { setEditing(null); setDraft(null) }}>ปิด</button></div>
        <div className="rounded-xl bg-stone-50 p-3 text-sm"><div><b>กลุ่มวิชาชีพ:</b> {editing.name}</div><div><b>แต้มประกันของแถวนี้:</b> {nf(editing.row.guarantee, 0)} แต้ม</div><div><b>แต้มการันตีตามบทบาท:</b> {nf(editing.row.roleGuarantee || 0, 0)} แต้ม</div><div><b>แต้มการันตีตามบทบาท:</b> {nf(editing.row.roleGuarantee || 0, 0)} แต้ม</div><div><b>เงินจ่ายขั้นต่ำ:</b> {nf(minimumPay(draft))} บาท</div><div><b>เงินเมื่อถึงแต้มประกัน (97%):</b> {nf(thresholdPay(draft))} บาท</div><p className="mt-1 text-xs text-stone-500">การแก้ไขข้อมูลกลุ่มจะมีผลกับการคำนวณของกลุ่มวิชาชีพนี้</p></div>
        <div className="grid sm:grid-cols-2 gap-3">{fields.map(([k, label]) => <label key={k} className="field-label">{label}<input className="inp mt-1" type="number" min="0.01" step={k === 'rate' ? '0.001' : '0.01'} value={draft[k] ?? ''} onChange={e => setDraft({ ...draft, [k]: e.target.value })} /></label>)}</div>
        <label className="field-label block">เงินจ่ายขั้นต่ำ (บาท)<input className="inp mt-1" type="number" min="0.01" step="0.01" value={minimumPay(draft)} readOnly /><span className="field-hint">กำหนดคงที่ตามกลุ่มวิชาชีพ</span></label>
        <div className="flex justify-end gap-2"><button className="btn sec" disabled={busy} onClick={() => { setEditing(null); setDraft(null) }}>ยกเลิก</button><button className="btn" disabled={busy} onClick={save}>{busy ? 'กำลังบันทึก…' : 'บันทึกการแก้ไข'}</button></div>
      </div>
    </div>}
    <details><summary className="cursor-pointer text-sm font-bold">ตำแหน่ง: กลุ่มวิชาชีพ และชุดกิจกรรมที่บันทึกได้</summary>
      <div className="grid sm:grid-cols-2 gap-2 mt-2">{pos.map(x => <label key={x.name} className="flex items-center gap-2 text-sm"><span className="flex-1">{x.name}</span>
        <select className="inp !w-24" aria-label="กลุ่มวิชาชีพ" value={x.pay_group} onChange={e => setPosGroup(x.name, +e.target.value)}>{gs.map(g => <option key={g.id} value={g.id}>กลุ่ม {g.id}</option>)}</select>
        <select className="inp !w-56" aria-label="ชุดกิจกรรม" value={x.grp} onChange={e => setPosLine(x.name, e.target.value)}>{[...LINE_ORDER, NO_LINE].map(l => <option key={l} value={l}>{LINE_LABEL[l] || l}</option>)}</select></label>)}</div></details>
  </div>
}
function UsersPage({ sb, units }: any) {
  const [rows, setRows] = useState<any[]>([]); const [pu, setPu] = useState<any[]>([]); const [n, setN] = useState(0)
  const [editUser, setEditUser] = useState<any>(null)
  const [editUsername, setEditUsername] = useState('')
  const [editPassword, setEditPassword] = useState('')
  const [editBusy, setEditBusy] = useState(false)
  const [editMessage, setEditMessage] = useState<{ text: string; error?: boolean } | null>(null)
  useEffect(() => {
    sb.from('profiles').select('*').order('full_name').then((r: any) => setRows(r.data || []))
    sb.from('profile_units').select('*').then((r: any) => setPu(r.data || []))
  }, [n])
  const refresh = () => setN(x => x + 1)
  const openEdit = (row: any) => {
    setEditUser(row); setEditUsername(row.username || ''); setEditPassword(''); setEditMessage(null)
  }
  const saveCredentials = async () => {
    const username = editUsername.trim().toLowerCase()
    if (!editUser) return
    if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(username)) {
      setEditMessage({ text: 'ชื่อผู้ใช้ต้องยาว 3–30 ตัว และใช้ a-z, 0-9, จุด, ขีดกลาง หรือขีดล่าง', error: true }); return
    }
    if (editPassword && editPassword.length < 6) {
      setEditMessage({ text: 'รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร', error: true }); return
    }
    if (!(await appConfirm(`ยืนยันแก้ไขบัญชีของ ${editUser.full_name || editUser.username} หรือไม่? ${editPassword ? 'ระบบจะเปลี่ยนรหัสผ่านใหม่ด้วย' : 'ระบบจะเปลี่ยนเฉพาะชื่อผู้ใช้'}`))) return
    setEditBusy(true); setEditMessage(null)
    try {
      const { data, error } = await sb.functions.invoke('p4p-admin-update-user', {
        body: { user_id: editUser.user_id, username, password: editPassword || undefined }
      })
      if (error) {
        let detail = ''
        try { detail = (await error.context?.json?.())?.error || '' } catch { /* ignore */ }
        throw new Error(detail || error.message || 'บันทึกไม่สำเร็จ')
      }
      if (data?.error || !data?.success) throw new Error(data?.error || 'บันทึกไม่สำเร็จ')
      setEditMessage({ text: 'บันทึกข้อมูลบัญชีสำเร็จ' })
      setEditPassword('')
      refresh()
      setTimeout(() => setEditUser(null), 900)
    } catch (e: any) {
      setEditMessage({ text: e?.message || 'เกิดข้อผิดพลาด กรุณาลองใหม่', error: true })
    } finally { setEditBusy(false) }
  }
  const upd = async (id: string, patch: any) => { await sb.from('profiles').update(patch).eq('user_id', id); refresh() }
  const addUnit = async (uid: string, unitId: number) => { if (unitId) { await sb.from('profile_units').upsert({ user_id: uid, unit_id: unitId, approved: true }, { onConflict: 'user_id,unit_id' }); refresh() } }
  const approve = async (uid: string, unitId: number) => { await sb.from('profile_units').update({ approved: true }).eq('user_id', uid).eq('unit_id', unitId); refresh() }
  const remove = async (uid: string, unitId: number) => { await sb.from('profile_units').delete().eq('user_id', uid).eq('unit_id', unitId); refresh() }
  const uname = (id: number) => units.find((u: any) => u.id === id)?.name || id
  const groupOf = (r: any) => units.find((u: any) => u.id === r.unit_id)?.parent_group
  return <div className="card p-0 overflow-x-auto"><table className="w-full"><thead><tr><th>ชื่อ-สกุล</th><th>ตำแหน่ง</th><th>หน่วยงานหลัก</th><th>สิทธิ์</th><th>หน่วยงานที่ดูแลเพิ่ม (หัวหน้างาน)</th></tr></thead>
    <tbody>{rows.map(r => { const mine = pu.filter(x => x.user_id === r.user_id); return <tr key={r.user_id}>
      <td><b>{r.full_name || '(ไม่ระบุ)'}</b>{r.username && <div className="text-xs text-stone-500">{r.username}</div>}<button type="button" className="btn sec mt-2 whitespace-nowrap" onClick={() => openEdit(r)}>แก้ไขบัญชี</button></td><td className="text-xs">{r.position}</td>
      <td><select className="inp" value={r.unit_id ?? ''} onChange={e => upd(r.user_id, { unit_id: +e.target.value || null })}><option value="">-</option>{units.map((u: any) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></td>
      <td><select className="inp" value={r.role} onChange={e => upd(r.user_id, { role: e.target.value })}>{Object.keys(ROLE_TH).map(k => <option key={k} value={k}>{ROLE_TH[k]}</option>)}</select></td>
      <td className="min-w-[16rem]">
        {(r.org_role === 'หัวหน้ากลุ่มงาน' || r.position === 'หัวหน้ากลุ่มงานการพยาบาล') && <p className="text-xs text-teal-800 mb-1">ดูแลทุกหน่วยในกลุ่มงานอัตโนมัติ: {groupOf(r) || r.nursing_group || 'ยังไม่ระบุหน่วยหลัก'}{r.role !== 'group_head' && ' (ตั้งสิทธิ์เป็นหัวหน้ากลุ่มงาน)'}</p>}
        <div className="flex flex-wrap gap-1 mb-1">{mine.map(x => <span key={x.unit_id} className={'px-2 py-0.5 text-xs border ' + (x.approved ? 'bg-emerald-50 border-emerald-300' : 'bg-amber-50 border-amber-400')}>
          {uname(x.unit_id)}{!x.approved && ' · รออนุมัติ'}
          {!x.approved && <button className="ml-1 underline text-teal-800" onClick={() => approve(x.user_id, x.unit_id)}>อนุมัติ</button>}
          <button className="ml-1 text-red-700" aria-label="ลบ" onClick={() => remove(x.user_id, x.unit_id)}>×</button></span>)}</div>
        <select className="inp" value="" onChange={e => addUnit(r.user_id, +e.target.value)}><option value="">+ เพิ่มหน่วยงาน</option>{units.filter((u: any) => u.id !== r.unit_id && !mine.some(x => x.unit_id === u.id)).map((u: any) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
      </td>
      
    </tr> })}</tbody></table>
    {editUser && <div className="fixed inset-0 z-[100] bg-black/40 flex items-center justify-center p-3" onMouseDown={e => { if (e.target === e.currentTarget && !editBusy) setEditUser(null) }}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-5 space-y-4 text-slate-800">
        <div className="flex items-center justify-between"><h3 className="text-lg font-semibold">แก้ไขบัญชีผู้ใช้</h3><button type="button" className="text-2xl leading-none" disabled={editBusy} onClick={() => setEditUser(null)}>×</button></div>
        <div className="text-sm text-slate-600">{editUser.full_name || 'ไม่ระบุชื่อ'} · UID เดิมจะไม่เปลี่ยน</div>
        <label className="block space-y-1"><span className="text-sm font-medium">ชื่อผู้ใช้ใหม่</span><input className="inp w-full" value={editUsername} autoComplete="off" onChange={e => setEditUsername(e.target.value)} placeholder="ชื่อผู้ใช้สำหรับเข้าสู่ระบบ" /></label>
        <label className="block space-y-1"><span className="text-sm font-medium">รหัสผ่านใหม่</span><input className="inp w-full" type="password" value={editPassword} autoComplete="new-password" onChange={e => setEditPassword(e.target.value)} placeholder="เว้นว่างหากไม่ต้องการเปลี่ยนรหัสผ่าน" /></label>
        <p className="text-xs text-slate-500">ไม่ต้องกรอกรหัสผ่านเดิม หากเปลี่ยนรหัสผ่านจะใช้รหัสผ่านใหม่ทันที (อย่างน้อย 6 ตัวอักษร)</p>
        {editMessage && <p className={'text-sm ' + (editMessage.error ? 'text-red-700' : 'text-emerald-700')}>{editMessage.text}</p>}
        <div className="flex justify-end gap-2"><button type="button" className="btn sec" disabled={editBusy} onClick={() => setEditUser(null)}>ยกเลิก</button><button type="button" className="btn" disabled={editBusy} onClick={saveCredentials}>{editBusy ? 'กำลังบันทึก…' : 'บันทึกการแก้ไข'}</button></div>
      </div>
    </div>}
  </div>
}
