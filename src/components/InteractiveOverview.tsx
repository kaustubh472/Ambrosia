import { useRef, useState } from 'react'
import { ArrowRight, Minus, Plus, Scan } from 'lucide-react'
import type { Plot } from '../types'
import { labels } from '../lib/localStore'
import mapConfig from '../data/map-config.json'

const colors={available:'#63af79',pending_approval:'#72abe0',token_taken:'#e9bc61',sold:'#df8c81',unverified:'#b8beb1',unavailable:'#b8beb1'}
const height=mapConfig.height
const points=(p:Plot)=>p.polygon!.map(([y,x])=>`${x},${height-y}`).join(' ')
const CANVAS_WIDTH=3600,CANVAS_HEIGHT=2300,MIN_ZOOM=.7,MAX_ZOOM=5,ZOOM_STEP=1.4
type Scene={zoom:number;offset:{x:number;y:number}}
export function InteractiveOverview({plots,selected,onSelect}:{plots:Plot[];selected:Plot|null;onSelect:(p:Plot)=>void}){
 const [hover,setHover]=useState<Plot|null>(null)
 const [view,setView]=useState<Scene>({zoom:1,offset:{x:0,y:0}})
 const canvas=useRef<SVGSVGElement|null>(null)
 const scene=useRef<Scene>({zoom:1,offset:{x:0,y:0}})
 const drag=useRef<{x:number;y:number;startX:number;startY:number;id:string|null;moved:boolean}|null>(null)
 const pointers=useRef(new Map<number,{x:number;y:number}>())
 const pinch=useRef<{distance:number;anchor:{x:number;y:number}}|null>(null)
 const lastTap=useRef<{time:number;x:number;y:number}|null>(null)
 const apply=(next:Scene)=>{scene.current=next;setView(next)}
 const windowSize=(zoom:number)=>({w:CANVAS_WIDTH/zoom,h:CANVAS_HEIGHT/zoom})
 const origin=()=>{const {w,h}=windowSize(scene.current.zoom);return {x:scene.current.offset.x+(CANVAS_WIDTH-w)/2,y:scene.current.offset.y+(CANVAS_HEIGHT-h)/2}}
 // Zoom while keeping the canvas point under viewport fraction (fx,fy) stationary.
 function zoomAt(nextZoom:number,fx:number,fy:number){
  const zoom=Math.min(MAX_ZOOM,Math.max(MIN_ZOOM,nextZoom))
  const before=windowSize(scene.current.zoom),from=origin()
  const anchor={x:from.x+fx*before.w,y:from.y+fy*before.h}
  const after=windowSize(zoom)
  apply({zoom,offset:{x:anchor.x-fx*after.w-(CANVAS_WIDTH-after.w)/2,y:anchor.y-fy*after.h-(CANVAS_HEIGHT-after.h)/2}})
 }
 const viewWidth=CANVAS_WIDTH/view.zoom,viewHeight=CANVAS_HEIGHT/view.zoom
 const mapped=plots.filter(p=>p.polygon?.length)
 function pointerDown(event:React.PointerEvent<SVGSVGElement>){
  pointers.current.set(event.pointerId,{x:event.clientX,y:event.clientY})
  if(pointers.current.size===2){
   drag.current=null
   const [a,b]=[...pointers.current.values()],el=canvas.current
   if(!el)return
   const {w,h}=windowSize(scene.current.zoom),from=origin()
   const fx=(a.x+b.x)/2/el.clientWidth,fy=(a.y+b.y)/2/el.clientHeight
   pinch.current={distance:Math.hypot(a.x-b.x,a.y-b.y),anchor:{x:from.x+fx*w,y:from.y+fy*h}}
  }else if(pointers.current.size===1){
   const target=event.target as SVGElement
   drag.current={x:event.clientX,y:event.clientY,startX:scene.current.offset.x,startY:scene.current.offset.y,id:target.getAttribute('data-plot'),moved:false}
  }
  event.currentTarget.setPointerCapture(event.pointerId)
 }
 function pointerMove(event:React.PointerEvent<SVGSVGElement>){
  const point=pointers.current.get(event.pointerId)
  if(!point)return
  point.x=event.clientX;point.y=event.clientY
  const el=canvas.current
  if(pinch.current&&pointers.current.size>=2&&el){
   const [a,b]=[...pointers.current.values()]
   const zoom=Math.min(MAX_ZOOM,Math.max(MIN_ZOOM,scene.current.zoom*Math.hypot(a.x-b.x,a.y-b.y)/pinch.current.distance))
   const {w,h}=windowSize(zoom)
   const fx=(a.x+b.x)/2/el.clientWidth,fy=(a.y+b.y)/2/el.clientHeight
   apply({zoom,offset:{x:pinch.current.anchor.x-fx*w-(CANVAS_WIDTH-w)/2,y:pinch.current.anchor.y-fy*h-(CANVAS_HEIGHT-h)/2}})
  }else if(drag.current&&pointers.current.size===1&&el){
   const d=drag.current,dx=event.clientX-d.x,dy=event.clientY-d.y
   if(Math.abs(dx)+Math.abs(dy)>6)d.moved=true
   if(d.moved){const {w,h}=windowSize(scene.current.zoom);apply({zoom:scene.current.zoom,offset:{x:d.startX-dx*w/el.clientWidth,y:d.startY-dy*h/el.clientHeight}})}
  }
 }
 function pointerUp(event:React.PointerEvent<SVGSVGElement>){
  pointers.current.delete(event.pointerId)
  if(pointers.current.size<2)pinch.current=null
  const d=drag.current
  if(pointers.current.size||!d)return
  drag.current=null
  if(!d.moved&&d.id){const p=mapped.find(p=>p.id===d.id);if(p){onSelect(p);return}}
  if(!d.moved&&event.pointerType!=='mouse'&&canvas.current){
   const now=Date.now(),previous=lastTap.current
   if(previous&&now-previous.time<300&&Math.hypot(event.clientX-previous.x,event.clientY-previous.y)<24){
    zoomAt(scene.current.zoom*ZOOM_STEP,event.clientX/canvas.current.clientWidth,event.clientY/canvas.current.clientHeight)
    lastTap.current=null
   }else lastTap.current={time:now,x:event.clientX,y:event.clientY}
  }
 }
 function pointerCancel(event:React.PointerEvent<SVGSVGElement>){
  pointers.current.delete(event.pointerId)
  if(pointers.current.size<2)pinch.current=null
  drag.current=null
 }
 const viewBox=`${view.offset.x+(CANVAS_WIDTH-viewWidth)/2} ${view.offset.y+(CANVAS_HEIGHT-viewHeight)/2} ${viewWidth} ${viewHeight}`
 const active=hover??selected
 return <div className="interactive-overview" onMouseLeave={()=>setHover(null)}>
 <svg ref={canvas} className="overview-canvas" viewBox={viewBox} aria-label="Interactive tilted Sector 5 layout" onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerCancel}>
 <defs><filter id="plot-shadow" x="-100%" y="-100%" width="300%" height="400%"><feDropShadow dx="5" dy="20" stdDeviation="8" floodColor="#122b18" floodOpacity=".6"/></filter><filter id="slab-shadow" x="-30%" y="-30%" width="180%" height="180%"><feDropShadow dx="0" dy="45" stdDeviation="30" floodColor="#34502b" floodOpacity=".25"/></filter><clipPath id="layout-crop"><rect width={mapConfig.width} height={mapConfig.height} rx="12"/></clipPath></defs>
 <g transform="matrix(.82,.18,-.42,.53,1350,80)">
 <rect x="0" y="30" width={mapConfig.width} height={mapConfig.height} rx="12" fill="#779267" filter="url(#slab-shadow)"/><rect y="15" width={mapConfig.width} height={mapConfig.height} rx="12" fill="#a6bb88"/>
 <image href={mapConfig.image} width={mapConfig.width} height={mapConfig.height} clipPath="url(#layout-crop)"/>
 {mapped.map(p=><polygon key={p.id} data-plot={p.id} points={points(p)} fill={colors[p.status]} fillOpacity={.47} stroke={colors[p.status]} strokeWidth="2" role="button" aria-label={`Sector 5 plot ${p.number}, ${labels[p.status]}`} tabIndex={0} onPointerEnter={e=>{if(e.pointerType==='mouse'&&!drag.current)setHover(p)}} onFocus={()=>setHover(p)} onBlur={()=>setHover(null)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onSelect(p)}}} className="interactive-plot"/>) }
 {active?.polygon&&<g pointerEvents="none" className="raised-plot"><polygon points={points(active)} fill="#254b32" stroke="#183a23" strokeWidth="4" transform="translate(0,-10)"/><polygon points={points(active)} fill={colors[active.status]} fillOpacity=".95" stroke="#fff7d6" strokeWidth="5" transform="translate(0,-32)" filter="url(#plot-shadow)"/></g>}
 </g></svg>
 <div className="overview-zoom"><button aria-label="Zoom 3D map in" onClick={()=>zoomAt(scene.current.zoom*ZOOM_STEP,.5,.5)}><Plus size={19}/></button><button aria-label="Zoom 3D map out" onClick={()=>zoomAt(scene.current.zoom/ZOOM_STEP,.5,.5)}><Minus size={19}/></button><button aria-label="Reset 3D view" onClick={()=>apply({zoom:1,offset:{x:0,y:0}})}><Scan size={19}/></button></div>
 {active?.polygon&&<div className="hover-preview" role="status"><div><span>SECTOR {active.sector}</span><strong>Plot {active.number}</strong><span className={`badge ${active.status}`}>{labels[active.status]}</span></div><dl><div><dt>Area</dt><dd>{active.area?.toLocaleString('en-IN')??'Not verified'} {active.area?'sq ft':''}</dd></div><div><dt>Price</dt><dd>{active.rate&&active.area?'INR '+(active.rate*active.area).toLocaleString('en-IN'):'Not configured'}</dd></div></dl><button onClick={()=>onSelect(active)}>View plot details <ArrowRight size={15}/></button></div>}
 <div className="overview-caption">Tap a coloured plot for details · pinch or double-tap to zoom</div>
 </div>
}
