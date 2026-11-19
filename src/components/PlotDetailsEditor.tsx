import { useState } from 'react'
import type { SourceParcel } from '../lib/mapFeatures'
import { parcelArea,parcelNumber,validateCorrection } from '../lib/plotDetails'
import type { PlotCorrection } from '../lib/plotDetails'
import { Sheet } from './Sheet'

export function PlotDetailsEditor({parcel,onSave,onReset,onClose}:{parcel:SourceParcel;onSave:(value:PlotCorrection)=>void;onReset:()=>void;onClose:()=>void}){
 const [number,setNumber]=useState(()=>String(parcelNumber(parcel)??''))
 const [area,setArea]=useState(()=>String(parcelArea(parcel)??''))
 const [error,setError]=useState('')
 function save(event:React.FormEvent){
  event.preventDefault()
  const result=validateCorrection(number,area,!!parcel.canEditNumber,!!parcel.canEditArea)
  if(result.error){setError(result.error);return}
  onSave(result.correction)
 }
 return <Sheet title="Edit plot details" onClose={onClose} footer={<button className="primary full" type="submit" form="plot-details-form">Save details</button>}>
  <p className="form-intro">Enter confirmed plot details. Area is in square feet.</p>
  <form id="plot-details-form" onSubmit={save}>
   <label className="field">Plot number<input aria-label="Plot number" type="number" min="1" step="1" readOnly={!parcel.canEditNumber} value={number} onChange={event=>setNumber(event.target.value)}/></label>
   <label className="field">Area (sq ft)<input aria-label="Area (sq ft)" type="number" min="0.01" step="0.01" readOnly={!parcel.canEditArea} value={area} onChange={event=>setArea(event.target.value)}/></label>
   {error&&<p className="error" role="alert">{error}</p>}
  </form>
  {parcel.hasCorrection&&<button className="secondary full" onClick={onReset}>Reset corrections</button>}
 </Sheet>
}
