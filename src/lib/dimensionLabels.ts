import type { SourceParcel } from './mapFeatures'
import { parcelArea,parcelNumber } from './plotDetails'
import { areaLayout,inside,labelLayout } from './labelLayout'
import { getMeasurement,mapDimensionLines } from './measurements'

type Box={x:number;y:number;width:number;height:number}
const overlaps=(a:Box,b:Box)=>Math.abs(a.x-b.x)<(a.width+b.width)/2&&Math.abs(a.y-b.y)<(a.height+b.height)/2

export function parcelMeasurement(parcel:SourceParcel){
 const number=parcelNumber(parcel)
 return parcel.featureKind==='plot'&&parcel.sector!==null&&number!==null?getMeasurement(parcel.sector,number):undefined
}

/** Position only where the entire label fits, with space for source labels. */
export function dimensionLabelLayout(parcel:SourceParcel,zoom:number,numbers:boolean,areas:boolean){
 const record=parcelMeasurement(parcel)
 if(!record||zoom<1)return null
 const layout=labelLayout(parcel),radians=layout.angle*Math.PI/180,c=Math.cos(radians),s=Math.sin(radians)
 const local=([x,y]:number[])=>[(x-layout.center[0])*c+(y-layout.center[1])*s,-(x-layout.center[0])*s+(y-layout.center[1])*c]
 const world=([x,y]:number[])=>[layout.center[0]+x*c-y*s,layout.center[1]+x*s+y*c]
 const polygon=parcel.polygon.map(local),xs=polygon.map(p=>p[0]),ys=polygon.map(p=>p[1])
 const font=Math.min(7,11/Math.pow(2,zoom)),lines=mapDimensionLines(record)
 const width=Math.max(...lines.map(l=>l.length))*.64*font+1.6,height=lines.length*font*1.3+1.6
 const reserved:Box[]=[]
 if(numbers){
  const anchor=parcel.labelAnchor??world([0,-layout.font]),[x,y]=local(anchor)
  reserved.push({x,y,width:String(parcelNumber(parcel)).length*5.8+2,height:12})
 }
 if(areas&&parcelArea(parcel)!==null){
  const text=parcelArea(parcel)!.toLocaleString('en-IN',{maximumFractionDigits:2}),area=areaLayout(parcel,text),[x,y]=local(area.anchor)
  reserved.push({x,y,width:text.length*.62*area.font+1.6,height:area.font*1.3+1.6})
 }
 const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys)
 const candidates:Box[]=[]
 for(let row=0;row<=10;row++)for(let col=0;col<=6;col++)candidates.push({x:left+(right-left)*(col+.5)/7,y:top+(bottom-top)*(row+.5)/11,width,height})
 candidates.sort((a,b)=>Math.hypot(a.x,a.y)-Math.hypot(b.x,b.y))
 for(const box of candidates){
  if(reserved.some(other=>overlaps(box,other)))continue
  if(![-.5,0,.5].every(dx=>[-.5,0,.5].every(dy=>inside([box.x+dx*width,box.y+dy*height],polygon))))continue
  return {anchor:world([box.x,box.y]),angle:layout.angle,font,lines,width,height}
 }
 return null
}
