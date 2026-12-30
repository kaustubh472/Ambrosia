import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import { createPortal } from 'react-dom'
import { ImageOverlay, MapContainer, Pane, Polygon, SVGOverlay, Tooltip, useMap, useMapEvents } from 'react-leaflet'
import { Layers, Minus, Plus, Scan } from 'lucide-react'
import type { Plot, PlotStatus } from '../types'
import 'leaflet/dist/leaflet.css'
import { labels } from '../lib/localStore'
import { parcelFeature, projectBounds, layoutBounds, projectLayers, sourcePosition, sourceSelectionBounds } from '../lib/mapFeatures'
import type { FullProject, MapParcel, SourceSelection, MapColorMode, SourceParcel } from '../lib/mapFeatures'

import { ProjectGeometry, useFullProject } from './ProjectGeometry'
import places from '../data/project-places.json'
import { PlotDetailLabels,SourceAreaLabels } from './PlotDetailLabels'
import { MapCompass } from './MapCompass'
import { Sheet } from './Sheet'
import artwork from '../data/amenity-artwork.json'

const printedArtworkAnnotations=new Set(artwork.printedAnnotations.map(anchor=>anchor.join(',')))
const InteractiveOverview=lazy(()=>import('./InteractiveOverview').then(module=>({default:module.InteractiveOverview})))
const PlotDimensionLabels=lazy(()=>import('./PlotDimensionLabels').then(module=>({default:module.PlotDimensionLabels})))

