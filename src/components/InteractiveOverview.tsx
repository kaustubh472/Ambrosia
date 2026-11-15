import { useRef, useState } from 'react'
import { ArrowRight, Minus, Plus, Scan } from 'lucide-react'
import type { Plot } from '../types'
import { labels } from '../lib/localStore'
import mapConfig from '../data/map-config.json'

const colors={available:'#63af79',pending_approval:'#72abe0',token_taken:'#e9bc61',sold:'#df8c81',unverified:'#b8beb1',unavailable:'#b8beb1'}
const height=mapConfig.height
const points=(p:Plot)=>p.polygon!.map(([y,x])=>`${x},${height-y}`).join(' ')
export function InteractiveOverview({plots,selected,onSelect}:{plots:Plot[];selected:Plot|null;onSelect:(p:Plot)=>void}){
 const [hover,setHover]=useState<Plot|null>(null),[zoom,setZoom]=useState(1),[offset,setOffset]=useState({x:0,y:0})
 const drag=useRef<{x:number;y:number;startX:number;startY:number;id:string|null;moved:boolean}|null>(null)
 const active=hover??selected
 const mapped=plots.filter(p=>p.polygon?.length)
 const viewWidth=3600/zoom,viewHeight=2300/zoom
 return <div className="interactive-overview" onMouseLeave={()=>setHover(null)}>
 <svg className="overview-canvas" viewBox={`${offset.x+(3600-viewWidth)/2} ${offset.y+(2300-viewHeight)/2} ${viewWidth} ${viewHeight}`} aria-label="Interactive tilted Sector 5 layout" onPointerDown={e=>{const target=e.target as SVGElement;drag.current={x:e.clientX,y:e.clientY,startX:offset.x,startY:offset.y,id:target.getAttribute('data-plot'),moved:false};e.currentTarget.setPointerCapture(e.pointerId)}} onPointerMove={e=>{if(!drag.current)return;const d=drag.current,dx=e.clientX-d.x,dy=e.clientY-d.y;if(Math.abs(dx)+Math.abs(dy)>6)d.moved=true;if(d.moved)setOffset({x:d.startX-dx*viewWidth/e.currentTarget.clientWidth,y:d.startY-dy*viewHeight/e.currentTarget.clientHeight})}} onPointerUp={()=>{const d=drag.current;drag.current=null;if(d&&!d.moved&&d.id){const p=mapped.find(p=>p.id===d.id);if(p)onSelect(p)}}} onPointerCancel={()=>{drag.current=null}}>
 <defs><filter id="plot-shadow" x="-100%" y="-100%" width="300%" height="400%"><feDropShadow dx="5" dy="20" stdDeviation="8" floodColor="#122b18" floodOpacity=".6"/></filter><filter id="slab-shadow" x="-30%" y="-30%" width="180%" height="180%"><feDropShadow dx="0" dy="45" stdDeviation="30" floodColor="#34502b" floodOpacity=".25"/></filter><clipPath id="layout-crop"><rect width={mapConfig.width} height={mapConfig.height} rx="12"/></clipPath></defs>
 <g transform="matrix(.82,.18,-.42,.53,1350,80)">
 <rect x="0" y="30" width={mapConfig.width} height={mapConfig.height} rx="12" fill="#779267" filter="url(#slab-shadow)"/><rect y="15" width={mapConfig.width} height={mapConfig.height} rx="12" fill="#a6bb88"/>
 <image href={mapConfig.image} width={mapConfig.width} height={mapConfig.height} clipPath="url(#layout-crop)"/>
 {mapped.map(p=><polygon key={p.id} data-plot={p.id} points={points(p)} fill={colors[p.status]} fillOpacity={.47} stroke={colors[p.status]} strokeWidth="2" role="button" aria-label={`Sector 5 plot ${p.number}, ${labels[p.status]}`} tabIndex={0} onPointerEnter={e=>{if(e.pointerType==='mouse'&&!drag.current)setHover(p)}} onFocus={()=>setHover(p)} onBlur={()=>setHover(null)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onSelect(p)}}} className="interactive-plot"/>) }
 {active?.polygon&&<g pointerEvents="none" className="raised-plot"><polygon points={points(active)} fill="#254b32" stroke="#183a23" strokeWidth="4" transform="translate(0,-10)"/><polygon points={points(active)} fill={colors[active.status]} fillOpacity=".95" stroke="#fff7d6" strokeWidth="5" transform="translate(0,-32)" filter="url(#plot-shadow)"/></g>}
 </g></svg>
 <div className="overview-zoom"><button aria-label="Zoom 3D map in" onClick={()=>setZoom(z=>Math.min(5,z*1.4))}><Plus size={19}/></button><button aria-label="Zoom 3D map out" onClick={()=>setZoom(z=>Math.max(.7,z/1.4))}><Minus size={19}/></button><button aria-label="Reset 3D view" onClick={()=>{setZoom(1);setOffset({x:0,y:0})}}><Scan size={19}/></button></div>
 {active?.polygon&&<div className="hover-preview" role="status"><div><span>SECTOR {active.sector}</span><strong>Plot {active.number}</strong><span className={`badge ${active.status}`}>{labels[active.status]}</span></div><dl><div><dt>Area</dt><dd>{active.area?.toLocaleString('en-IN')??'Not verified'} {active.area?'sq ft':''}</dd></div><div><dt>Price</dt><dd>{active.rate&&active.area?'INR '+(active.rate*active.area).toLocaleString('en-IN'):'Not configured'}</dd></div></dl><button onClick={()=>onSelect(active)}>View plot details <ArrowRight size={15}/></button></div>}
 <div className="overview-caption">Hover a coloured plot to lift it · tap for details</div>
 </div>
}
