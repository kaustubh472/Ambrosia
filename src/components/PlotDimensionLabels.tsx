import { useMemo } from 'react'
import L from 'leaflet'
import { Marker,SVGOverlay,Tooltip } from 'react-leaflet'
import type { FullProject,SourceParcel } from '../lib/mapFeatures'
import { projectBounds,sourcePosition } from '../lib/mapFeatures'
import { dimensionLabelLayout,parcelMeasurement } from '../lib/dimensionLabels'
import { labelLayout } from '../lib/labelLayout'
import { mapDimensionLines } from '../lib/measurements'
import { parcelNumber } from '../lib/plotDetails'

const anchorIcon=L.divIcon({className:'dimension-callout-anchor',html:'',iconSize:[0,0],iconAnchor:[0,0]})

export function PlotDimensionLabels({project,zoom,numbers,areas,selected}:{project:FullProject;zoom:number;numbers:boolean;areas:boolean;selected:SourceParcel|null}){
 const labels=useMemo(()=>project.parcels.filter(p=>p.id!==selected?.id).flatMap(parcel=>{
  const layout=dimensionLabelLayout(parcel,zoom,numbers,areas)
  return layout?[{parcel,...layout}]:[]
 }),[project,zoom,numbers,areas,selected?.id])
 const selectedRecord=selected&&parcelMeasurement(selected)
 return <>
  <SVGOverlay bounds={projectBounds} pane="plot-dimensions" attributes={{viewBox:`0 0 ${project.width} ${project.height}`,preserveAspectRatio:'none','data-plot-dimensions':'true'}} interactive={false}>
   <defs>{labels.map(({parcel})=><clipPath id={`dimension-clip-${parcel.id}`} key={parcel.id}><polygon points={parcel.polygon.map(p=>p.join(',')).join(' ')}/></clipPath>)}</defs>
   {labels.map(({parcel,anchor,angle,font,lines,width,height})=><g key={parcel.id} clipPath={`url(#dimension-clip-${parcel.id})`}>
    <g data-plot-dimension={parcel.id} data-font-pixels={font*Math.pow(2,zoom)} transform={`translate(${anchor[0]} ${anchor[1]}) rotate(${angle})`}>
     <rect x={-width/2} y={-height/2} width={width} height={height} rx={font*.2} fill="#f6faf9" fillOpacity=".94"/>
     <text fontFamily="Arial,sans-serif" fontSize={font} fontWeight="600" textAnchor="middle" dominantBaseline="central" fill="#234f62">
      {lines.map((line,i)=><tspan key={i} x="0" y={(i-(lines.length-1)/2)*font*1.3}>{line}</tspan>)}
     </text>
    </g>
   </g>)}
  </SVGOverlay>
  {selected&&selectedRecord&&<Marker position={sourcePosition(labelLayout(selected).center)} icon={anchorIcon} interactive={false} keyboard={false}>
   <Tooltip permanent interactive={false} direction="top" offset={[0,-14]} className="plot-dimension-callout">
    <strong>Plot {parcelNumber(selected)} · Dimensions</strong>
    {mapDimensionLines(selectedRecord).map((line,i)=><span key={i}>{line}</span>)}
    <small>Feet · converted from source metres</small>
   </Tooltip>
  </Marker>}
 </>
}
