import { useEffect, useMemo, useState } from 'react'
import { Save, Calculator, RefreshCw, Users } from 'lucide-react'

type StaffRow = { source_row:number; prefix:string|null; first_name:string; last_name:string; position:string; org_role:string|null; unit_name:string|null }
type Entry = { work_days:string; points:string }
const money = (v:any) => Number(v||0).toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2})
export default function ManualP4PEntry({sb,units,unitOptions,defaultUnit,month,setMonth,canChooseUnit=false}:any) {
  const [unitId,setUnitId]=useState<number|null>(defaultUnit?Number(defaultUnit):null)
  const [staff,setStaff]=useState<StaffRow[]>([])
  const [entries,setEntries]=useState<Record<number,Entry>>({})
  const [busy,setBusy]=useState(false)
  const [loading,setLoading]=useState(false)
  const [message,setMessage]=useState('')
  const [result,setResult]=useState<any>(null)
  const unit=useMemo(()=>units.find((x:any)=>Number(x.id)===Number(unitId)),[units,unitId])
  const load=async()=>{
    if(!unitId||!unit?.name)return
    setLoading(true);setMessage('');setResult(null)
    const {data:directory,error:directoryError}=await sb.from('staff_directory')
      .select('source_row,prefix,first_name,last_name,position,org_role,unit_name')
      .eq('active',true).eq('unit_name',unit.name).order('first_name').order('last_name')
    if(directoryError){setMessage('โหลดรายชื่อไม่สำเร็จ: '+directoryError.message);setLoading(false);return}
    const {data:saved,error:savedError}=await sb.from('p4p_manual_monthly_inputs')
      .select('staff_directory_id,work_days,points').eq('unit_id',unitId).eq('month',month+'-01')
    if(savedError){setMessage('โหลดข้อมูลคะแนนไม่สำเร็จ: '+savedError.message);setLoading(false);return}
    const map:Record<number,Entry>={}
    ;(directory||[]).forEach((p:StaffRow)=>{map[p.source_row]={work_days:'0',points:'0'}})
    ;(saved||[]).forEach((r:any)=>{map[Number(r.staff_directory_id)]={work_days:String(r.work_days??0),points:String(r.points??0)}})
    setStaff(directory||[]);setEntries(map);setLoading(false)
  }
  useEffect(()=>{void load()},[unitId,unit?.name,month])
  const change=(id:number,key:keyof Entry,value:string)=>setEntries(old=>({...old,[id]:{...old[id],[key]:value}}))
  const save=async()=>{
    if(!unitId||!staff.length)return
    const rows=staff.map(p=>({month:month+'-01',unit_id:unitId,staff_directory_id:p.source_row,
      work_days:Math.max(0,Number(entries[p.source_row]?.work_days||0)),points:Math.max(0,Number(entries[p.source_row]?.points||0))}))
    if(rows.some(r=>!Number.isFinite(r.work_days)||!Number.isFinite(r.points))){setMessage('กรุณาตรวจสอบจำนวนวันและคะแนนให้เป็นตัวเลข');return}
    setBusy(true);setMessage('')
    const {data:userData}=await sb.auth.getUser()
    const payload=rows.map(r=>({...r,entered_by:userData.user?.id}))
    const {error}=await sb.from('p4p_manual_monthly_inputs').upsert(payload,{onConflict:'month,staff_directory_id'})
    setBusy(false)
    if(error){setMessage('บันทึกไม่สำเร็จ: '+error.message);return}
    setMessage('บันทึกข้อมูลรายเดือนเรียบร้อยแล้ว');await load()
  }
  const calculate=async()=>{
    setBusy(true);setMessage('')
    const {data,error}=await sb.rpc('p4p_calc',{p_month:month+'-01'})
    setBusy(false)
    if(error){setMessage('คำนวณไม่สำเร็จ: '+error.message);return}
    setResult(data)
  }
  return <div className="space-y-4">
    <div className="card space-y-3">
      <div><h2 className="text-lg font-bold">บันทึกคะแนนปฏิบัติงานรายบุคคล</h2><p className="text-sm text-stone-600">กรอกยอดรวมที่หัวหน้าหน่วยงานรับรองแล้ว ระบบจะนำข้อมูลเข้าสูตรคำนวณ P4P เดิม</p></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1"><span className="field-label">เดือนประเมิน</span><input className="inp" type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label>
        <label className="space-y-1"><span className="field-label">หน่วยงาน</span><select className="inp" value={unitId??''} disabled={!canChooseUnit} onChange={e=>setUnitId(e.target.value?Number(e.target.value):null)}><option value="">เลือกหน่วยงาน</option>{unitOptions.map((u:any)=><option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
      </div>
    </div>
    {!unitId?<div className="card text-center text-stone-600">กรุณาเลือกหน่วยงานก่อน</div>:<div className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-bold flex items-center gap-2"><Users size={18}/>รายชื่อบุคลากร</h3><p className="text-xs text-stone-500">แสดงเฉพาะบุคลากรในหน่วยงาน {unit?.name||''} · {staff.length} คน</p></div><button className="btn sec" onClick={()=>void load()} disabled={loading}><RefreshCw size={16} className="inline mr-1"/>โหลดใหม่</button></div>
      {loading?<p className="p-5 text-center">กำลังโหลดรายชื่อ…</p>:<div className="overflow-x-auto rounded-xl border"><table className="w-full text-sm"><thead><tr><th className="p-2 text-left">ลำดับ</th><th className="p-2 text-left min-w-56">ชื่อ–นามสกุล / ตำแหน่ง</th><th className="p-2 text-right min-w-32">วันทำการในเดือน</th><th className="p-2 text-right min-w-36">แต้มปฏิบัติงานรวม</th></tr></thead><tbody>{staff.map((p,i)=><tr key={p.source_row}><td className="p-2">{i+1}</td><td className="p-2"><b>{p.prefix||''}{p.first_name} {p.last_name}</b><div className="text-xs text-stone-500">{p.position}</div></td><td className="p-2"><input className="inp text-right" type="number" min="0" max="31" step="0.5" value={entries[p.source_row]?.work_days??'0'} onChange={e=>change(p.source_row,'work_days',e.target.value)}/></td><td className="p-2"><input className="inp text-right" type="number" min="0" step="0.01" value={entries[p.source_row]?.points??'0'} onChange={e=>change(p.source_row,'points',e.target.value)}/></td></tr>)}</tbody></table></div>}
      <div className="flex flex-wrap justify-end gap-2"><button className="btn sec" onClick={()=>void calculate()} disabled={busy||loading||!staff.length}><Calculator size={16} className="inline mr-1"/>คำนวณตามสูตรเดิม</button><button className="btn" onClick={()=>void save()} disabled={busy||loading||!staff.length}><Save size={16} className="inline mr-1"/>{busy?'กำลังบันทึก…':'บันทึกข้อมูล'}</button></div>
      {message&&<p role="status" className="text-sm text-teal-800">{message}</p>}
    </div>}
    {result&&<div className="card space-y-3"><h3 className="font-bold">ผลคำนวณตามกติกาเดิม</h3><div className="grid grid-cols-2 gap-2 md:grid-cols-4">{(result.groups||[]).map((g:any)=><div className="rounded-xl border p-3" key={g.pay_group}><div className="text-xs text-stone-500">{g.name}</div><div className="text-lg font-bold">{money(g.total??g.activity_part??0)} บาท</div></div>)}</div><div className="overflow-x-auto rounded-xl border"><table className="w-full text-sm"><thead><tr><th className="p-2 text-left">บุคลากร</th><th className="p-2 text-right">วันทำการ</th><th className="p-2 text-right">แต้มปฏิบัติงาน</th><th className="p-2 text-right">แต้มที่นำมาคำนวณ</th><th className="p-2 text-right">เงินที่ได้รับ</th></tr></thead><tbody>{(result.lines||[]).filter((x:any)=>Number(x.unit_id)===Number(unitId)).map((x:any)=><tr key={x.id}><td className="p-2">{x.name}</td><td className="p-2 text-right">{money(x.work_days)}</td><td className="p-2 text-right">{money(x.points)}</td><td className="p-2 text-right">{money(x.counted)}</td><td className="p-2 text-right font-semibold">{money(x.total)} บาท</td></tr>)}</tbody></table></div></div>}
  </div>
}
