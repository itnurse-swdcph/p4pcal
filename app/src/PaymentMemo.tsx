import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Clock3, FilePlus2, Printer, Save, X } from 'lucide-react'
import { MEMO_PREFIXES } from './data/memoPrefixes'

const thaiMonths = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม']
const thaiDigits = ['ศูนย์', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า']
function thaiInteger(value: number): string {
  if (value === 0) return 'ศูนย์'
  if (value >= 1_000_000) return thaiInteger(Math.floor(value / 1_000_000)) + 'ล้าน' + (value % 1_000_000 ? thaiInteger(value % 1_000_000) : '')
  const units = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน']
  const s = String(Math.floor(value)); let out = ''
  for (let i = 0; i < s.length; i++) {
    const n = Number(s[i]); const pos = s.length - i - 1
    if (!n) continue
    if (pos === 1 && n === 1) out += 'สิบ'
    else if (pos === 1 && n === 2) out += 'ยี่สิบ'
    else if (pos === 0 && n === 1 && s.length > 1) out += 'เอ็ด'
    else out += thaiDigits[n] + units[pos]
  }
  return out
}
function moneyText(value: number) {
  const amount = Math.max(0, Number(value) || 0)
  let baht = Math.floor(amount); let satang = Math.round((amount - baht) * 100)
  if (satang === 100) { baht += 1; satang = 0 }
  return `${baht ? thaiInteger(baht) + 'บาท' : ''}${satang ? thaiInteger(satang) + 'สตางค์' : baht ? 'ถ้วน' : 'ศูนย์บาทถ้วน'}`
}
const monthLabel = (month: string) => { const [y, m] = month.split('-').map(Number); return `${thaiMonths[(m || 1) - 1]} พ.ศ. ${(y || 0) + 543}` }
const dateThai = (value: string) => { if (!value) return '................................'; const [y, m, d] = value.split('-').map(Number); return `${d} ${thaiMonths[m - 1]} ${y + 543}` }
const toThaiDigits = (value: any) => String(value ?? '').replace(/[0-9]/g, d => '๐๑๒๓๔๕๖๗๘๙'[Number(d)])
const thaiWordSegmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('th', { granularity: 'word' }) : null
const thaiHospitalFullName = 'โรงพยาบาลสมเด็จพระยุพราชสว่างแดนดิน'
const thaiProtectedWords = [thaiHospitalFullName, 'ผลการปฏิบัติงาน', 'กลุ่มการพยาบาล', 'งานการพยาบาล', 'โรงพยาบาล', 'ผู้อำนวยการ', 'พระยุพราช', 'การพยาบาล', 'ค่าตอบแทน', 'กลุ่มงาน', 'เบิกจ่าย', 'ผู้ป่วย', 'สงฆ์อาพาธ', 'อายุรกรรม']
const thaiProtectedSet = new Set(thaiProtectedWords)
const thaiProtectedPattern = new RegExp(`(${thaiProtectedWords.join('|')})`, 'gu')
function ThaiText({ text: rawText }: { text: string }) {
  const text = toThaiDigits(rawText)
  const renderSegment = (segment: string, key: string) => thaiWordSegmenter ? <>{Array.from(thaiWordSegmenter.segment(segment)).map((part, index) => part.isWordLike
    ? <Fragment key={`${key}-${index}`}><span className="memo-word">{part.segment}</span><wbr /></Fragment>
    : <Fragment key={`${key}-${index}`}>{part.segment}</Fragment>)}</> : <span>{segment}</span>
  return <>{text.split(thaiProtectedPattern).map((segment, index) => segment === thaiHospitalFullName
    ? <Fragment key={index}><span className="memo-word">โรงพยาบาล</span><wbr /><span className="memo-word">สมเด็จพระยุพราช</span><wbr /><span className="memo-word">สว่างแดนดิน</span><wbr /></Fragment>
    : thaiProtectedSet.has(segment)
      ? <Fragment key={index}><span className="memo-word">{segment}</span><wbr /></Fragment>
    : <Fragment key={index}>{renderSegment(segment, String(index))}</Fragment>)}</>
}
// บีบข้อความให้พอดีหนึ่งบรรทัด (กรณีชื่อหน่วยงานยาว): ไม่ลดขนาดตัวอักษร บีบเฉพาะความกว้าง
// ใช้ข้อความล้วนไม่ใส่ <wbr> เพราะ <wbr> เปิดช่องตัดบรรทัดได้แม้ตั้ง nowrap
function FitLine({ text, thaiDigits = true }: { text: string; thaiDigits?: boolean }) {
  const wrapRef = useRef<HTMLSpanElement>(null)
  const innerRef = useRef<HTMLSpanElement>(null)
  const fit = useCallback(() => {
    const wrap = wrapRef.current; const inner = innerRef.current
    if (!wrap || !inner) return
    inner.style.transform = ''
    const avail = wrap.clientWidth; const natural = inner.getBoundingClientRect().width
    if (!avail || !natural || natural <= avail) return
    inner.style.transformOrigin = 'left center'
    inner.style.transform = `scaleX(${(avail / natural).toFixed(4)})`
  }, [])
  useLayoutEffect(() => { fit() }, [text, fit])
  useEffect(() => {
    const again = () => fit()
    void (document as any).fonts?.ready?.then(again)
    window.addEventListener('resize', again); window.addEventListener('beforeprint', again)
    return () => { window.removeEventListener('resize', again); window.removeEventListener('beforeprint', again) }
  }, [fit])
  return <span ref={wrapRef} className="memo-fit-wrap"><span ref={innerRef} className="memo-fit-inner">{thaiDigits ? toThaiDigits(text) : text}</span></span>
}
// บรรทัดที่ผู้ใช้ตัดเองและยาวอย่างน้อยเท่านี้จะจัดให้ชิดขอบขวา (บรรทัดสั้นมากจะไม่ถ่างตัวอักษร)
const BODY_JUSTIFY_MIN_CHARS = 45
const officeUnitName = (value: string, prefix: 'งาน' | 'กลุ่มงาน') => {
  const name = String(value || '').trim().replace(/^(?:(?:กลุ่มงาน|งาน)\s*)+/u, '').trim()
  return name ? `${prefix}${name}` : ''
}
const fixedSigners = {
  authorName: '', authorPosition: '', authorRole: '', groupHeadName: '', groupHeadPosition: '', groupHeadRole: '', committeeName: '', committeePosition: '', committeeRole: '',
  directorName: 'นายสิทธิพงษ์ ดำรงค์พิวัฒน์', directorPosition: 'นายแพทย์ชำนาญการพิเศษ',directorRole: 'ประธานคณะกรรมการตรวจสอบค่าคะแนนผลการปฏิบัติงาน',
  deputyName: 'นางสาววิยะดา สุวรรณเพชร', deputyPosition: 'นักวิชาการเงินและบัญชีปฏิบัติการ',
  adminName: 'นายจักร์พงษ์ ศุภษร', adminPosition: 'นักจัดการงานทั่วไปชำนาญการพิเศษ',
  approverName: 'นายพันธ์นพ ควรดำรงธรรม', approverPosition: 'ผู้อำนวยการโรงพยาบาลสมเด็จพระยุพราชสว่างแดนดิน',
}
export default function PaymentMemo({ sb, groupName = '', unitName = '', month, amount = 0, profile, loadHistoryExternal, loadSignersExternal, saveExternal }: any) {
  const [open, setOpen] = useState(false)
  const [history, setHistory] = useState<any[]>([])
  const [busy, setBusy] = useState(false)
  const [initializing, setInitializing] = useState(false)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [error, setError] = useState('')
  const [form, setForm] = useState<any>(null)
  const [amountTextTouched, setAmountTextTouched] = useState(false)
  const prefixName = unitName || groupName
  const prefixData = useMemo(() => MEMO_PREFIXES.find(x => x.name === prefixName) || MEMO_PREFIXES.find(x => x.name === groupName), [prefixName, groupName])
  const loadHistory = async () => {
    setHistoryLoading(true)
    try {
      if (loadHistoryExternal) setHistory(await loadHistoryExternal() || [])
      else { const { data, error: e } = await sb.from('p4p_payment_memos').select('*').eq('group_name', groupName).eq('month', `${month}-01`).order('updated_at', { ascending: false }); if (e) setError(e.message); else setHistory(data || []) }
    } finally { setHistoryLoading(false) }
  }
  useEffect(() => { if (open) loadHistory() }, [open, groupName, month])
  const signerName = (d: any) => d?.full_name || `${d?.prefix || ''}${d?.first_name || ''} ${d?.last_name || ''}`.trim()
  const loadSignerDefaults = async () => {
    let data: any[] | null = null
    if (loadSignersExternal) data = await loadSignersExternal()
    else { const result = await sb.from('staff_directory')
      .select('prefix,first_name,last_name,position,org_role,unit_name,extra_unit_names,nursing_group,extra_nursing_group_names')
      .eq('active', true)
      .or('org_role.ilike.%หัวหน้างาน%,org_role.ilike.%หัวหน้ากลุ่มงาน%,org_role.ilike.%หัวหน้าพยาบาล%,org_role.ilike.%ภารกิจด้านการพยาบาล%')
      if (result.error) throw result.error
      data = result.data }
    const people = data || []
    const includesName = (value: any, expected: string) => String(value || '').split(/[,;|]/).some(name => name.trim() === expected)
    const unitHead = unitName
      ? people.find((d: any) => String(d.org_role || '').includes('หัวหน้างาน') && (String(d.unit_name || '').trim() === unitName || includesName(d.extra_unit_names, unitName)))
      : null
    const groupHead = people.find((d: any) => String(d.org_role || '').includes('หัวหน้ากลุ่มงาน') && (String(d.nursing_group || '').trim() === groupName || includesName(d.extra_nursing_group_names, groupName)))
    // หากมีหัวหน้างานและหัวหน้ากลุ่มงานครบ ให้ลงชื่อซ้าย-ขวาตามลำดับ
    // หากขาดตำแหน่งใดตำแหน่งหนึ่ง ให้แสดงผู้ลงนามเพียงคนเดียวทางฝั่งขวา
    const groupRole = String(groupName || '').normalize('NFC').replace(/\\s+/g, '').includes('ผู้คลอด') ? 'รักษาการหัวหน้ากลุ่มงานการพยาบาลผู้คลอด' : `หัวหน้า${/^กลุ่มการ/u.test(String(groupName || '').trim()) ? String(groupName).trim() : officeUnitName(groupName, 'กลุ่มงาน')}`
    const unitRole = `หัวหน้า${officeUnitName(unitName, 'งาน')}`
    const singleUnitSigner = !!unitName && !(unitHead && groupHead)
    const soleSigner = unitHead || groupHead
    const chiefs = people.filter((d: any) => /หัวหน้าพยาบาล|หัวหน้าภารกิจด้านการพยาบาล/.test(String(d.org_role || '')))
    const committee = chiefs.find((d: any) => /รักษาการ/.test(String(d.org_role || ''))) || chiefs.find((d: any) => !/รักษาการ/.test(String(d.org_role || '')))
    return {
      singleSigner: singleUnitSigner,
      authorName: unitName ? (singleUnitSigner ? '' : signerName(unitHead)) : signerName(groupHead),
      authorPosition: unitName ? (singleUnitSigner ? '' : (unitHead?.position || '')) : (groupHead?.position || ''),
      authorRole: unitName ? unitRole : groupRole,
      groupHeadName: unitName ? (singleUnitSigner ? signerName(soleSigner) : signerName(groupHead)) : '',
      groupHeadPosition: unitName ? (singleUnitSigner ? (soleSigner?.position || '') : (groupHead?.position || '')) : '',
      groupHeadRole: unitName ? (singleUnitSigner ? (soleSigner === unitHead && !String(groupName || '').normalize('NFC').replace(/\\s+/g, '').includes('ผู้คลอด') ? unitRole : groupRole) : groupRole) : '',
      committeeName: signerName(committee), committeePosition: committee?.position || '',
    }
  }
  const newMemo = async () => {
    const n = Number(amount || 0)
    setInitializing(true); setForm(null); setError('')
    try {
      const signers = await loadSignerDefaults()
      const initialWork = unitName || profile?.staff_group || ''
      const initialGroup = groupName || profile?.nursing_group || ''
      const normalizedUnit = String(unitName || '').normalize('NFC').replace(/[\s　]+/g, '').trim()
      const normalizedGroup = String(groupName || '').normalize('NFC').replace(/[\s　]+/g, '').trim()
      const centerMemo = normalizedUnit.includes('ศูนย์เครื่องมือแพทย์')
      const nursingGroupMemo = (!normalizedUnit || isNursingGroupUnitName(normalizedUnit)) && (normalizedGroup === 'กลุ่มการพยาบาล' || normalizedGroup === 'กลุ่มงานการพยาบาล' || normalizedGroup.includes('ภารกิจด้านการพยาบาล'))
      const initialBodyOffice = centerMemo ? 'ศูนย์เครื่องมือแพทย์' : nursingGroupMemo ? 'กลุ่มการพยาบาล' : unitName
        ? [officeUnitName(initialWork, 'งาน'), officeUnitName(initialGroup, 'กลุ่มงาน')].filter(Boolean).join(' ')
        : officeUnitName(initialGroup, 'กลุ่มงาน')
      const initialBodyText = [`ด้วย${initialBodyOffice || '................................'} ภารกิจด้านการพยาบาล โรงพยาบาลสมเด็จพระยุพราชสว่างแดนดิน มีความประสงค์จะขออนุมัติเบิกจ่ายเงินค่าตอบแทนตามผลการปฏิบัติงาน ตามหลักเกณฑ์ วิธีการ และเงื่อนไขการจ่ายเงินค่าตอบแทนตามผลการปฏิบัติงานของเจ้าหน้าที่ที่ปฏิบัติงานให้กับหน่วยบริการในสังกัดกระทรวงสาธารณสุข`,`ประจำเดือน ${monthLabel(month)} จำนวนเงิน ${n.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} บาท (${moneyText(n)}) ตามรายละเอียดที่แนบมาพร้อมนี้`].join(' ')
      const actingSigner = { name: 'นางสาวมัณฑนา เพชรคำ', position: 'พยาบาลวิชาชีพชำนาญการพิเศษ' }
      const researchGroupMemo = !normalizedUnit && normalizedGroup.includes('วิจัยและพัฒนาการพยาบาล')
      const actingSignerFields = centerMemo
        ? { singleSigner: true, authorName: '', authorPosition: '', authorRole: '', groupHeadName: actingSigner.name, groupHeadPosition: actingSigner.position, groupHeadRole: 'หัวหน้าศูนย์เครื่องมือแพทย์' }
        : researchGroupMemo
          ? { authorName: actingSigner.name, authorPosition: actingSigner.position, authorRole: 'หัวหน้ากลุ่มงานวิจัยและพัฒนาการพยาบาล' }
        : nursingGroupMemo
          ? { singleSigner: true, authorName: actingSigner.name, authorPosition: actingSigner.position, authorRole: '', groupHeadName: actingSigner.name, groupHeadPosition: actingSigner.position, groupHeadRole: '' }
          : {}
      setForm({ docNo: prefixData?.prefix || '', date: '', phone: centerMemo ? '1114' : nursingGroupMemo ? '1201' : prefixData?.phone || '', work: initialWork, group: initialGroup, monthText: monthLabel(month), amount: String(n.toFixed(2)), amountText: moneyText(n), bodyText: initialBodyText, ...fixedSigners, ...signers, ...actingSignerFields, committeeName: 'นางสาวมัณฑนา เพชรคำ', committeePosition: 'พยาบาลวิชาชีพชำนาญการพิเศษ', committeeRole: 'รักษาการหัวหน้าภารกิจด้านการพยาบาล' })
      setAmountTextTouched(false)
    } catch (e: any) {
      setError(`โหลดข้อมูลผู้ลงนามไม่สำเร็จ: ${e?.message || 'กรุณาลองใหม่'}`)
    } finally { setInitializing(false) }
  }
  const field = (key: string, value: any) => setForm((v: any) => ({ ...v, [key]: value }))
  const openHistory = (row: any) => {
    const payload = { ...(row.payload || {}) }
    if (isMedicalEquipmentCenter) {
      payload.phone = '1114'
      payload.singleSigner = true
      payload.authorName = ''; payload.authorPosition = ''; payload.authorRole = ''
      payload.groupHeadName = 'นางสาวมัณฑนา เพชรคำ'
      payload.groupHeadPosition = 'พยาบาลวิชาชีพชำนาญการพิเศษ'
      payload.groupHeadRole = 'หัวหน้าศูนย์เครื่องมือแพทย์'
      payload.bodyText = [`ด้วยศูนย์เครื่องมือแพทย์ ภารกิจด้านการพยาบาล โรงพยาบาลสมเด็จพระยุพราชสว่างแดนดิน มีความประสงค์จะขออนุมัติเบิกจ่ายเงินค่าตอบแทนตามผลการปฏิบัติงาน ตามหลักเกณฑ์ วิธีการ และเงื่อนไขการจ่ายเงินค่าตอบแทนตามผลการปฏิบัติงานของเจ้าหน้าที่ที่ปฏิบัติงานให้กับหน่วยบริการในสังกัดกระทรวงสาธารณสุข`, `ประจำเดือน ${payload.monthText || monthLabel(month)} จำนวนเงิน ${Number(payload.amount || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} บาท (${payload.amountText || moneyText(Number(payload.amount || 0))}) ตามรายละเอียดที่แนบมาพร้อมนี้`].join(' ')
    } else if (isNursingGroup) {
      payload.phone = '1201'
      payload.authorName = 'นางสาวมัณฑนา เพชรคำ'
      payload.authorPosition = 'พยาบาลวิชาชีพชำนาญการพิเศษ'
      payload.authorRole = ''
      payload.singleSigner = true
      payload.groupHeadName = 'นางสาวมัณฑนา เพชรคำ'
      payload.groupHeadPosition = 'พยาบาลวิชาชีพชำนาญการพิเศษ'
      payload.groupHeadRole = ''
      payload.committeeName = 'นางสาวมัณฑนา เพชรคำ'
      payload.committeePosition = 'พยาบาลวิชาชีพชำนาญการพิเศษ'
      payload.committeeRole = 'รักษาการหัวหน้าภารกิจด้านการพยาบาล'
      payload.bodyText = [`ด้วยกลุ่มการพยาบาล ภารกิจด้านการพยาบาล โรงพยาบาลสมเด็จพระยุพราชสว่างแดนดิน มีความประสงค์จะขออนุมัติเบิกจ่ายเงินค่าตอบแทนตามผลการปฏิบัติงาน ตามหลักเกณฑ์ วิธีการ และเงื่อนไขการจ่ายเงินค่าตอบแทนตามผลการปฏิบัติงานของเจ้าหน้าที่ที่ปฏิบัติงานให้กับหน่วยบริการในสังกัดกระทรวงสาธารณสุข`, `ประจำเดือน ${payload.monthText || monthLabel(month)} จำนวนเงิน ${Number(payload.amount || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} บาท (${payload.amountText || moneyText(Number(payload.amount || 0))}) ตามรายละเอียดที่แนบมาพร้อมนี้`].join(' ')
    }
    if (!unitName && String(groupName || '').normalize('NFC').replace(/[\s　]+/g, '').includes('วิจัยและพัฒนาการพยาบาล')) {
      payload.authorName = 'นางสาวมัณฑนา เพชรคำ'
      payload.authorPosition = 'พยาบาลวิชาชีพชำนาญการพิเศษ'
      payload.authorRole = 'หัวหน้ากลุ่มงานวิจัยและพัฒนาการพยาบาล'
    }
    // รองรับบันทึกข้อความเดิม: หากมีผู้ลงนามเพียงคนเดียว ให้ย้ายช่องชื่อไปแสดงฝั่งขวา
    if (unitName && !(payload.authorName && payload.groupHeadName)) {
      payload.singleSigner = true
      if (!payload.groupHeadName && payload.authorName) {
        payload.groupHeadName = payload.authorName
        payload.groupHeadPosition = payload.authorPosition
        payload.groupHeadRole = payload.authorRole
      }
      payload.authorName = ''; payload.authorPosition = ''; payload.authorRole = ''
    }
    setForm({ ...payload, id: row.id }); setAmountTextTouched(true); setError('')
  }
  const save = async () => {
    if (!form) return
    setBusy(true); setError('')
    const payload = Object.fromEntries(Object.entries(form).filter(([key]) => key !== 'id'))
    const data = { group_name: groupName, unit_name: unitName || null, unit_id: profile?.unit_id ?? null, month: `${month}-01`, memo_date: form.date || null, doc_no: form.docNo || null, amount: Number(form.amount || 0), title: 'ขออนุมัติเบิกจ่ายเงินค่าตอบแทนตามผลการปฏิบัติงาน (ฉ.12)', payload }
    const result = saveExternal
      ? await saveExternal({ ...data, id: form.id || null })
      : form.id
        ? await sb.from('p4p_payment_memos').update(data).eq('id', form.id).select('*').single()
        : await sb.from('p4p_payment_memos').insert(data).select('*').single()
    setBusy(false)
    if (result.error) { setError(result.error.message); return }
    setForm({ ...(result.data.payload || {}), id: result.data.id }); await loadHistory()
  }
  // เตรียมหน้าพิมพ์ (ใช้ทั้งปุ่ม "พิมพ์ A4" และ Ctrl+P/เมนูพิมพ์ของเบราว์เซอร์) เพื่อให้งานพิมพ์ตรงกับตัวอย่างเสมอ
  const preparePrint = () => {
    document.getElementById('payment-memo-page-rule')?.remove()
    const pageRule = document.createElement('style')
    pageRule.id = 'payment-memo-page-rule'
    pageRule.textContent = '@page { size: A4 portrait !important; margin: 10mm 15mm 5mm 30mm !important; }'
    document.head.appendChild(pageRule)
    document.body.classList.add('print-payment-memo')
  }
  const cleanupPrint = () => { document.body.classList.remove('print-payment-memo'); document.getElementById('payment-memo-page-rule')?.remove() }
  const print = () => { preparePrint(); window.requestAnimationFrame(() => window.print()) }
  useEffect(() => {
    if (!open) return
    window.addEventListener('beforeprint', preparePrint); window.addEventListener('afterprint', cleanupPrint)
    return () => { window.removeEventListener('beforeprint', preparePrint); window.removeEventListener('afterprint', cleanupPrint); cleanupPrint() }
  }, [open])
  const money = Number(form?.amount || 0)
  const normalizedUnitName = String(unitName || '').normalize('NFC').replace(/[\s　]+/g, '').trim()
  const normalizedGroupName = String(groupName || '').normalize('NFC').replace(/[\s　]+/g, '').trim()
  const isMedicalEquipmentCenter = normalizedUnitName.includes('ศูนย์เครื่องมือแพทย์')
  const isNursingGroup = (!normalizedUnitName || isNursingGroupUnitName(normalizedUnitName)) && (normalizedGroupName === 'กลุ่มการพยาบาล' || normalizedGroupName === 'กลุ่มงานการพยาบาล' || normalizedGroupName.includes('ภารกิจด้านการพยาบาล'))
  const officeName = isMedicalEquipmentCenter
    ? 'ศูนย์เครื่องมือแพทย์ ภารกิจด้านการพยาบาล'
    : isNursingGroup
      ? 'ภารกิจด้านการพยาบาล กลุ่มการพยาบาล'
      : unitName ? officeUnitName(form?.work, 'งาน') : officeUnitName(form?.group, 'กลุ่มงาน')
  const bodyOfficeName = isMedicalEquipmentCenter
    ? 'ศูนย์เครื่องมือแพทย์'
    : isNursingGroup
      ? 'กลุ่มการพยาบาล'
      : unitName
        ? [officeUnitName(form?.work, 'งาน'), officeUnitName(form?.group, 'กลุ่มงาน')].filter(Boolean).join(' ')
        : officeUnitName(form?.group, 'กลุ่มงาน')
  const officialLine = `โรงพยาบาลสมเด็จพระยุพราชสว่างแดนดิน${officeName ? ` ${officeName}` : ''}${form?.phone ? ` โทร. ${form.phone}` : ''}`
  const setAmount = (value: string) => { setForm((old: any) => ({ ...old, amount: value, ...(!amountTextTouched ? { amountText: moneyText(Number(value)) } : {}) })) }
  const defaultBodyText = [`ด้วย${bodyOfficeName || '................................'} ภารกิจด้านการพยาบาล โรงพยาบาลสมเด็จพระยุพราชสว่างแดนดิน มีความประสงค์จะขออนุมัติเบิกจ่ายเงินค่าตอบแทนตามผลการปฏิบัติงาน ตามหลักเกณฑ์ วิธีการ และเงื่อนไขการจ่ายเงินค่าตอบแทนตามผลการปฏิบัติงานของเจ้าหน้าที่ที่ปฏิบัติงานให้กับหน่วยบริการในสังกัดกระทรวงสาธารณสุข`,`ประจำเดือน ${form?.monthText || '................'} จำนวนเงิน ${money.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} บาท (${form?.amountText || moneyText(money)}) ตามรายละเอียดที่แนบมาพร้อมนี้`].join(' ')
  const textInput = (label: string, key: string, placeholder = '') => <label className="memo-field"><span>{label}</span><input value={form?.[key] ?? ''} onChange={e => { if (key === 'amountText') setAmountTextTouched(true); field(key, e.target.value) }} placeholder={placeholder} /></label>
  const signEdit = (label: string, nameKey: string, posKey: string, roleKey?: string) => <div className="memo-signer-fields"><b>{label}</b><div className="grid grid-cols-1 sm:grid-cols-2 gap-2">{textInput('ชื่อ-สกุล', nameKey)}{textInput('ตำแหน่งวิชาชีพ', posKey)}{roleKey && <div className="sm:col-span-2">{textInput('ตำแหน่งบริหาร (บรรทัดต่อจากตำแหน่งวิชาชีพ)', roleKey)}</div>}</div></div>
  return <>
    <button type="button" className="btn sec" onClick={() => { setOpen(true); void newMemo() }}><FilePlus2 size={16} className="inline mr-1 -mt-0.5" />บันทึกข้อความขออนุมัติจ่ายเงิน</button>
    {open && createPortal(<div className="memo-overlay no-print">
      <div className="memo-dialog">
        <header className="memo-head"><div><h2>บันทึกข้อความขออนุมัติจ่ายเงิน</h2><p>แก้ไขข้อมูลได้ และดูตัวอย่างเอกสาร A4 แบบเรียลไทม์</p></div><button className="btn sec" onClick={() => setOpen(false)}><X size={16} />ปิด</button></header>
        <div className="memo-workspace">
          {initializing && <div className="memo-loading-overlay" role="status" aria-live="polite"><span className="memo-loading-spinner" />กำลังโหลดข้อมูลผู้ลงนามและเตรียมเอกสาร กรุณารอสักครู่…</div>}
          <aside className="memo-editor">
            <div className="memo-action-row"><button type="button" className="btn" disabled={initializing} onClick={() => { void newMemo() }}><FilePlus2 size={15} />สร้างฉบับใหม่</button><button type="button" className="btn" disabled={busy} onClick={save}><Save size={15} />{busy ? 'กำลังบันทึก…' : 'บันทึกฉบับนี้'}</button><button type="button" className="btn sec" onClick={print}><Printer size={15} />พิมพ์ A4</button></div>
            {error && <p className="memo-error">{error}</p>}
            <section className="memo-section"><h3>ข้อมูลหนังสือและยอดเงิน</h3><div className="grid grid-cols-2 gap-2">{textInput('เลขที่หนังสือ (Prefix จากไฟล์)', 'docNo')}{textInput('โทรศัพท์', 'phone')}
              <label className="memo-field"><span>วันที่</span><input type="date" value={form?.date || ''} onChange={e => field('date', e.target.value)} /></label>
              {textInput('งาน', 'work')}{textInput('กลุ่มงาน', 'group')}{textInput('ประจำเดือน', 'monthText')}
              <label className="memo-field"><span>จำนวนเงิน (บาท) · จากรายงาน</span><input type="number" min="0" step="0.01" value={form?.amount ?? ''} onChange={e => setAmount(e.target.value)} /></label>
              {textInput('จำนวนเงินตัวอักษร', 'amountText')}
            </div><button type="button" className="memo-link" onClick={() => { setAmount(String(Number(amount || 0).toFixed(2))); setAmountTextTouched(false); field('amountText', moneyText(Number(amount || 0))) }}>ดึงยอดรวมล่าสุดจากรายงาน: {Number(amount || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} บาท</button>
              <label className="memo-field memo-body-editor"><span>เนื้อความในบันทึกข้อความ (แก้ไขและขึ้นบรรทัดใหม่ได้)</span><textarea rows={7} value={form?.bodyText ?? defaultBodyText} onChange={e => field('bodyText', e.target.value)} placeholder="พิมพ์เนื้อความที่ต้องการแสดงในบันทึกข้อความ" /></label></section>
            <section className="memo-section"><h3>ผู้จัดทำและผู้ตรวจสอบ</h3>{unitName ? (form?.singleSigner ? signEdit('ผู้ลงนาม (ลงชื่อฝั่งขวา)', 'groupHeadName', 'groupHeadPosition', 'groupHeadRole') : <>{signEdit('หัวหน้างาน (ลงชื่อฝั่งซ้าย)', 'authorName', 'authorPosition', 'authorRole')}{signEdit('หัวหน้ากลุ่มงาน (ลงชื่อฝั่งขวา)', 'groupHeadName', 'groupHeadPosition', 'groupHeadRole')}</>) : signEdit('หัวหน้ากลุ่มงาน (ผู้เสนอขออนุมัติ · ลงชื่อฝั่งขวา)', 'authorName', 'authorPosition', 'authorRole')}{signEdit('คณะกรรมการตรวจสอบค่าคะแนน', 'committeeName', 'committeePosition', 'committeeRole')}{signEdit('ผู้อำนวยการ · ตรวจสอบและเห็นควรอนุมัติ', 'directorName', 'directorPosition')}{signEdit('รองผู้อำนวยการฝ่ายบริหาร', 'deputyName', 'deputyPosition')}{signEdit('ผู้ตรวจสอบเอกสาร', 'adminName', 'adminPosition')}{signEdit('ผู้อนุมัติ', 'approverName', 'approverPosition')}</section>
            <section className="memo-section"><h3><Clock3 size={15} className="inline mr-1" />ประวัติเอกสารของเดือนนี้</h3>{historyLoading ? <p className="text-xs text-stone-500">กำลังโหลดประวัติเอกสาร…</p> : history.length ? <div className="memo-history">{history.map(row => <button key={row.id} type="button" className={'memo-history-item ' + (form?.id === row.id ? 'selected' : '')} onClick={() => openHistory(row)}><b>{row.doc_no || 'ไม่ระบุเลขที่'}</b><span>{row.memo_date ? dateThai(row.memo_date) : ''} · แก้ไขล่าสุด {row.updated_at ? new Date(row.updated_at).toLocaleString('th-TH') : ''}{Number(row.revision || 1) > 1 ? ` · รุ่น ${row.revision}` : ''}</span><span>{Number(row.amount ?? row.payload?.amount ?? 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} บาท</span></button>)}</div> : <p className="text-xs text-stone-500">ยังไม่มีประวัติที่บันทึกไว้ในเดือนนี้</p>}</section>
          </aside>
          {form && <div className="memo-preview-wrap"><div className="memo-paper" lang="th">
            <div className="memo-letterhead"><img src="/garuda-emblem.png" alt="" className="memo-garuda" /><h1>บันทึกข้อความ</h1></div>
            <div className="memo-line memo-official-line"><b>ส่วนราชการ</b><span className="memo-line-value"><FitLine text={officialLine} thaiDigits /></span></div>
            <div className="memo-number">
              <div className="memo-line"><b>ที่</b><span className="memo-line-value">{toThaiDigits(form.docNo || 'สน 0033.305/................')}</span></div>
              <div className="memo-line"><b>วันที่</b><span className="memo-line-value">{form.date ? toThaiDigits(dateThai(form.date)) : ''}</span></div>
            </div>
            <div className="memo-line memo-subject"><b>เรื่อง</b><span className="memo-line-value"><ThaiText text="ขออนุมัติเบิกจ่ายเงินค่าตอบแทนตามผลการปฏิบัติงาน (ฉ.12)" /></span></div>
            <p className="memo-to"><b>เรียน</b> <ThaiText text="ผู้อำนวยการโรงพยาบาลสมเด็จพระยุพราชสว่างแดนดิน" /></p>
            <div className="memo-body">{String(toThaiDigits(form.bodyText ?? defaultBodyText)).split('\n').map((line: string, i: number, all: string[]) => {
              const boldParts = [toThaiDigits(`${bodyOfficeName || '................................'} ภารกิจด้านการพยาบาล`), toThaiDigits(`ประจำเดือน ${form.monthText || '................'}`), toThaiDigits(`จำนวนเงิน ${money.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} บาท (${form.amountText || moneyText(money)})`)]
              const pieces: string[] = [line]
              boldParts.forEach(bold => {
                for (let p = 0; p < pieces.length; p++) {
                  if (!pieces[p].includes(bold)) continue
                  const split = pieces[p].split(bold)
                  pieces.splice(p, 1, ...split.flatMap((part, n) => n < split.length - 1 ? [part, bold] : [part]))
                  p += split.length - 1
                }
              })
              return <span key={i} className={'memo-body-line' + (i < all.length - 1 && line.trim().length >= BODY_JUSTIFY_MIN_CHARS ? ' memo-body-line-flush' : '')}>{pieces.map((part, j) => boldParts.includes(part) ? <strong key={j}>{part}</strong> : part)}{!line ? '\u00a0' : null}</span>
            })}</div>
            <p className="memo-closing">จึงเรียนมาเพื่อโปรดพิจารณา</p>
            <div className="memo-signers">
              <div>{unitName && !form.singleSigner ? <MemoSign name={form.authorName} position={form.authorPosition} role={form.authorRole} /> : null}</div>
              <div><MemoSign name={unitName ? form.groupHeadName : form.authorName} position={unitName ? form.groupHeadPosition : form.authorPosition} role={unitName ? form.groupHeadRole : form.authorRole} /></div>
            </div>
            <ApprovalBlock heading="เรียน คณะกรรมการตรวจสอบค่าคะแนนผลการปฏิบัติงาน" note="ตรวจสอบความถูกต้องแล้ว เห็นควรพิจารณาอนุมัติ" name={form.committeeName} position={form.committeePosition} role={form.committeeRole} />
            <div className="memo-approval-pair">
              <ApprovalBlock heading="เรียน ผู้อำนวยการโรงพยาบาลสมเด็จพระยุพราชสว่างแดนดิน"note={'ตรวจสอบความถูกต้องตามระเบียบแล้ว\nเห็นควรพิจารณาอนุมัติ'} name={form.directorName} position={form.directorPosition} role={form.directorRole}/>
              <ApprovalBlock heading="เรียน รองผู้อำนวยการฝ่ายบริหาร" note="เพื่อโปรดทราบและเห็นควรพิจารณา" name={form.deputyName} position={form.deputyPosition} />
            </div>
            <ApprovalBlock className="memo-final-approval" heading="เรียน ผู้อำนวยการโรงพยาบาลสมเด็จพระยุพราชสว่างแดนดิน" note="เพื่อโปรดทราบและเห็นควรพิจารณา" name={form.adminName} position={form.adminPosition} aside={<><div className="memo-decision-options"><span><i aria-hidden="true" />อนุมัติ</span><span><i aria-hidden="true" />ไม่อนุมัติ&nbsp;.....</span></div><MemoSign name={form.approverName} position={form.approverPosition} className="memo-approver-sign" fitPosition /></>} />
          </div></div>}
        </div>
      </div>
    </div>, document.body)}
  </>
}
const isNursingGroupUnitName = (v: any) => { const s = String(v || '').normalize('NFC').replace(/[\s　]+/g, '').replace(/^งาน/, '').replace(/^กลุ่มงาน/, 'กลุ่ม'); return s === 'กลุ่มการพยาบาล' }
function MemoSign({ name, position, role = '', className = '', fitPosition = false }: any) { return <div className={`memo-sign ${className}`}><div className="memo-sign-space" aria-hidden="true" /><div>(<ThaiText text={name || '................................................'} />)</div><div>{fitPosition ? <FitLine text={position || 'ตำแหน่ง................................................'} /> : <ThaiText text={position || 'ตำแหน่ง................................................'} />}</div>{role && <div><ThaiText text={role} /></div>}</div> }
function ApprovalBlock({ heading, note, name, position, role = '', aside = null, className = '' }: any) {
  return (
    <section className={"memo-approval " + className}>
      <p className="memo-approval-heading"><ThaiText text={heading} /></p>
      {String(note).split('\n').map((line, index) => (
        <p key={index} className="memo-approval-note">
          {'\u00a0'.repeat(8)}- <ThaiText text={line} />
        </p>
      ))}
      <MemoSign name={name} position={position} role={role} />
      {aside ? <div className="memo-approval-aside-stack">{aside}</div> : null}
    </section>
  )
}
