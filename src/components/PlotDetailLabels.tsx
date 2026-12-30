import { useMemo } from 'react'
import { SVGOverlay } from 'react-leaflet'
import { projectBounds } from '../lib/mapFeatures'
import type { FullProject,SourceParcel } from '../lib/mapFeatures'
import { parcelArea,parcelNumber } from '../lib/plotDetails'
import { areaLayout,labelLayout } from '../lib/labelLayout'

const overlays=(project:FullProject)=>project.parcels.filter(p=>p.featureKind==='plot'&&((p.number===null&&parcelNumber(p)!==null)||(p.printedAreaSqFt===null&&parcelArea(p)!==null)))
const points=(p:SourceParcel)=>p.polygon.map(([x,y])=>`${x},${y}`).join(' ')

export function SourceAreaLabels({project}:{project:FullProject|null}){
 const labels=useMemo(()=>project?.parcels.filter(p=>p.featureKind==='plot'&&parcelArea(p)!==null).map(p=>{
  const text=parcelArea(p)!.toLocaleString('en-IN',{maximumFractionDigits:2})
  return {parcel:p,text,...areaLayout(p,text)}
 })??[],[project])
 if(!project)return null
 return <SVGOverlay bounds={projectBounds} pane="source-areas" attributes={{viewBox:`0 0 ${project.width} ${project.height}`,preserveAspectRatio:'none','data-source-area-labels':'true'}} interactive={false}>
  <defs>{labels.map(({parcel})=><clipPath key={parcel.id} id={`area-plot-${parcel.id}`}><polygon points={points(parcel)}/></clipPath>)}</defs>
  {labels.filter(l=>l.font>=1).map(({parcel,text,anchor,font,angle})=><g key={parcel.id} clipPath={`url(#area-plot-${parcel.id})`}>
   <text data-plot-area={parcel.id} data-plot-detail-area={parcel.printedAreaSqFt===null?parcel.id:undefined} x={anchor[0]} y={anchor[1]} transform={`rotate(${angle} ${anchor[0]} ${anchor[1]})`} fontFamily="Arial,sans-serif" fontWeight="500" textAnchor="middle" dominantBaseline="central" fontSize={font} fill="#9b482d">{text}</text>
  </g>)}
 </SVGOverlay>
}

export function PlotDetailLabels({project,numbers}:{project:FullProject;numbers:boolean}){
 return <SVGOverlay bounds={projectBounds} pane="plot-detail-labels" attributes={{viewBox:`0 0 ${project.width} ${project.height}`,preserveAspectRatio:'none'}} interactive={false}>
  {overlays(project).map(p=>{
   const {center,width,font,angle}=labelLayout(p)
   const number=parcelNumber(p)
   return <g key={p.id} fontFamily="Arial,sans-serif" fontWeight="600" textAnchor="middle" dominantBaseline="middle">
    {numbers&&p.number===null&&number!==null&&<text data-plot-detail-number={p.id} x={center[0]} y={center[1]-font} transform={`rotate(${angle} ${center[0]} ${center[1]-font})`} fontSize={Math.min(font,width*.7/(String(number).length*.6))} fill="#43543c">{number}</text>}
   </g>
  })}
 </SVGOverlay>
}
