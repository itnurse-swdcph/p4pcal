import { useEffect, useState } from 'react'
import { Calculator, RefreshCw } from 'lucide-react'
const fmt=(v:any)=>Number(v||0).toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2})
export default function ManualP4PCalculation({sb,units,unitOptions,defaultUnit,month,setMonth,canChooseUnit=false,profile}:any){
 const [unitId,setUnitId]=useState<number|null>(defaultUnit?Number(defaultUnit):null)
 const [data,setData]=useState<any>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('')
 const unit=units.find((u:any)=>Number(u.id)===Number(unitId))
 const run=async()=>{setBusy(true);setMessage('');const {data,error}=await sb.rpc('p4p_calc',{p_month:month+'-01'});setBusy(false);if(error){setMessage('คำนวณไม่สำเร็จ: '+error.message);return}setData(data)}
 useEffect(()=>{setData(null);setMessage('')},[unitId,month])
 const lines=(data?.lines||[]).filter((x:any)=>Number(x.unit_id)===Number(unitId))
 return <div className="space-y-4">
  <div className="card space-y-3"><div><h2 className="text-lg font-bold">คำนวณเงิน P4P</h2><p className="text-sm text-stone-600">ประมวลผลจากคะแนนและวันทำการที่บันทึกไว้ โดยใช้สูตรจัดสรรและเพดานเดิมของระบบ</p></div>
   <div className="grid gap-3 sm:grid-cols-2"><label className="space-y-1"><span className="field-label">เดือนประเมิน</span><input type="month" className="inp" value={month} onChange={e=>setMonth(e.target.value)}/></label><label className="space-y-1"><span className="field-label">หน่วยงาน</span><select className="inp" value={unitId??''} disabled={!canChooseUnit} onChange={e=>setUnitId(e.target.value?Number(e.target.value):null)}><option value="">เลือกหน่วยงาน</option>{unitOptions.map((u:any)=><option key={u.id} value={u.id}>{u.name}</option>)}</select></label></div>
   <div className="flex justify-end"><button className="btn" onClick={()=>void run()} disabled={!unitId||busy}><Calculator size={16} className="inline mr-1"/>{busy?'กำลังคำนวณ…':'คำนวณเงิน'}</button></div>{message&&<p role="alert" className="text-sm text-red-700">{message}</p>}
  </div>
  {data&&<div className="card space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-bold">{unit?.name}</h3><p className="text-xs text-stone-500">ผลคำนวณเดือน {month} · {data.closed?'งวดปิดแล้ว':'ผลคำนวณปัจจุบัน'}</p></div><button className="btn sec" onClick={()=>void run()} disabled={busy}><RefreshCw size={15} className="inline mr-1"/>ปรับปรุงผลคำนวณ</button></div>
   <div className="grid grid-cols-2 gap-2 md:grid-cols-4">{(data.groups||[]).map((g:any)=><div className="rounded-xl border p-3" key={g.pay_group}><div className="text-xs text-stone-500">{g.name}</div><div className="text-lg font-bold">{fmt(g.activity_part??g.total)} บาท</div><div className="text-xs text-stone-500">กลุ่มคะแนน {g.pay_group}</div></div>)}</div>
   <div className="overflow-x-auto rounded-xl border"><table className="w-full text-sm"><thead><tr><th className="p-2 text-left">ชื่อ–นามสกุล</th><th className="p-2 text-right">วันทำการ</th><th className="p-2 text-right">แต้มปฏิบัติงาน</th><th className="p-2 text-right">แต้มที่นับ</th><th className="p-2 text-right">แต้มการันตี</th><th className="p-2 text-right">แต้มส่วนต่าง</th><th className="p-2 text-right">เงินที่ได้รับ</th></tr></thead><tbody>{lines.map((x:any)=><tr key={x.id}><td className="p-2"><b>{x.name}</b><div className="text-xs text-stone-500">{x.position}</div></td><td className="p-2 text-right">{fmt(x.work_days)}</td><td className="p-2 text-right">{fmt(x.points)}</td><td className="p-2 text-right">{fmt(x.counted)}</td><td className="p-2 text-right">{fmt(x.guarantee)}</td><td className="p-2 text-right">{fmt(Number(x.counted||0)-Number(x.guarantee||0))}</td><td className="p-2 text-right font-semibold">{fmt(x.total)} บาท</td></tr>)}</tbody></table></div>
  </div>}
 </div>
}