const colors={available:'#78a88a',pending_approval:'#79a6c4',token_taken:'#d6b363',sold:'#ce8c80',unverified:'#b9bfba',unavailable:'#aab1ad'}
function Controller({selected,sourceSelection,inventorySource,onReady,onZoom,panelOpen}:{inventorySource:SourceParcel|null;selected:Plot|null;sourceSelection:SourceSelection|null;onReady:(m:L.Map)=>void;onZoom:(z:number)=>void;panelOpen:boolean}){
 const map=useMap()
 useMapEvents({zoomend:()=>onZoom(map.getZoom())})
 useEffect(()=>{onReady(map);onZoom(map.getZoom());const resize=()=>{map.invalidateSize();const fitZoom=map.getBoundsZoom(layoutBounds,false,L.point(90,250));map.setMinZoom(Math.floor(fitZoom*4)/4)};resize();const observer=new ResizeObserver(resize);observer.observe(map.getContainer());return()=>observer.disconnect()},[map,onReady,onZoom])
 useEffect(()=>{
  const focus=()=>{
   const feature=selected&&parcelFeature(selected)
   const bounds=sourceSelection?sourceSelectionBounds(sourceSelection):feature?L.latLngBounds(feature.boundary):inventorySource?sourceSelectionBounds({kind:'parcel',parcel:inventorySource}):null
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
 },[map,selected?.id,sourceSelection,inventorySource?.id,panelOpen])
 return null
}
function Parcel({feature,selected,dimmed,zoom,sourceLabelsVisible,onSelect,onHover,originalStyle,colorMode,sourceFill}:{colorMode:MapColorMode;sourceFill?:string;originalStyle:boolean;feature:MapParcel;selected:boolean;dimmed:boolean;zoom:number;sourceLabelsVisible:boolean;onSelect:(p:Plot)=>void;onHover:(p:Plot|null)=>void}){
 const {plot:p,boundary}=feature
 const fill=colorMode==='pdf'?sourceFill??'#fffcec':colors[p.status]
 const stroke=colorMode==='pdf'?'#68735d':colors[p.status]
 return <Polygon positions={boundary} pathOptions={{color:selected?'#214c35':stroke,weight:selected?3:.8,fillColor:fill,fillOpacity:dimmed?.16:selected?.95:originalStyle?.12:colorMode==='pdf'?1:.48}} eventHandlers={{click:()=>onSelect(p),mouseover:e=>{if(matchMedia('(hover:hover)').matches){onHover(p);e.target.setStyle({weight:3,color:'#214c35'});e.target.bringToFront()}},mouseout:e=>{onHover(null);e.target.setStyle({weight:selected?3:1,color:selected?'#214c35':stroke})},add:e=>{const el=e.target.getElement();if(el){el.setAttribute('tabindex','0');el.setAttribute('role','button');el.setAttribute('aria-label',`Sector ${p.sector}, plot ${p.number}, ${labels[p.status]}`);el.onkeydown=(event:KeyboardEvent)=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();onSelect(p)}}}}}}>
 {(zoom>=.6||selected)&&!sourceLabelsVisible&&<Tooltip permanent direction="center" className="parcel-label" interactive={false}>{p.number}</Tooltip>}
 {selected&&sourceLabelsVisible&&<Tooltip permanent direction="top" offset={[0,-12]} className="selected-parcel-label" interactive={false}>Plot {p.number}</Tooltip>}
 </Polygon>
}
export function PlanMap({plots,matchingIds,selected,onSelect,panelOpen,sourceSelection,onSourceSelect,activeSector,onProjectReady,sourceStatuses,colorMode,onColorModeChange,projectDetails}:{projectDetails:FullProject|null;colorMode:MapColorMode;onColorModeChange:(mode:MapColorMode)=>void;plots:Plot[];matchingIds:Set<string>;selected:Plot|null;onSelect:(p:Plot)=>void;panelOpen:boolean;sourceSelection:SourceSelection|null;onSourceSelect:(s:SourceSelection)=>void;activeSector:number;onProjectReady:(p:FullProject)=>void;sourceStatuses:Record<string,PlotStatus>}){
 const [originalStyle,setOriginalStyle]=useState(false),[showArtwork,setShowArtwork]=useState(true),[galleryOpen,setGalleryOpen]=useState(false)
 const [reference,setReference]=useState(false),[threeD,setThreeD]=useState(false),[roads,setRoads]=useState(true),[names,setNames]=useState(true),[layerMenu,setLayerMenu]=useState(false),[zoom,setZoom]=useState(-1),[hover,setHover]=useState<Plot|null>(null)
 const {project:rawProject,error,retry}=useFullProject()
 useEffect(()=>setHover(null),[zoom,panelOpen,activeSector])
 useEffect(()=>{if(rawProject)onProjectReady(rawProject)},[rawProject,onProjectReady])
 const project=projectDetails??rawProject
 const [showDimensions,setShowDimensions]=useState(true)
 const [showPlaces,setShowPlaces]=useState(true),[showWater,setShowWater]=useState(true),[showSpaces,setShowSpaces]=useState(true),[showParcels,setShowParcels]=useState(true),[showAreas,setShowAreas]=useState(true),[fitSector,setFitSector]=useState(activeSector)
 const previousSector=useRef(activeSector)
 const map=useRef<L.Map|null>(null)
 const ready=useCallback((m:L.Map)=>{if(map.current===m)return;map.current=m;m.fitBounds(layoutBounds,{paddingTopLeft:[25,135],paddingBottomRight:[65,115],animate:false})},[])
 const features=useMemo(()=>plots.map(parcelFeature).filter((p):p is MapParcel=>!!p),[plots])
 const inventorySource=selected?project?.parcels.find(p=>p.inventoryMatchId===selected.id)??null:null
 const geometrySelection:SourceSelection|null=sourceSelection??(inventorySource?{kind:'parcel',parcel:inventorySource}:null)
 const dimensionSelection=geometrySelection?.kind==='parcel'?geometrySelection.parcel:selected?project?.parcels.find(p=>p.inventoryId===selected.id||p.inventoryMatchId===selected.id)??null:null
 const sourceFills=useMemo(()=>new Map(project?.parcels.filter(p=>p.inventoryId).map(p=>[p.inventoryId,p.sourceFill])??[]),[project])
 const sourceLabelsVisible=showParcels&&names&&zoom>=-.6&&!reference&&!originalStyle
 const mapLabels:FullProject['labels']=project?.labels??projectLayers.labels.map(l=>({...l,sourceText:l.text}))
 function fit(bounds:L.LatLngBoundsExpression){
  setHover(null)
  setThreeD(false)
  const phone=matchMedia('(max-width:767px)').matches
  const container=map.current?.getContainer().getBoundingClientRect()
  const panel=document.querySelector('.selection-panel')?.getBoundingClientRect()
  const bottom=phone&&panelOpen&&panel&&container?Math.max(115,container.bottom-panel.top+20):115
  const right=!phone&&panelOpen&&panel&&container?container.right-panel.left+70:phone?65:60
  map.current?.fitBounds(bounds,{paddingTopLeft:[30,135],paddingBottomRight:[right,bottom],animate:!matchMedia('(prefers-reduced-motion:reduce)').matches})
 }
 function sectorBounds(id:number):L.LatLngBoundsExpression{
  const memberPlots=project?.parcels.filter(p=>p.sector===id&&p.featureKind==='plot'&&p.polygon?.length)
  const points=memberPlots?.flatMap(p=>p.polygon??[])??[]
  if(points.length){
   const xs=points.map(point=>point[0]),ys=points.map(point=>point[1])
   const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys)
   const xPad=Math.max(18,(right-left)*.04),yPad=Math.max(18,(bottom-top)*.04)
   return [sourcePosition([left-xPad,top-yPad]),sourcePosition([right+xPad,bottom+yPad])]
  }
  const sector=places.sectors.find(s=>s.id===id)
  return sector?[sourcePosition(sector.bounds.slice(0,2)),sourcePosition(sector.bounds.slice(2,4))]:layoutBounds
 }
 function fitSectorMap(id:number){fit(sectorBounds(id))}
 useEffect(()=>{
  setFitSector(activeSector)
  const changed=previousSector.current!==activeSector
  previousSector.current=activeSector
  if(changed&&!selected&&!sourceSelection)fitSectorMap(activeSector)
 },[activeSector,selected?.id,sourceSelection,project])
 return <section className={`plan-map ${panelOpen?'has-selection':''}`} aria-label="Interactive project plot map">
 <MapContainer crs={L.CRS.Simple} bounds={layoutBounds} maxBounds={layoutBounds} maxBoundsViscosity={1} minZoom={-4} maxZoom={4} zoomControl={false} attributionControl={false} zoomSnap={.25}>
 <Controller selected={selected} sourceSelection={sourceSelection} inventorySource={inventorySource} panelOpen={panelOpen} onReady={ready} onZoom={setZoom}/>
 {originalStyle&&<ImageOverlay url="/project/original-layout.webp" bounds={projectBounds} opacity={1}/>}
 {reference&&<ImageOverlay url="/layout-full.jpg" bounds={projectBounds} opacity={1}/>}
 <Pane name="map-annotations" style={{zIndex:440,pointerEvents:'none'}}><SVGOverlay bounds={projectBounds} pane="map-annotations" attributes={{viewBox:`0 0 ${projectLayers.width} ${projectLayers.height}`,preserveAspectRatio:'none'}} interactive={false}>
 
 {names&&!reference&&!originalStyle&&mapLabels.filter(l=>l.kind!=='sector'&&zoom>=(l.kind==='annotation'?.5:-1.5)&&!(project&&showSpaces&&showArtwork&&l.kind==='annotation'&&printedArtworkAnnotations.has(`${l.x},${l.y}`))).map((l,i)=><text key={i} x={l.x} y={l.y} transform={`rotate(${l.angle} ${l.x} ${l.y})`} textAnchor="middle" dominantBaseline="middle" data-map-label-kind={l.kind} fontSize={l.kind==='annotation'?Math.min(14,l.sourceSize??7):Math.min(18,11/Math.pow(2,zoom))} fontWeight="700" fill={l.needsReview?'#9a662c':l.kind==='road'?'#fff':'#42533c'} paintOrder="stroke" stroke={l.kind==='road'?'#4d554c':'#edf1e8'} strokeWidth={l.kind==='road'?2:1.2}>{l.text}</text>)}
 </SVGOverlay></Pane>
 {project&&<ProjectGeometry colorMode={colorMode} sourceStatuses={sourceStatuses} showArtwork={showArtwork} originalStyle={originalStyle||reference} project={project} selected={geometrySelection} zoom={zoom} showPlaces={showPlaces} showNames={names} showWater={showWater} showSpaces={showSpaces} showParcels={showParcels} reference={reference||originalStyle} onSelect={onSourceSelect}/>}
 {!reference&&!originalStyle&&roads&&<Pane name="road-surfaces" style={{zIndex:420,pointerEvents:'none'}}><SVGOverlay bounds={projectBounds} pane="road-surfaces" attributes={{viewBox:`0 0 ${projectLayers.width} ${projectLayers.height}`,preserveAspectRatio:'none'}} interactive={false}><path d={projectLayers.roadPath} fill="#7d847a" fillRule="evenodd"/></SVGOverlay></Pane>}
 <Pane name="source-labels" style={{zIndex:450,pointerEvents:'none'}}>{sourceLabelsVisible&&<ImageOverlay url="/project/plot-labels.svg" bounds={projectBounds} pane="source-labels"/>}</Pane>
 <Pane name="source-areas" style={{zIndex:451,pointerEvents:'none'}}>{showParcels&&showAreas&&zoom>=.5&&!reference&&!originalStyle&&<SourceAreaLabels project={project}/>}</Pane>
 <Pane name="plot-detail-labels" style={{zIndex:452,pointerEvents:'none'}}>{project&&showParcels&&!reference&&!originalStyle&&<PlotDetailLabels project={project} numbers={sourceLabelsVisible}/>}</Pane>
 <Pane name="plot-dimensions" style={{zIndex:453,pointerEvents:'none'}}>{project&&showParcels&&showDimensions&&!reference&&!originalStyle&&(dimensionSelection||zoom>=.5)&&<Suspense fallback={null}><PlotDimensionLabels project={project} zoom={zoom} numbers={sourceLabelsVisible} areas={showAreas&&zoom>=.5} selected={dimensionSelection}/></Suspense>}</Pane>
 {showParcels&&features.map(feature=><Parcel colorMode={colorMode} sourceFill={sourceFills.get(feature.plot.id)} originalStyle={originalStyle||reference} key={feature.plot.id} feature={feature} selected={selected?.id===feature.plot.id} dimmed={!matchingIds.has(feature.plot.id)} zoom={zoom} sourceLabelsVisible={sourceLabelsVisible} onSelect={onSelect} onHover={setHover}/>)}
 {hover?.polygon&&<Polygon positions={parcelFeature(hover)!.boundary} interactive={false} pathOptions={{className:'lifted-map-plot',color:'#fff0bd',weight:2,fillColor:colorMode==='pdf'?sourceFills.get(hover.id)??'#fffcec':colors[hover.status],fillOpacity:.85}}/>}
 </MapContainer>
 {!layerMenu&&!threeD&&<MapCompass northAngle={project?.compass?.northAngle??0}/>}
 {galleryOpen&&createPortal(<Sheet title="Amenities gallery" onClose={()=>setGalleryOpen(false)}><p className="form-intro">From the project brochure</p><div className="amenities-gallery">{project?.gallery?.map(item=><figure key={item.id}><img src={item.image} alt={item.name} loading="lazy"/><figcaption>{item.name}</figcaption></figure>)}</div><h3>Illustrative amenity photos</h3><p className="form-intro">These online photos illustrate green spaces and activities. They are not photographs of this project.</p><div className="amenities-gallery">{Object.entries(artwork.photos).map(([id,photo])=><figure key={id}><img src={photo.src} alt={`Illustrative ${id.replaceAll('-',' ')} photo`} loading="lazy"/><figcaption><a href={photo.sourceUrl} target="_blank" rel="noreferrer">{photo.credit} / Pexels · Photo source</a></figcaption></figure>)}</div></Sheet>,document.body)}
 {threeD&&<Suspense fallback={null}><InteractiveOverview plots={plots} selected={selected} onSelect={p=>{setThreeD(false);onSelect(p)}}/></Suspense>}
 <div className="map-fit-controls"><button className="map-button" onClick={()=>fitSectorMap(fitSector)}><Scan size={16}/> Fit sector {fitSector}</button><select className="fit-sector-select" aria-label="Sector to fit" value={fitSector} onChange={e=>{const id=Number(e.target.value);setFitSector(id);fitSectorMap(id)}}>{places.sectors.map(s=><option key={s.id} value={s.id}>Sector {s.id}{s.id===6?' (source)':''}</option>)}</select><button className="map-button" onClick={()=>fit(layoutBounds)}>Fit project</button></div>
 <div className="map-tools">{!threeD&&<><button aria-label="Zoom in" onClick={()=>map.current?.zoomIn()}><Plus size={20}/></button><button aria-label="Zoom out" onClick={()=>map.current?.zoomOut()}><Minus size={20}/></button></>}<button aria-label="Map layers" aria-expanded={layerMenu} onClick={()=>setLayerMenu(v=>!v)}><Layers size={20}/></button></div>
 {layerMenu&&<div className="map-layer-menu"><strong>Map layers</strong><label className="map-color-control">Plot colors<select aria-label="Plot colors" value={colorMode} onChange={e=>onColorModeChange(e.target.value as MapColorMode)}><option value="pdf">PDF colors</option><option value="availability">Availability</option></select></label><label><input type="checkbox" checked={showParcels} onChange={e=>setShowParcels(e.target.checked)}/> Plot boundaries</label><label><input type="checkbox" checked={showPlaces} onChange={e=>setShowPlaces(e.target.checked)}/> Project landmarks</label><label><input type="checkbox" checked={showWater} onChange={e=>setShowWater(e.target.checked)}/> Canals & water</label><label><input type="checkbox" checked={showSpaces} onChange={e=>setShowSpaces(e.target.checked)}/> Named spaces</label><label><input type="checkbox" checked={roads} onChange={e=>setRoads(e.target.checked)}/> Source road surfaces</label><label><input type="checkbox" checked={names} onChange={e=>setNames(e.target.checked)}/> Road & sector labels</label><label><input type="checkbox" checked={showDimensions} onChange={e=>setShowDimensions(e.target.checked)}/> Plot dimensions (ft)</label><label><input type="checkbox" checked={showAreas} onChange={e=>setShowAreas(e.target.checked)}/> Printed areas (sq ft)</label><label><input type="checkbox" checked={showArtwork} onChange={e=>setShowArtwork(e.target.checked)}/> Amenity artwork</label><label><input type="checkbox" checked={originalStyle} onChange={e=>{setOriginalStyle(e.target.checked);setReference(false)}}/> Original PDF appearance</label><label><input type="checkbox" checked={reference} onChange={e=>{setReference(e.target.checked);setOriginalStyle(false);setThreeD(false)}}/> Source scan</label><button disabled={!project?.gallery?.length} onClick={()=>{setGalleryOpen(true);setLayerMenu(false)}}>Amenities gallery</button><button onClick={()=>{setThreeD(v=>!v);setLayerMenu(false)}}>{threeD?'Return to 2D map':'Open 3D overview'}</button></div>}
 {hover&&!panelOpen&&!threeD&&<div className="map-hover-preview" role="status"><small>SECTOR {hover.sector}</small><strong>Plot {hover.number}</strong><span className={`badge ${hover.status}`}>{labels[hover.status]}</span>{hover.area!==null&&<span>{hover.area.toLocaleString('en-IN')} sq ft · {(hover.area/9).toFixed(2)} sq yd</span>}{hover.area!==null&&hover.rate!=null&&<span>INR {(hover.area*hover.rate).toLocaleString('en-IN')}</span>}{(hover.area===null||hover.rate==null||hover.status==='unverified')&&<small className="map-hover-note">Some plot details are incomplete.</small>}</div>}
 {error&&<div className="project-load-notice" role="alert">Full project features could not load. <button onClick={retry}>Retry</button></div>}
 <div className="map-attribution">Whole project · areas in sq ft · zoom in for details{showArtwork&&showSpaces&&!reference&&!originalStyle&&<> · <button className="map-photo-credits" onClick={()=>setGalleryOpen(true)}>Illustrative photos · credits</button></>}</div>
 </section>
}

