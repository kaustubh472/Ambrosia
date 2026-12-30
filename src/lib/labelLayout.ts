import type { SourceParcel } from './mapFeatures'

export function labelLayout(parcel:SourceParcel){
 const xs=parcel.polygon.map(p=>p[0]),ys=parcel.polygon.map(p=>p[1])
 const width=Math.max(...xs)-Math.min(...xs),height=Math.max(...ys)-Math.min(...ys)
 let twiceArea=0,cx=0,cy=0
 parcel.polygon.forEach((a,i)=>{const b=parcel.polygon[(i+1)%parcel.polygon.length],cross=a[0]*b[1]-b[0]*a[1];twiceArea+=cross;cx+=(a[0]+b[0])*cross;cy+=(a[1]+b[1])*cross})
 const center=twiceArea?[cx/(3*twiceArea),cy/(3*twiceArea)]:[(Math.min(...xs)+Math.max(...xs))/2,(Math.min(...ys)+Math.max(...ys))/2]
 let angle=0,best=90
 parcel.polygon.forEach((a,i)=>{const b=parcel.polygon[(i+1)%parcel.polygon.length];if(Math.hypot(b[0]-a[0],b[1]-a[1])<width*.3)return;let value=Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI;if(value>90)value-=180;if(value< -90)value+=180;if(Math.abs(value)<best){best=Math.abs(value);angle=value}})
 angle=parcel.areaEvidence?.find(e=>e.angle!==undefined)?.angle??angle
 const font=Math.max(3,Math.min(8,width*.16,height*.2))
 const evidence=parcel.areaEvidence??[]
 const areaAnchor=evidence.length?[evidence.reduce((sum,e)=>sum+e.anchor[0],0)/evidence.length,evidence.reduce((sum,e)=>sum+e.anchor[1],0)/evidence.length]:[center[0],center[1]+font]
 return {center,width,font,angle,areaAnchor}
}

export function inside(point:number[],polygon:number[][]){
 let contained=false
 for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
  const a=polygon[i],b=polygon[j]
  if((a[1]>point[1])!==(b[1]>point[1])&&point[0]<(b[0]-a[0])*(point[1]-a[1])/(b[1]-a[1])+a[0])contained=!contained
 }
 return contained
}

/** Fit the full value inside its own source polygon, including rotated plots. */
export function areaLayout(parcel:SourceParcel,text:string){
 const layout=labelLayout(parcel),angle=layout.angle*Math.PI/180
 const anchor=inside(layout.areaAnchor,parcel.polygon)?layout.areaAnchor:layout.center
 const fits=(font:number)=>{
  const halfWidth=text.length*.62*font/2+.6,halfHeight=font*.65+.6
  return [-halfWidth,halfWidth].every(x=>[-halfHeight,halfHeight].every(y=>inside([anchor[0]+x*Math.cos(angle)-y*Math.sin(angle),anchor[1]+x*Math.sin(angle)+y*Math.cos(angle)],parcel.polygon)))
 }
 let low=0,high=7
 for(let i=0;i<16;i++){const middle=(low+high)/2;if(fits(middle))low=middle;else high=middle}
 return {anchor,font:low,angle:layout.angle}
}

