import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import { ImageOverlay, MapContainer, Pane, Polygon, SVGOverlay, Tooltip, useMap, useMapEvents } from 'react-leaflet'
import { Layers, Minus, Plus, Scan } from 'lucide-react'
import type { Plot } from '../types'
import 'leaflet/dist/leaflet.css'
import { InteractiveOverview } from './InteractiveOverview'
import { labels } from '../lib/localStore'
import { parcelFeature, projectBounds, projectLayers, sourcePosition, sourceSelectionBounds } from '../lib/mapFeatures'
import type { FullProject, MapParcel, SourceSelection } from '../lib/mapFeatures'

import { ProjectGeometry, useFullProject } from './ProjectGeometry'
import places from '../data/project-places.json'

const colors={available:'#78a88a',pending_approval:'#79a6c4',token_taken:'#d6b363',sold:'#ce8c80',unverified:'#b9bfba',unavailable:'#aab1ad'}
function Controller({selected,sourceSelection,onReady,onZoom,panelOpen}:{selected:Plot|null;sourceSelection:SourceSelection|null;onReady:(m:L.Map)=>void;onZoom:(z:number)=>void;panelOpen:boolean}){
 const map=useMap()
 useMapEvents({zoomend:()=>onZoom(map.getZoom())})
 useEffect(()=>{onReady(map);onZoom(map.getZoom());const observer=new ResizeObserver(()=>map.invalidateSize());observer.observe(map.getContainer());return()=>observer.disconnect()},[map,onReady,onZoom])
 useEffect(()=>{
  const focus=()=>{
   const feature=selected&&parcelFeature(selected)
   const bounds=sourceSelection?sourceSelectionBounds(sourceSelection):feature?L.latLngBounds(feature.boundary):null
   if(!bounds)return
   const phone=matchMedia('(max-width:767px)').matches
   const container=map.getContainer().getBoundingClientRect()
   const panel=document.querySelector('.selection-panel')?.getBoundingClientRect()
   const bottom=phone&&panelOpen&&panel?Math.max(55,container.bottom-panel.top+25):55
   const right=!phone&&panelOpen&&panel?container.right-panel.left+70:70
   map.fitBounds(bounds,{paddingTopLeft:phone?[25,135]:[70,130],paddingBottomRight:[phone?65:right,bottom],maxZoom:1.5,animate:false})
  }
  focus()
  const observer=new ResizeObserver(focus)
  observer.observe(map.getContainer())
  const panel=document.querySelector('.selection-panel')
  if(panel)observer.observe(panel)
  return()=>observer.disconnect()
 },[map,selected?.id,sourceSelection,panelOpen])
 return null
}
function Parcel({feature,selected,dimmed,zoom,sourceLabelsVisible,onSelect,onHover}:{feature:MapParcel;selected:boolean;dimmed:boolean;zoom:number;sourceLabelsVisible:boolean;onSelect:(p:Plot)=>void;onHover:(p:Plot|null)=>void}){
 const {plot:p,boundary}=feature
 return <Polygon positions={boundary} pathOptions={{color:selected?'#214c35':colors[p.status],weight:selected?3:1,fillColor:colors[p.status],fillOpacity:dimmed?.13:selected?.85:.48}} eventHandlers={{click:()=>onSelect(p),mouseover:e=>{if(matchMedia('(hover:hover)').matches){onHover(p);e.target.setStyle({weight:3,color:'#214c35'});e.target.bringToFront()}},mouseout:e=>{onHover(null);e.target.setStyle({weight:selected?3:1,color:selected?'#214c35':colors[p.status]})},add:e=>{const el=e.target.getElement();if(el){el.setAttribute('tabindex','0');el.setAttribute('role','button');el.setAttribute('aria-label',`Sector ${p.sector}, plot ${p.number}, ${labels[p.status]}`);el.onkeydown=(event:KeyboardEvent)=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();onSelect(p)}}}}}}>
 {(zoom>=.6||selected)&&!sourceLabelsVisible&&<Tooltip permanent direction="center" className="parcel-label" interactive={false}>{p.number}</Tooltip>}
 </Polygon>
}
export function PlanMap({plots,matchingIds,selected,onSelect,panelOpen,sourceSelection,onSourceSelect,activeSector,onProjectReady}:{plots:Plot[];matchingIds:Set<string>;selected:Plot|null;onSelect:(p:Plot)=>void;panelOpen:boolean;sourceSelection:SourceSelection|null;onSourceSelect:(s:SourceSelection)=>void;activeSector:number;onProjectReady:(p:FullProject)=>void}){
 const [reference,setReference]=useState(false),[threeD,setThreeD]=useState(false),[roads,setRoads]=useState(true),[names,setNames]=useState(true),[layerMenu,setLayerMenu]=useState(false),[zoom,setZoom]=useState(-1),[hover,setHover]=useState<Plot|null>(null)
 const {project,error,retry}=useFullProject()
 useEffect(()=>{if(project)onProjectReady(project)},[project,onProjectReady])
 const [showPlaces,setShowPlaces]=useState(true),[showWater,setShowWater]=useState(true),[showSpaces,setShowSpaces]=useState(true),[showParcels,setShowParcels]=useState(true),[fitSector,setFitSector]=useState(activeSector)
 useEffect(()=>setFitSector(activeSector),[activeSector])
 const map=useRef<L.Map|null>(null)
 const ready=useCallback((m:L.Map)=>{map.current=m},[])
 const features=useMemo(()=>plots.map(parcelFeature).filter((p):p is MapParcel=>!!p),[plots])
 const sourceLabelsVisible=names&&zoom>=-.6&&!reference
 function fit(bounds:L.LatLngBoundsExpression){
  setThreeD(false)
  const phone=matchMedia('(max-width:767px)').matches
  const container=map.current?.getContainer().getBoundingClientRect()
  const panel=document.querySelector('.selection-panel')?.getBoundingClientRect()
  const bottom=phone&&panelOpen&&panel&&container?Math.max(55,container.bottom-panel.top+20):60
  const right=!phone&&panelOpen&&panel&&container?container.right-panel.left+70:phone?65:60
  map.current?.fitBounds(bounds,{paddingTopLeft:[30,135],paddingBottomRight:[right,bottom],animate:!matchMedia('(prefers-reduced-motion:reduce)').matches})
 }
 return <section className={`plan-map ${panelOpen?'has-selection':''}`} aria-label="Interactive project plot map">
 <MapContainer crs={L.CRS.Simple} bounds={projectBounds} minZoom={-4} maxZoom={4} zoomControl={false} attributionControl={false} zoomSnap={.25}>
 <Controller selected={selected} sourceSelection={sourceSelection} panelOpen={panelOpen} onReady={ready} onZoom={setZoom}/>
 {reference&&<ImageOverlay url="/layout-full.jpg" bounds={projectBounds} opacity={1}/>}
 <SVGOverlay bounds={projectBounds} attributes={{viewBox:`0 0 ${projectLayers.width} ${projectLayers.height}`,preserveAspectRatio:'none'}} interactive={false}>
 
 {names&&(project?.labels??projectLayers.labels).filter(l=>l.kind!=='sector'&&zoom>=-1.3).map((l,i)=><text key={i} x={l.x} y={l.y} transform={`rotate(${l.angle} ${l.x} ${l.y})`} textAnchor="middle" dominantBaseline="middle" fontSize={l.kind==='sector'?16:Math.min(22,12/Math.pow(2,zoom))} fontWeight="600" fill={l.needsReview?'#9a662c':'#6c7665'} paintOrder="stroke" stroke="#fbfaf3" strokeWidth="2">{l.text}</text>)}
 </SVGOverlay>
 {!reference&&roads&&<ImageOverlay url="/project/roads.svg" bounds={projectBounds} zIndex={1}/>}
 {project&&<ProjectGeometry project={project} selected={sourceSelection} zoom={zoom} showPlaces={showPlaces} showWater={showWater} showSpaces={showSpaces} showParcels={showParcels} reference={reference} onSelect={onSourceSelect}/>}
 <Pane name="source-labels" style={{zIndex:450,pointerEvents:'none'}}>{sourceLabelsVisible&&<ImageOverlay url="/project/plot-labels.svg" bounds={projectBounds} pane="source-labels"/>}</Pane>
 {showParcels&&features.map(feature=><Parcel key={feature.plot.id} feature={feature} selected={selected?.id===feature.plot.id} dimmed={!matchingIds.has(feature.plot.id)} zoom={zoom} sourceLabelsVisible={sourceLabelsVisible} onSelect={onSelect} onHover={setHover}/>)}
 {hover?.polygon&&<Polygon positions={parcelFeature(hover)!.boundary} interactive={false} pathOptions={{className:'lifted-map-plot',color:'#fff0bd',weight:2,fillColor:colors[hover.status],fillOpacity:.85}}/>}
 </MapContainer>
 {threeD&&<InteractiveOverview plots={plots} selected={selected} onSelect={onSelect}/>}
 <div className="map-fit-controls"><button className="map-button" onClick={()=>{const sector=places.sectors.find(s=>s.id===fitSector)!;fit([sourcePosition(sector.bounds.slice(0,2)),sourcePosition(sector.bounds.slice(2,4))])}}><Scan size={16}/> Fit sector {fitSector}</button><select className="fit-sector-select" aria-label="Sector to fit" value={fitSector} onChange={e=>setFitSector(Number(e.target.value))}>{places.sectors.map(s=><option key={s.id} value={s.id}>Sector {s.id}{s.id===6?' (source)':''}</option>)}</select><button className="map-button" onClick={()=>fit(projectBounds)}>Fit project</button></div>
 <div className="map-tools"><button aria-label="Zoom in" disabled={threeD} onClick={()=>map.current?.zoomIn()}><Plus size={20}/></button><button aria-label="Zoom out" disabled={threeD} onClick={()=>map.current?.zoomOut()}><Minus size={20}/></button><button aria-label="Map layers" aria-expanded={layerMenu} onClick={()=>setLayerMenu(v=>!v)}><Layers size={20}/></button></div>
 {layerMenu&&<div className="map-layer-menu"><strong>Map layers</strong><label><input type="checkbox" checked={showParcels} onChange={e=>setShowParcels(e.target.checked)}/> Plot boundaries</label><label><input type="checkbox" checked={showPlaces} onChange={e=>setShowPlaces(e.target.checked)}/> Project landmarks</label><label><input type="checkbox" checked={showWater} onChange={e=>setShowWater(e.target.checked)}/> Canals & water</label><label><input type="checkbox" checked={showSpaces} onChange={e=>setShowSpaces(e.target.checked)}/> Named spaces</label><label><input type="checkbox" checked={roads} onChange={e=>setRoads(e.target.checked)}/> Source road surfaces</label><label><input type="checkbox" checked={names} onChange={e=>setNames(e.target.checked)}/> Road & sector labels</label><label><input type="checkbox" checked={reference} onChange={e=>{setReference(e.target.checked);setThreeD(false)}}/> Source scan</label><button onClick={()=>{setThreeD(v=>!v);setLayerMenu(false)}}>{threeD?'Return to 2D map':'Open 3D overview'}</button></div>}
 {hover&&!panelOpen&&!threeD&&<div className="map-hover-preview" role="status"><small>SECTOR {hover.sector}</small><strong>Plot {hover.number}</strong><span className={`badge ${hover.status}`}>{labels[hover.status]}</span>{hover.area!==null&&<span>{hover.area.toLocaleString('en-IN')} sq ft · {(hover.area/9).toFixed(2)} sq yd</span>}{hover.area!==null&&hover.rate!=null&&<span>INR {(hover.area*hover.rate).toLocaleString('en-IN')}</span>}{(hover.area===null||hover.rate==null||hover.status==='unverified')&&<small className="map-hover-note">Some plot details are incomplete.</small>}</div>}
 {error&&<div className="project-load-notice" role="alert">Full project features could not load. <button onClick={retry}>Retry</button></div>}
 <div className="map-attribution">Source layout · boundaries pending survey review</div>
 </section>
}

