import { useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import { ImageOverlay, Marker, Pane, Polygon, Tooltip } from 'react-leaflet'
import { sourcePosition } from '../lib/mapFeatures'
import type { FullProject, Landmark, SourceParcel, SourceSelection, MapColorMode } from '../lib/mapFeatures'
import type { PlotStatus } from '../types'
import { labels, sourceStatus } from '../lib/localStore'
import { parcelNumber } from '../lib/plotDetails'
import artwork from '../data/amenity-artwork.json'

const reviewedSpaceNames=new Map(artwork.areas.flatMap(area=>
 'displayName' in area&&typeof area.displayName==='string'&&area.parcel?[[area.parcel,area.displayName]]:[]))

export function useFullProject(){
 const [project,setProject]=useState<FullProject|null>(null),[error,setError]=useState(false),[attempt,setAttempt]=useState(0)
 useEffect(()=>{const abort=new AbortController();setError(false);fetch('/project/features.json',{signal:abort.signal}).then(r=>{if(!r.ok)throw Error('Unable to load project');return r.json()}).then((value:FullProject)=>{if(value.width!==3458||value.height!==2594||!Array.isArray(value.parcels))throw Error('Invalid project features');setProject({...value,parcels:value.parcels.map(parcel=>{const displayName=reviewedSpaceNames.get(parcel.id);return displayName?{...parcel,displayName}:parcel})})}).catch(e=>{if(e.name!=='AbortError')setError(true)});return()=>abort.abort()},[attempt])
 return {project,error,retry:()=>setAttempt(v=>v+1)}
}
const icons:Record<string,string>={clubhouse:'<path d="M3 11 12 4l9 7M5 10v10h14V10M10 20v-7h4v7"/>',lawn:'<path d="M12 3 5 12h4l-5 5h7v4h2v-4h7l-5-5h4Z"/>',monument:'<path d="m3 9 9-5 9 5ZM5 20h14M6 10v7m6-7v7m6-7v7"/>',waterpark:'<path d="M3 15q3-4 6 0t6 0 6 0M3 20q3-4 6 0t6 0 6 0M7 10V3h7v8"/>'}
const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!))
function placeIcon(place:Landmark,showName:boolean,selected:boolean){const size:[number,number]=[36,36];return L.divIcon({className:`project-place ${selected?'is-selected':''}`,iconSize:size,iconAnchor:[18,18],html:`<span class="place-symbol"><svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icons[place.kind]??icons.monument}</svg></span>${showName?`<span class="place-name">${escape(place.name)}</span>`:''}`})}
const statusColors:Record<PlotStatus,string>={available:'#78a88a',pending_approval:'#79a6c4',token_taken:'#d6b363',sold:'#ce8c80',unverified:'#b9bfba',unavailable:'#aab1ad'}
const illustratedSpaces=new Set(artwork.areas.flatMap(area=>'parcel' in area?[area.parcel]:[]))
function SourceBoundary({parcel,active,status,onSelect,originalStyle,colorMode,artworkVisible,showName}:{artworkVisible:boolean;showName:boolean;colorMode:MapColorMode;originalStyle:boolean;status:PlotStatus;parcel:SourceParcel;active:boolean;onSelect:(s:SourceSelection)=>void}){
 const boundary=useRef<L.Polygon|null>(null)
 const positions=useMemo(()=>parcel.polygon.map(sourcePosition),[parcel])
 const amenity=parcel.featureKind==='space'||parcel.featureKind==='utility'
 const isSpace=parcel.featureKind==='space'
 const showImage=isSpace&&artworkVisible&&illustratedSpaces.has(parcel.id)
 const color=amenity?'#d1dfbf':colorMode==='pdf'?parcel.sourceFill??'#fffcec':statusColors[status]
 const name=parcel.displayName??(parcelNumber(parcel)!==null?'Plot '+parcelNumber(parcel):'Plot')
 const accessibleName=`${name}, ${amenity?'Project amenity':labels[status]}${parcel.sector?', Sector '+parcel.sector:''}`
 useEffect(()=>{boundary.current?.getElement()?.setAttribute('aria-label',accessibleName)},[accessibleName])
 return <Polygon ref={boundary} positions={positions} pathOptions={{className:amenity?'source-space':'source-parcel',color:active?'#214c35':amenity?'#416b43':colorMode==='pdf'?'#68735d':color,weight:active?3:amenity?1.5:.8,fillColor:color,fillOpacity:active?.35:originalStyle?.12:isSpace?(showImage?.02:.92):amenity?.02:colorMode==='pdf'?1:.48}} eventHandlers={{click:()=>onSelect({kind:'parcel',parcel}),add:e=>{const el=e.target.getElement();if(el){el.setAttribute('data-source-id',parcel.id);el.setAttribute('role','button');el.setAttribute('tabindex','0');el.setAttribute('aria-label',accessibleName);el.onkeydown=(event:KeyboardEvent)=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();onSelect({kind:'parcel',parcel})}}}}}}>
  {isSpace&&showName&&!showImage&&<Tooltip permanent direction="center" className="amenity-space-label" interactive={false}>{name}</Tooltip>}
 </Polygon>
}
export function ProjectGeometry({project,selected,zoom,showPlaces,showNames,showWater,showSpaces,showParcels,reference,onSelect,sourceStatuses,showArtwork,originalStyle,colorMode}:{colorMode:MapColorMode;showArtwork:boolean;originalStyle:boolean;sourceStatuses:Record<string,PlotStatus>;project:FullProject;selected:SourceSelection|null;zoom:number;showPlaces:boolean;showNames:boolean;showWater:boolean;showSpaces:boolean;showParcels:boolean;reference:boolean;onSelect:(s:SourceSelection)=>void}){
 const artworkVisible=!reference&&showSpaces&&showArtwork
 return <>
 {!reference&&showParcels&&<ImageOverlay url="/project/parcels.svg" bounds={[[0,0],[project.height,project.width]]} zIndex={2}/>}
 {!reference&&showSpaces&&<ImageOverlay url="/project/spaces.svg" bounds={[[0,0],[project.height,project.width]]} zIndex={3}/>}
 {!reference&&showSpaces&&<ImageOverlay url="/project/landscaping.svg" bounds={[[0,0],[project.height,project.width]]} zIndex={3}/>}
 {artworkVisible&&<Pane name="amenity-artwork" style={{zIndex:405,pointerEvents:'none'}}>
  <ImageOverlay url={artwork.layer} bounds={[[0,0],[project.height,project.width]]} alt="" interactive={false}/>
 </Pane>}
 {!reference&&showWater&&<ImageOverlay url="/project/water.svg" bounds={[[0,0],[project.height,project.width]]} zIndex={4}/>}
 {project.parcels.filter(p=>!p.inventoryId&&p.featureKind!=='block'&&p.featureKind!=='duplicate'&&((p.featureKind==='space'||p.featureKind==='utility')?showSpaces:showParcels)).map(parcel=><SourceBoundary artworkVisible={artworkVisible} showName={!reference&&showNames&&zoom>=.75} colorMode={colorMode} originalStyle={originalStyle} status={sourceStatus(sourceStatuses,parcel.id,parcel.parentId,[...(parcel.aliasIds??[]),...(parcel.inventoryMatchId?[parcel.inventoryMatchId]:[])])} key={parcel.id} parcel={parcel} active={selected?.kind==='parcel'&&selected.parcel.id===parcel.id} onSelect={onSelect}/>)}
 {showPlaces&&project.landmarks.map(place=><Marker key={place.id} position={sourcePosition(place.anchor)} title={place.name} alt={place.name} icon={placeIcon(place,zoom>=1.75,selected?.kind==='landmark'&&selected.landmark.id===place.id)} zIndexOffset={800} eventHandlers={{click:()=>onSelect({kind:'landmark',landmark:place})}}/>)}
 {project.sectors.map(sector=><Marker key={sector.id} position={sourcePosition(sector.anchor)} title={`Sector ${sector.id}${sector.id===6?' · source layout only':''}`} icon={L.divIcon({className:'source-sector-label',iconSize:[100,28],iconAnchor:[50,14],html:`<span>SECTOR ${sector.id}</span>${sector.id===6?'<small>Source layout</small>':''}`})} eventHandlers={{click:()=>onSelect({kind:'sector',sector})}}/>)}
 </>
}
