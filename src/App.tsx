import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowRight, Check, ChevronDown, ClipboardList, Download, Grid2X2, Layers, LayoutDashboard, Map, MoreHorizontal, Search, SlidersHorizontal, Upload, X } from 'lucide-react'
import { PlanMap } from './components/PlanMap'
import { Sheet } from './components/Sheet'
import { PlotDetailsEditor } from './components/PlotDetailsEditor'
import { canEditParcel,parcelArea,parcelNumber,resolveParcelDetails,validCorrection } from './lib/plotDetails'
import type { PlotCorrection } from './lib/plotDetails'
import { SourceFeaturePanel } from './components/SourceFeaturePanel'
import { LandmarkArtwork } from './components/LandmarkArtwork'
import places from './data/project-places.json'
import type { FullProject, SourceSelection, SourceParcel, MapColorMode } from './lib/mapFeatures'
import { SelectionPanel } from './components/SelectionPanel'
import { labels, loadData, parseBrowserBackup, storageKey, sourcePlots, sourceStatus, inventoryPlotStatus, quotedTotal, withLocalStatus, addLocalBooking, createLocalPlot, plainLabels, decideLocalBooking, editLocalBooking } from './lib/localStore'
import type { LocalData } from './lib/localStore'
import { inr, sharedConfigured, useSharedBooking } from './lib/sharedBooking'
import { AuditHistory, OfficeAccount, OfficePlotForm, OfficeRequests, RecentActivity, StaffAdmin } from './components/SharedBookings'
import { useSharedRoom } from './lib/sharedRoom'
import type { RoomState } from './lib/sharedRoom'
import type { SharedPlot } from './lib/sharedBooking'
import type { DimensionOverride } from './lib/dimensions'
import { LocalPlotForm, LocalRequests } from './components/LocalBookings'
import type { LocalPlotShape } from './components/LocalBookings'
import { DimensionEditSheet, DimensionBulkSheet } from './components/DimensionEditor'
import { PublicBookingSheet } from './components/PublicBookingSheet'
import { supabase } from './lib/supabase'

import type { ImportRow } from './lib/importExcel'
import type { Plot, PlotStatus } from './types'
import { MeasurementDetails } from './components/MeasurementDetails'
import { getMeasurement } from './lib/measurements'
import { sectors } from './lib/sectors'

const SourceReview=lazy(()=>import('./components/SourceReview').then(m=>({default:m.SourceReview})))
type Screen='map'|'plots'|'requests'|'more'|'overview'|'sources'|'audit'
type Dialog='details'|'booking'|'verify'|'filters'|'import'|'restore'|'sectors'|null
type BookingGate={plotId:string;status:PlotStatus;total:number|null;canVerify:boolean;active:{id:string}|null}
const navigation=[{id:'map',title:'Map',icon:Map},{id:'plots',title:'Plots',icon:Grid2X2},{id:'requests',title:'Requests',icon:Layers},{id:'more',title:'More',icon:MoreHorizontal}] as const
export default function App(){
 const [data,setData]=useState(loadData),[screen,setScreen]=useState<Screen>('map'),[dialog,setDialog]=useState<Dialog>(null),[selectedId,setSelectedId]=useState<string|null>(null),[query,setQuery]=useState(''),[status,setStatus]=useState('all'),[minArea,setMinArea]=useState(''),[maxArea,setMaxArea]=useState(''),[page,setPage]=useState(1),[notice,setNotice]=useState(''),[rows,setRows]=useState<ImportRow[]>([])
 const [maxPrice,setMaxPrice]=useState('')
 const [restoreData,setRestoreData]=useState<LocalData|null>(null)
 const [localCreate,setLocalCreate]=useState<{plot:LocalPlotShape;sector:number;mirrorIds:string[];sourceRef?:string}|null>(null)
 const [pinPrompt,setPinPrompt]=useState<{title:string;run:(pin:string)=>Promise<unknown>;error:string}|null>(null)
 async function runManager(title:string,fn:(pin:string)=>Promise<unknown>){
  try{await fn(room.pin)}
  catch(error){const message=error instanceof Error?error.message:'Could not complete this action.'
   if(/PIN/i.test(message))setPinPrompt({title,run:fn,error:''})
   else throw error}
 }
 const office=useSharedBooking()
 const room=useSharedRoom()
 const roomState:RoomState|null=room.active?room.state:null
 const publicPlots=office.publicPlots
 const publicDimensions=office.publicDimensions
 const officeDimensionMap=useMemo(()=>new globalThis.Map((office.snapshot?.dimensions??[]).map(d=>[d.plot_id,{a:d.dim_a_ft,b:d.dim_b_ft}])),[office.snapshot?.dimensions])
 const canEditDimensions=sharedConfigured?office.snapshot?.role==='admin':data.role==='admin'
 const dimensionOverrideFor=(id?:string)=>{if(!id)return undefined
  if(sharedConfigured){const o=officeDimensionMap.get(id);if(o)return o;return publicDimensions.get(id)??undefined}
  return data.dimensionOverrides?.[id]}
 const [dimEdit,setDimEdit]=useState<{plot:LocalPlotShape;initial?:DimensionOverride}|null>(null)
 const [dimBulk,setDimBulk]=useState(false)
 async function saveDimensionOverride(id:string,aFt:number,bFt:number){
  if(sharedConfigured&&supabase){
   const{error}=await supabase.from('amh_dimensions').upsert({plot_id:id,dim_a_ft:aFt,dim_b_ft:bFt,source:'manual'})
   if(error)throw new Error(error.message)
   office.refresh?.();setNotice('Dimensions saved to the shared database.')
  }else{
   setData(v=>({...v,dimensionOverrides:{...v.dimensionOverrides,[id]:{a:aFt,b:bFt,kind:'manual',updated:new Date().toISOString().slice(0,10)}}}))
   setNotice('Dimensions saved on this device.')
  }
 }
 function openDimensionEdit(plot:LocalPlotShape){setDimEdit({plot,initial:dimensionOverrideFor(plot.id)})}
 const officePlots=useMemo(()=>new globalThis.Map(office.snapshot?.plots.map(plot=>[plot.id,plot])),[office.snapshot?.plots])
 const [officePlotId,setOfficePlotId]=useState<string|null>(null),[highlightRequest,setHighlightRequest]=useState<string|null>(null)
 const [featureSelection,setSelectedFeature]=useState<SourceSelection|null>(null),[sourceProject,setFullProject]=useState<FullProject|null>(null)
 const [editingParcelId,setEditingParcelId]=useState<string|null>(null)
 const fullProject=useMemo(()=>{if(!sourceProject)return null;const inventory=new globalThis.Map(data.plots.map(p=>[p.id,p]));return {...sourceProject,parcels:sourceProject.parcels.map(p=>resolveParcelDetails(p,inventory,data.plotCorrections??{}))}},[sourceProject,data.plots,data.plotCorrections])
 const inventorySources=useMemo(()=>new globalThis.Map(fullProject?.parcels.flatMap(p=>{const id=p.inventoryId??p.inventoryMatchId;return id?[[id,p] as const]:[]})??[]),[fullProject])
 const selectedFeature=useMemo(()=>featureSelection?.kind==='parcel'?{...featureSelection,parcel:fullProject?.parcels.find(p=>p.id===featureSelection.parcel.id)??featureSelection.parcel}:featureSelection,[featureSelection,fullProject])
 const editingParcel=fullProject?.parcels.find(p=>p.id===editingParcelId)??null
 const resolvedSourcePlots=useMemo(()=>sourcePlots.map(p=>{const source=inventorySources.get(p.id);return source?{...p,area:parcelArea(source)}:p}),[inventorySources])
 const [mapColorMode,setMapColorMode]=useState<MapColorMode>('pdf')
 const close=useCallback(()=>{setDialog(null);setSelectedId(null);setSelectedFeature(null);setEditingParcelId(null);setOfficePlotId(null);setRestoreData(null);setHighlightRequest(null);setLocalCreate(null)},[])
 useEffect(()=>{try{localStorage.setItem(storageKey,JSON.stringify(data))}catch{setNotice('Could not save changes. Browser storage is full or unavailable. Download a backup.')}},[data])
 useEffect(()=>setPage(1),[query,status,minArea,maxArea,maxPrice])
 const roomPlots=useMemo(()=>{if(!roomState)return null;const m=new globalThis.Map<string,{area:number|null;rate:number|null;status:PlotStatus}>()
  for(const p of data.plots)m.set(p.id,{area:p.area,rate:p.rate??null,status:roomState.statuses[p.id]??p.status})
  for(const[id,d]of Object.entries(roomState.details)){const cur=m.get(id);if(cur)m.set(id,{area:d.area??cur.area,rate:d.rate??cur.rate,status:cur.status})}
  return m},[roomState,data.plots])
 const inventoryPlots=useMemo(()=>data.plots.map(p=>{
  const officePlot=officePlots.get(p.id)??publicPlots.get(p.id)
  const roomPlot=roomPlots?.get(p.id)
  const source=inventorySources.get(p.id)
  const area=source?.hasCorrection&&data.plotCorrections?.[source.id]?.areaSqFt!==undefined?parcelArea(source):p.area
  return {...p,area:officePlot?.area??roomPlot?.area??area,rate:sharedConfigured?officePlot?.rate??null:roomPlot?.rate??p.rate??null,status:sharedConfigured?officePlot?.status??'unverified':roomPlot?.status??inventoryPlotStatus(data.sourceStatuses,p)}
 }),[data,inventorySources,officePlots,roomPlots])
 const officePlotForId=(id:string):SharedPlot|undefined=>{
  const row=officePlots.get(id)
  if(row)return row
  const pub=publicPlots.get(id)
  if(!pub)return undefined
  const seed=inventoryPlots.find(x=>x.id===id)
  const total=pub.area!=null&&pub.rate!=null?pub.area*pub.rate:null
  return {id,status:pub.status,area:pub.area??seed?.area??null,rate:pub.rate??seed?.rate??null,total,facing:null,road_width_ft:null,corner:null,park_facing:null}
 }
 const mapSourceStatuses=useMemo(()=>sharedConfigured
  ? Object.fromEntries(office.snapshot?.plots.map(p=>[p.id,p.status])??[])
  : roomState ? {...data.sourceStatuses,...roomState.statuses} : {...data.sourceStatuses,...Object.fromEntries(data.plots.map(p=>[p.id,p.status]))},[data,office.snapshot?.plots,roomState])
 const activeSector=data.activeSector
 const sector=sectors.find(s=>s.id===activeSector)!
 const sectorPlots=inventoryPlots.filter(p=>p.sector===activeSector)
 const selected=inventoryPlots.find(p=>p.id===selectedId)??resolvedSourcePlots.find(p=>p.id===selectedId)??null
 const selectedEditSource=selected?inventorySources.get(selected.id):undefined
 const demoAdmin=!sharedConfigured&&data.role==='admin'
 const selectedCanEdit=demoAdmin&&selectedEditSource&&canEditParcel(selectedEditSource)
 const selectedOfficePlot=selected?(sharedConfigured?officePlotForId(selected.id):undefined):undefined
 const sourceParcel=selectedFeature?.kind==='parcel'?selectedFeature.parcel:null
 const sourceOfficePlot=sourceParcel&&sharedConfigured?officePlotForId(sourceParcel.inventoryId??sourceParcel.inventoryMatchId??''):undefined
 const sourceDisplayStatus=sourceParcel?(sharedConfigured
  ? sourceOfficePlot?.status??'unverified'
  : sourceStatus(mapSourceStatuses,sourceParcel.id,sourceParcel.parentId,[...(sourceParcel.aliasIds??[]),...(sourceParcel.inventoryMatchId?[sourceParcel.inventoryMatchId]:[])])):undefined
 const officePlot=officePlotId&&sharedConfigured?officePlots.get(officePlotId):undefined
 const localPlot=officePlotId&&!sharedConfigured?inventoryPlots.find(p=>p.id===officePlotId)??undefined:undefined
 const plotRequestHistory=selectedOfficePlot&&office.snapshot?office.snapshot.requests.filter(r=>r.plot_id===selectedOfficePlot.id):[]
 const localGateFor=(id:string|null|undefined):BookingGate|null=>{if(!id)return null
  const plot=inventoryPlots.find(x=>x.id===id);if(!plot)return null
  if(roomState){const detail=roomState.details[id]
   const total=detail?.area!=null&&detail?.rate!=null?detail.area*detail.rate:null
   const active=roomState.bookings.find(b=>b.plotId===id&&['pending_approval','token_taken','sold'].includes(b.status))??null
   return {plotId:plot.id,status:plot.status,total,canVerify:data.role==='admin',active:active?{id:active.id}:null}}
  const active=data.bookings.find(b=>b.plotId===plot.id&&['pending_approval','token_taken','sold'].includes(b.status))??null
  return {plotId:plot.id,status:plot.status,total:quotedTotal(plot),canVerify:data.role==='admin',active:active?{id:active.id}:null}}
 const officeGateFor=(plot?:typeof selectedOfficePlot):BookingGate|null=>{if(!sharedConfigured||!plot)return null;const active=office.snapshot?.requests.find(r=>r.plot_id===plot.id&&['pending_approval','token_taken','sold'].includes(r.status))??null;return {plotId:plot.id,status:plot.status,total:plot.total,canVerify:office.snapshot?.role==='admin',active:active?{id:active.id}:null}}
 function openRequestFor(id:string,plotId:string){const sectorId=Number(plotId.split('-')[0]);if(activeSector!==sectorId)switchSector(sectorId);setHighlightRequest(id);setScreen('requests')}
 const openOfficePlot=(id:string,mode:'booking'|'verify')=>{setOfficePlotId(id);setDialog(mode)}
 const plotActions=(gate:BookingGate|null)=>{if(!gate)return null;const preview=!sharedConfigured
  const staffView=sharedConfigured&&!!office.snapshot
  const anon=sharedConfigured&&!office.snapshot
  const openBooking=preview||anon
  const bookable=!['pending_approval','token_taken','sold','unavailable'].includes(gate.status)
  const label=openBooking?'Book this plot':'Book token'
  return <>
  {bookable&&<button className="primary full" onClick={()=>openOfficePlot(gate.plotId,'booking')}>{label} <ArrowRight size={17}/></button>}
  {gate.canVerify&&['unverified','available','unavailable'].includes(gate.status)&&<button className="secondary full" onClick={()=>openOfficePlot(gate.plotId,'verify')}>Verify availability &amp; price</button>}
  {gate.active&&<button className="secondary full" onClick={()=>openRequestFor(gate.active!.id,gate.plotId)}>View request <ArrowRight size={17}/></button>}
  {gate.status==='unverified'&&!gate.canVerify&&staffView&&<span className="plot-note">Awaiting admin verification before booking</span>}
  {gate.status==='unavailable'&&<span className="plot-note">This plot is marked unavailable for booking</span>}
  {preview&&<span className="plot-note">Bookings and decisions stay on this device; the office database is separate.</span>}
 </>}
 const selectedGate=selected?(sharedConfigured?officeGateFor(selectedOfficePlot):localGateFor(selected.id)):null
 const plotFooter=selected&&(selectedGate||selectedCanEdit)
  ? <div className="plot-detail-actions">{plotActions(selectedGate)}{selectedCanEdit&&<button className="secondary full" onClick={()=>setEditingParcelId(selectedEditSource!.id)}>Edit plot details</button>}</div>
  : undefined
 const localHistory=selected&&!sharedConfigured?data.bookings.filter(b=>b.plotId===selected.id):[]
 const parcelInventoryId=(parcel:SourceParcel):string|null=>{
  if(sharedConfigured)return parcel.inventoryId??parcel.inventoryMatchId??null
  const linked=parcel.inventoryId??parcel.inventoryMatchId
  if(linked&&data.plots.some(p=>p.id===linked))return linked
  if(parcel.id&&data.plots.some(p=>p.id===parcel.id))return parcel.id
  const derived=parcel.sector!=null&&parcel.number!=null?`${parcel.sector}-${parcel.number}`:null
  if(derived&&data.plots.some(p=>p.id===derived))return derived
  if(roomState&&derived&&derived in roomState.statuses)return derived
  return null
 }
 const sourceGate=sourceParcel?(sharedConfigured?officeGateFor(sourceOfficePlot):localGateFor(parcelInventoryId(sourceParcel))):null
 const sourceCreate=sourceParcel&&!sharedConfigured&&!sourceGate&&sourceParcel.featureKind==='plot'&&sourceParcel.sector!=null&&sourceParcel.sector<=5&&sourceParcel.number!=null&&!data.plots.some(p=>p.id===`${sourceParcel.sector}-${sourceParcel.number}`)?sourceParcel:null
 function openBookFromParcel(parcel:SourceParcel){const id=`${parcel.sector}-${parcel.number}`;setLocalCreate({plot:{id,number:parcel.number!,status:'unverified',area:parcelArea(parcel),rate:null},sector:parcel.sector!,mirrorIds:[parcel.id,...(parcel.parentId?[parcel.parentId]:[]),...(parcel.aliasIds??[])],sourceRef:parcel.sourceRef});setOfficePlotId(id);setDialog('booking')}
 const knownIds=new Set(sectorPlots.map(p=>p.id))
 const withinBudget=(id:string)=>!maxPrice||(officePlots.get(id)?.total??Infinity)<=Number(maxPrice)
 const contextPlots=activeSector===5&&!maxPrice?resolvedSourcePlots.filter(p=>!knownIds.has(p.id)&&(!query||String(p.number).includes(query.trim()))&&(status==='all'||status===p.status)&&(!minArea||(p.area!==null&&p.area>=Number(minArea)))&&(!maxArea||(p.area!==null&&p.area<=Number(maxArea)))):[]
 const visible=inventoryPlots.filter(p=>withinBudget(p.id)&&p.sector===activeSector&&(!query||String(p.number).includes(query.trim()))&&(status==='all'||p.status===status)&&(!minArea||(p.area!==null&&p.area>=Number(minArea)))&&(!maxArea||(p.area!==null&&p.area<=Number(maxArea))))
 const filterCount=Number(status!=='all')+Number(!!minArea)+Number(!!maxArea)+Number(!!maxPrice)
 function switchSector(id:number){setData(v=>({...v,activeSector:id}));setQuery('');setStatus('all');setMinArea('');setMaxArea('');setMaxPrice('');setPage(1);setSelectedId(null);setSelectedFeature(null);setEditingParcelId(null);setDialog(null);if(screen==='map')setScreen('map');else if(screen==='plots')setScreen('plots')}
 function selectPlot(p:Plot){setSelectedFeature(null);if(p.sector!==activeSector){setData(v=>({...v,activeSector:p.sector}));setQuery('')}setSelectedId(p.id);setDialog('details')}
 function savePlotDetails(id:string,value:PlotCorrection){
  const parcel=fullProject?.parcels.find(p=>p.id===id)
  if(!demoAdmin||!parcel||!canEditParcel(parcel))return
  const correction=validCorrection(value)
  if(!parcel.canEditNumber)delete correction.number
  if(!parcel.canEditArea)delete correction.areaSqFt
  setData(current=>{const plotCorrections={...current.plotCorrections};if(Object.keys(correction).length)plotCorrections[id]=correction;else delete plotCorrections[id];return {...current,plotCorrections}})
  setEditingParcelId(null);setNotice('Plot details saved on this device.')
 }
 function backup(){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='amh-local-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 async function prepareRestore(file?:File){
  if(!file)return
  try{
   if(file.size>8_000_000)throw new Error('The backup is too large for browser storage.')
   setRestoreData(parseBrowserBackup(await file.text()))
   setDialog('restore')
  }catch(error){setNotice(error instanceof SyntaxError?'Choose a valid browser backup JSON file.':error instanceof Error?error.message:'Could not read the backup.')}
 }
 function restoreBackup(){
  if(!restoreData||sharedConfigured)return
  const restored={...restoreData,role:data.role}
  try{localStorage.setItem(storageKey,JSON.stringify(restored))}
  catch{setNotice('Could not restore the backup. Browser storage is full or unavailable.');return}
  setData(restored)
  close()
  setNotice('Browser backup restored.')
 }
 async function importFile(file?:File){if(!file)return;try{const {previewInventory}=await import('./lib/importExcel');setRows(await previewInventory(file));setDialog('import')}catch{setNotice('Unable to read that spreadsheet. Choose a valid Excel workbook.')}}
 function importRows(){const good=rows.filter(r=>r.errors.length===0&&r.status);setData(v=>{const map=new globalThis.Map(v.plots.map(p=>[p.id,p]));for(const r of good){const id=`${r.sector}-${r.plotNumber}`,prior=map.get(id);map.set(id,{...sourcePlots.find(p=>p.id===id),...prior,id,sector:r.sector,number:r.plotNumber,area:r.area,status:prior?.status??r.status??'unverified'})}return {...v,plots:[...map.values()]}});close();setNotice(`${good.length} rows saved. Existing booking statuses were preserved.`)}
 const mapPlots=useMemo(()=>{const all=new globalThis.Map(resolvedSourcePlots.map(p=>[p.id,p]));for(const p of inventoryPlots)if(p.sector===5)all.set(p.id,p);return [...all.values()]},[inventoryPlots,resolvedSourcePlots])
 const matchingIds=new Set([...visible,...contextPlots].map(p=>p.id))
 const searchParts=query.trim().match(/^(?:sector\s*)?([1-6])\s*(?:[-/:,]|\s+(?:plot\s*)?)\s*(\d+)$/i)
 const searchSector=searchParts?Number(searchParts[1]):activeSector
 const searchNumber=searchParts?searchParts[2]:query.trim().replace(/^plot\s*/i,'')
 const searchMatches=query.trim()?[...inventoryPlots,...resolvedSourcePlots.filter(p=>!inventoryPlots.some(x=>x.id===p.id))].filter(p=>withinBudget(p.id)&&p.sector===searchSector&&String(p.number).includes(searchNumber)&&(status==='all'||p.status===status)&&(!minArea||(p.area!==null&&p.area>=Number(minArea)))&&(!maxArea||(p.area!==null&&p.area<=Number(maxArea)))):[]
 function selectFeature(feature:SourceSelection){if(feature.kind==='parcel'&&feature.parcel.sector&&feature.parcel.sector<=5)setData(v=>({...v,activeSector:feature.parcel.sector!}));setSelectedFeature(feature);setSelectedId(null);setDialog(null);setQuery('');setScreen('map')}
 const placeQuery=query.trim().toLowerCase()
 const landmarkMatches=placeQuery?places.landmarks.filter(p=>placeQuery.split(/\s+/).every(word=>p.name.toLowerCase().includes(word))):[]
 const sectorMatches=placeQuery?places.sectors.filter(s=>placeQuery.replace(/\s/g,'')===`sector${s.id}`):[]
 const sourceMatches=placeQuery&&!maxPrice?(fullProject?.parcels??[]).filter(p=>{
  const number=parcelNumber(p),area=parcelArea(p)
  return !p.inventoryId&&!p.inventoryMatchId&&p.featureKind!=='block'&&p.featureKind!=='duplicate'&&((p.displayName?.toLowerCase().includes(placeQuery))||(number!==null&&/^\d+$/.test(searchNumber)&&String(number)===searchNumber&&(!searchParts||p.sector===searchSector)))&&(status==='all'||sourceStatus(mapSourceStatuses,p.id,p.parentId,[...(p.aliasIds??[]),...(p.inventoryMatchId?[p.inventoryMatchId]:[])])===status)&&(!minArea||(area!==null&&area>=Number(minArea)))&&(!maxArea||(area!==null&&area<=Number(maxArea)))
 }):[]
 const resultCount=searchMatches.length+landmarkMatches.length+sectorMatches.length+sourceMatches.length
 function chooseResult(p:Plot){if(p.sector!==activeSector)switchSector(p.sector);setQuery('');selectPlot(p)}
 const headerTitle=screen==='map'?'Find your next plot':screen==='plots'?'Explore the inventory':screen==='requests'?'Keep every booking moving':screen==='overview'?'Your sales overview':screen==='sources'?'Source audit & digital map':screen==='audit'?'Every action, on the record':'Your workspace'
 const plotCards=<><div className="plot-cards">{visible.slice((page-1)*24,page*24).map(p=><button className="plot-card" key={p.id} onClick={()=>selectPlot(p)}><div className="plot-card-top"><span className="plot-number">{p.number}<small>SECTOR {p.sector}</small></span><span className={`badge ${p.status}`}>{labels[p.status]}</span></div><div className="plot-card-bottom"><span>{p.area?.toLocaleString('en-IN')??'Not verified'} <small>{p.area?'sq ft':'area'}</small></span><ArrowRight size={18}/></div>{getMeasurement(p.sector,p.number)&&<small className="has-dimensions">Dimensions from source scan</small>}</button>)}</div>{!visible.length&&<div className="empty"><Search size={28}/><h3>No matching plots</h3><p>Try another plot number or clear the filters.</p><button className="secondary" onClick={()=>{setQuery('');setStatus('all');setMinArea('');setMaxArea('');setMaxPrice('')}}>Clear search & filters</button></div>}{visible.length>24&&<div className="pagination"><button disabled={page===1} onClick={()=>setPage(page-1)}>Previous</button><span>{page} / {Math.ceil(visible.length/24)}</span><button disabled={page*24>=visible.length} onClick={()=>setPage(page+1)}>Next</button></div>}</>
 return <div className={`app-shell ${screen==='map'?'map-workspace':''}`}><aside className="sidebar"><a className="brand-symbol" href="#" aria-label="Ambrosia home" onClick={()=>setScreen('map')}>A<span>·</span></a><nav>{navigation.map(n=><button title={n.title} aria-label={n.title} aria-current={screen===n.id?'page':undefined} className={screen===n.id?'active':''} key={n.id} onClick={()=>{close();setScreen(n.id)}}><n.icon size={22}/></button>)}</nav><span className="sidebar-bottom">AMH</span></aside><div className="workspace"><header className="topbar"><div className="brand"><span className="brand-symbol">A<span>·</span></span><div>AMBROSIA<small>METRO HOMES</small></div></div><div className="top-right"><span className="local-indicator"><i/> {office.snapshot?.role?'Office workspace':'Map preview'}</span><button className="account" onClick={()=>setScreen('more')}>{office.snapshot?.role==='admin'?'Admin':office.snapshot?.role==='sales'?'Sales':'Account'} <ChevronDown size={15}/></button></div></header><main><div className="page-heading"><div><div className="eyebrow">AMBROSIA METRO HOMES / SECTOR {activeSector}</div><h1>{headerTitle}</h1><p>{screen==='map'?'A clearer view. A better place to begin.':'Your plots, customers and next steps in one place.'}</p></div><button className="sector-chip" onClick={()=>setDialog('sectors')} aria-label="Select sector"><i/> Sector {activeSector} <ChevronDown size={15}/></button></div>
 {(screen==='map'||screen==='plots')&&<><div className="search-row"><label className="search"><Search size={20}/><input aria-label={`Search Sector ${activeSector} plot number`} placeholder="Search plot number" value={query} onChange={e=>setQuery(e.target.value)}/>{query&&<button aria-label="Clear search" onClick={()=>setQuery('')}><X size={16}/></button>}</label><button className={`filter-button ${filterCount?'has-filters':''}`} onClick={()=>setDialog('filters')}><SlidersHorizontal size={19}/><span>Filters</span>{filterCount>0&&<b>{filterCount}</b>}</button><div className="view-toggle"><button className={screen==='map'?'active':''} onClick={()=>setScreen('map')}><Map size={16}/> Map</button><button className={screen==='plots'?'active':''} onClick={()=>setScreen('plots')}><Grid2X2 size={16}/> Plots</button></div></div><div className="inventory-caption"><span><strong>{visible.length}</strong> plots <span className="muted">in Sector {activeSector}</span></span><span className="muted">{filterCount?'Filters applied':'From your inventory workbook'}</span>{canEditDimensions&&screen==='plots'&&<button className="filter-button" onClick={()=>setDimBulk(true)}>Bulk dimensions</button>}</div></>}
 {screen==='map'&&<div className="map-floating-search"><div className="map-search-line"><label className="search"><Search size={20}/><input aria-label="Search sector and plot number" placeholder="Search plots or landmarks" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&resultCount===1){if(searchMatches.length)chooseResult(searchMatches[0]);else if(landmarkMatches.length)selectFeature({kind:'landmark',landmark:landmarkMatches[0]});else if(sectorMatches.length)selectFeature({kind:'sector',sector:sectorMatches[0]});else if(sourceMatches.length)selectFeature({kind:'parcel',parcel:sourceMatches[0]})}if(e.key==='Escape')setQuery('')}}/>{query&&<button aria-label="Clear search" onClick={()=>setQuery('')}><X size={17}/></button>}</label><button className="filter-button" aria-label="Filter plots" onClick={()=>setDialog('filters')}><SlidersHorizontal size={19}/>{filterCount>0&&<b>{filterCount}</b>}</button></div><div className="map-chips"><button className="sector-chip" onClick={()=>setDialog('sectors')}>Sector {activeSector} <ChevronDown size={14}/></button><select aria-label="Availability filter" value={status} onChange={e=>setStatus(e.target.value)}><option value="all">All availability</option>{Object.entries(labels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select><button onClick={()=>setScreen('plots')}>Inventory <Grid2X2 size={14}/></button></div>{query.trim()&&<section className="map-search-results" aria-label="Matching plots"><p>{resultCount} matching places & plots</p>{landmarkMatches.map(place=><button key={place.id} onClick={()=>selectFeature({kind:'landmark',landmark:place})}><span className="landmark-result"><LandmarkArtwork id={place.id} name={place.name} compact/><span><strong>{place.name}</strong><small>Landmark shown in the project layout</small></span></span><ArrowRight size={16}/></button>)}{sectorMatches.map(sector=><button key={`sector-${sector.id}`} onClick={()=>selectFeature({kind:'sector',sector})}><span><strong>Sector {sector.id}</strong><small>{sector.id===6?'Source layout only ? inventory not supplied':'View source-labelled area'}</small></span><ArrowRight size={16}/></button>)}{sourceMatches.slice(0,20).map(parcel=><button key={parcel.id} onClick={()=>selectFeature({kind:'parcel',parcel})}><span><strong>{parcel.displayName??`Plot ${parcelNumber(parcel)}`}</strong><small>{parcel.sector?`Sector ${parcel.sector}`:'Project map'}{parcelArea(parcel)!=null?` / ${parcelArea(parcel)!.toLocaleString('en-IN')} sq ft`:''}</small></span><ArrowRight size={16}/></button>)}{searchMatches.slice(0,50).map(p=><button key={p.id} onClick={()=>chooseResult(p)}><span><strong>Plot {p.number}</strong><small>Sector {p.sector} ? {p.area?.toLocaleString('en-IN')??'Area unverified'} {p.area?'sq ft':''}</small></span><span>{labels[p.status]}<ArrowRight size={16}/></span></button>)}{!resultCount&&<p>No matches. Try a plot such as 5-81, Club House, Taj Mahal or Water Park.</p>}{searchMatches.length>50&&<p>Refine your search to see more matches.</p>}</section>}</div>}
 {screen==='map'&&<PlanMap plots={mapPlots} matchingIds={matchingIds} selected={selected} panelOpen={dialog==='details'||!!selectedFeature} onSelect={selectPlot} sourceSelection={selectedFeature} onSourceSelect={selectFeature} activeSector={activeSector} onProjectReady={setFullProject} projectDetails={fullProject} sourceStatuses={mapSourceStatuses} colorMode={mapColorMode} onColorModeChange={setMapColorMode}/>}
 {screen==='map'&&!sector.mapReady&&<div className="map-readiness"><strong>Sector {activeSector} · inventory links pending</strong><p>{sectorPlots.length} inventory entries available. All source boundaries are shown; this sector's inventory links await review.</p><button onClick={()=>setScreen('plots')}>Browse this inventory <ArrowRight size={16}/></button></div>}
 {screen==='map'&&<div className="workspace-legend">{mapColorMode==='pdf'?<><span className="pdf-color-swatches" aria-hidden="true"><i/><i/><i/><i/><i/></span><span>PDF plot colors</span><span>Select a plot for availability</span></>:Object.entries(labels).map(([k,v])=><span key={k}><i className={k}/>{v}</span>)}</div>}
 {screen==='plots'&&plotCards}
 {screen==='requests'&&(!sharedConfigured?(room.active&&room.state
  ?<LocalRequests bookings={room.state.bookings} sector={activeSector} highlight={highlightRequest} isAdmin={data.role==='admin'} heading="Shared room — every device sees this" sub="Bookings from the shared link are stored on the host machine in shared/amh-shared.json and refresh automatically. Approvals and sales need the manager PIN." plotStatus={plotId=>room.state!.statuses[plotId]??data.plots.find(p=>p.id===plotId)?.status??'unverified'} onDecide={(bookingId,action,reason,refund)=>runManager(`Manager action · ${action}`,pin=>room.transition({bookingId,action,reason:reason??'',refund:refund??'',pin}))} onEdit={(bookingId,patch)=>runManager('Edit booking',pin=>room.edit({bookingId,...patch,pin}))}/>
  :<LocalRequests bookings={data.bookings} sector={activeSector} highlight={highlightRequest} isAdmin={data.role==='admin'} plotStatus={plotId=>data.plots.find(p=>p.id===plotId)?.status} onDecide={(bookingId,action,reason,refund)=>{setData(v=>decideLocalBooking(v,bookingId,action,reason??'',refund??''))}} onEdit={(bookingId,patch)=>{setData(v=>editLocalBooking(v,bookingId,patch))}}/>)
  :<OfficeRequests office={office} sector={activeSector} highlight={highlightRequest}/>)}
 {screen==='overview'&&<><section className="project-summary"><div><span>Project inventory</span><strong>{data.plots.length}</strong><small>All five sectors</small></div>{sectors.map(s=><button key={s.id} onClick={()=>{switchSector(s.id);setScreen('plots')}}><span>Sector {s.id}</span><strong>{data.plots.filter(p=>p.sector===s.id).length}</strong><small>{inventoryPlots.filter(p=>p.sector===s.id&&p.status==='available').length} available · {s.mapReady?'map linked':'map pending'}</small></button>)}</section><h2 className="source-section-heading">Sector {activeSector} status</h2><section className="metrics">{Object.entries(labels).map(([k,v])=><button className="metric" key={k} onClick={()=>{setStatus(k);setScreen('plots')}}><span><i className={k}/>{v}</span><strong>{sectorPlots.filter(p=>p.status===k).length}</strong><small>Sector {activeSector} inventory <ArrowRight size={15}/></small></button>)}</section><RecentActivity office={office}/><div className="information"><strong>Availability needs reconciliation</strong><p>Office bookings cover every sector. A plot becomes bookable once an administrator verifies its availability and price.</p></div></>}
 {screen==='sources'&&<Suspense fallback={<div className="empty">Loading source reports...</div>}><SourceReview sector={activeSector}/></Suspense>}
 {screen==='audit'&&office.snapshot?.role==='admin'&&<AuditHistory office={office}/>}
 {screen==='more'&&<section className="settings">
 <OfficeAccount office={office}/>
 {sharedConfigured&&<StaffAdmin office={office}/>}
 <button onClick={()=>setScreen('sources')}><Layers/><span><strong>Source audit & digital map</strong><small>All sectors, source matches and measurement evidence</small></span><ArrowRight/></button>
 <button onClick={()=>setScreen('overview')}><LayoutDashboard/><span><strong>Sales overview</strong><small>Availability and booking metrics</small></span><ArrowRight/></button>
 {sharedConfigured&&office.snapshot?.role==='admin'&&<button onClick={()=>setScreen('audit')}><ClipboardList/><span><strong>Audit history</strong><small>Every staff action with before and after values</small></span><ArrowRight/></button>}
 {!sharedConfigured&&<>
  <button onClick={backup}><Download/><span><strong>Download browser backup</strong><small>Export previous local plots and requests</small></span><ArrowRight/></button>
  <label className="import-control"><Upload/><span><strong>Restore browser backup</strong><small>Review a backup before replacing browser records</small></span><input type="file" accept=".json,application/json" onChange={e=>{void prepareRestore(e.target.files?.[0]);e.target.value=''}}/></label>
  <div className="setting-role"><span><strong>Map preview permissions</strong><small>Verify plots, book tokens and edit map details on this device</small></span><select aria-label="Demo role" value={data.role} onChange={e=>setData(v=>({...v,role:e.target.value as 'admin'|'sales'}))}><option value="sales">Viewer</option><option value="admin">Map editor</option></select></div>
  {demoAdmin&&<label className="import-control"><Upload/><span><strong>Import Excel</strong><small>Preview and validate inventory before saving</small></span><input type="file" accept=".xlsx,.xls" onChange={e=>{void importFile(e.target.files?.[0]);e.target.value=''}}/></label>}
 </>}
 </section>}
 </main><footer className="desktop-footer"><span>AMBROSIA METRO HOMES</span><span>Local workspace · Sector {activeSector}</span></footer></div><nav className="bottom-nav" aria-label="Main navigation">{navigation.map(n=><button key={n.id} aria-current={screen===n.id?'page':undefined} className={screen===n.id?'active':''} onClick={()=>{close();setScreen(n.id)}}><n.icon size={22}/><span>{n.title}</span>{n.id==='requests'&&office.snapshot?.requests.some(b=>b.status==='pending_approval')&&<i/>}</button>)}</nav>
 {selectedFeature&&screen==='map'&&<SourceFeaturePanel selection={selectedFeature} onClose={close} status={sourceDisplayStatus} salesActions={sourceGate?plotActions(sourceGate):sourceCreate?<><button className="primary full" onClick={()=>openBookFromParcel(sourceCreate)}>Book this plot <ArrowRight size={17}/></button><span className="plot-note">Booking creates an inventory record for this outline on this device and holds it for approval.</span></>:undefined} statusLine={(!sharedConfigured||!office.snapshot)&&sourceDisplayStatus?<p className="status-line">{plainLabels[sourceDisplayStatus]}</p>:undefined} dimensionOverride={sourceParcel?dimensionOverrideFor(sourceParcel.inventoryId??sourceParcel.inventoryMatchId??undefined):undefined} canEditDimensions={canEditDimensions} onEditDimensions={sourceParcel&&sourceParcel.number!=null?()=>{const id=sourceParcel.inventoryId??sourceParcel.inventoryMatchId??`${sourceParcel.sector}-${sourceParcel.number}`;openDimensionEdit({id,sector:sourceParcel.sector??0,number:sourceParcel.number??0,area:parcelArea(sourceParcel),status:'unverified'})}:undefined} onEdit={demoAdmin&&selectedFeature.kind==='parcel'&&canEditParcel(selectedFeature.parcel)?()=>setEditingParcelId(selectedFeature.parcel.id):undefined}/>}
 {dialog==='details'&&selected&&<SelectionPanel plot={selected} onClose={close} footer={plotFooter}>{(!sharedConfigured||!office.snapshot)&&<p className="status-line">{plainLabels[selected.status]}</p>}{selected.area!==null&&<div className="area-display"><strong>{selected.area.toLocaleString('en-IN')}</strong><span>sq ft</span></div>}<MeasurementDetails key={selected.id} plot={selected} override={dimensionOverrideFor(selected.id)} canEdit={canEditDimensions} onEdit={()=>openDimensionEdit(selected)}/>{(selected.facing||selected.rate!=null||selectedOfficePlot)&&<dl className="detail-list"><div><dt>Facing</dt><dd>{selected.facing?selected.facing[0].toUpperCase()+selected.facing.slice(1):'Not verified'}</dd></div>{selectedOfficePlot&&<div><dt>Adjoining road</dt><dd>{selectedOfficePlot.road_width_ft?`${selectedOfficePlot.road_width_ft} ft`:'Not verified'}</dd></div>}{selectedOfficePlot&&<div><dt>Corner plot</dt><dd>{selectedOfficePlot.corner==null?'Not verified':selectedOfficePlot.corner?'Yes':'No'}</dd></div>}{selectedOfficePlot&&<div><dt>Park facing</dt><dd>{selectedOfficePlot.park_facing==null?'Not verified':selectedOfficePlot.park_facing?'Yes':'No'}</dd></div>}{selected.rate!=null&&<div><dt>Rate per sq ft</dt><dd>₹{selected.rate.toLocaleString('en-IN')}</dd></div>}{selected.area!==null&&selected.rate!=null&&<div><dt>Total price</dt><dd>{inr(selectedOfficePlot?.total??selected.area*selected.rate)}</dd></div>}</dl>}{office.snapshot&&selectedOfficePlot&&plotRequestHistory.length>0&&<div className="plot-history"><h3>Booking history</h3>{plotRequestHistory.map(r=><div key={r.id}><span className={`badge ${r.status}`}>{r.status==='rejected'?'Rejected':r.status==='released'?'Released':labels[r.status]}</span><span>{r.customer} · {inr(r.token)}</span><span className="muted">follow-up {r.due}</span></div>)}</div>}{!sharedConfigured&&localHistory.length>0&&<div className="plot-history"><h3>Booking history</h3>{localHistory.map(r=><div key={r.id}><span className={`badge ${r.status}`}>{r.status==='rejected'?'Rejected':r.status==='released'?'Released':labels[r.status]}</span><span>{r.customer} · {inr(r.token)}</span><span className="muted">follow-up {r.due}</span></div>)}</div>}</SelectionPanel>}
 {dialog==='sectors'&&<Sheet title="Select a sector" onClose={close}><p className="form-intro">All five inventories are available. Map readiness is shown separately.</p><div className="sector-options">{sectors.map(s=><button key={s.id} className={s.id===activeSector?'chosen':''} onClick={()=>switchSector(s.id)}><div><strong>{s.name}</strong><span>{data.plots.filter(p=>p.sector===s.id).length} inventory entries</span></div><div><span className={`badge ${s.mapReady?'available':'unverified'}`}>{s.mapReady?'Map linked':'Map pending'}</span>{s.id===activeSector?<Check size={18}/>:<ArrowRight size={18}/>}</div></button>)}</div></Sheet>}
 {dialog==='filters'&&<Sheet title="Find the right plot" onClose={close} footer={<button className="primary full" onClick={close}>Show {visible.length} plots <ArrowRight size={17}/></button>}><label className="field">Availability<select value={status} onChange={e=>setStatus(e.target.value)}><option value="all">All statuses</option>{Object.entries(labels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><h3>Area range · sq ft</h3><div className="field-row"><label className="field">Minimum<input type="number" min="0" value={minArea} onChange={e=>setMinArea(e.target.value)} placeholder="Any"/></label><label className="field">Maximum<input type="number" min="0" value={maxArea} onChange={e=>setMaxArea(e.target.value)} placeholder="Any"/></label></div>{office.snapshot&&<label className="field">Maximum price in INR<input type="number" min="0" value={maxPrice} onChange={e=>setMaxPrice(e.target.value)} placeholder="Any verified price"/></label>}<button className="secondary full" onClick={()=>{setStatus('all');setMinArea('');setMaxArea('');setMaxPrice('')}}>Reset filters</button></Sheet>}
 {(dialog==='verify')&&officePlot&&office.snapshot&&<OfficePlotForm key={officePlot.id+dialog} office={office} plot={officePlot} mode='verify' onClose={()=>{setDialog(selectedId?'details':null);setOfficePlotId(null)}} onSaved={()=>{close();setNotice('Plot availability saved.');}}/>}
 {(dialog==='booking')&&officePlot&&(office.snapshot&&officePlot.status==='available'&&officePlot.total!=null
   ?<OfficePlotForm key={officePlot.id+'book'} office={office} plot={officePlot} mode='book' onClose={()=>{setDialog(selectedId?'details':null);setOfficePlotId(null)}} onSaved={()=>{close();setNotice('Request saved. The plot is held for approval.');setScreen('requests')}}/>
   :<PublicBookingSheet plotNumber={Number(officePlot.id.split('-')[1]||0)} initialRate={officePlot.rate} onClose={()=>{setDialog(selectedId?'details':null);setOfficePlotId(null)}} onBooked={async input=>{if(!supabase)throw new Error('Booking is unavailable.');const{error}=await supabase.rpc('amh_public_book',{input:{plot_id:officePlot.id,customer:input.customer,phone:input.phone,token:input.token,rate:input.rate,area:officePlot.area,payment_ref:'Web booking'}});if(error)throw new Error(error.message);close();setNotice('Booked — pending approval. The team will contact you.');if(mapColorMode==='pdf')setMapColorMode('availability')}}/>)}
 {(dialog==='booking')&&officePlot&&!office.snapshot&&<PublicBookingSheet plotNumber={Number(officePlot.id.split('-')[1]||0)} initialRate={officePlot.rate} onClose={()=>{setDialog(selectedId?'details':null);setOfficePlotId(null)}} onBooked={async input=>{if(!supabase)throw new Error('Booking is unavailable.');const{error}=await supabase.rpc('amh_public_book',{input:{plot_id:officePlot.id,customer:input.customer,phone:input.phone,token:input.token,rate:input.rate,area:officePlot.area,payment_ref:'Web booking'}});if(error)throw new Error(error.message);close();setNotice('Booked — pending approval. The team will contact you.');if(mapColorMode==='pdf')setMapColorMode('availability')}}/>}
 {(dialog==='booking'||dialog==='verify')&&localPlot&&<LocalPlotForm key={localPlot.id+dialog} plot={localPlot} mode={dialog==='booking'?'book':'verify'} isAdmin={data.role==='admin'} onClose={()=>{setDialog(selectedId?'details':null);setOfficePlotId(null)}} onVerify={async(status,patch)=>{if(room.active&&roomState){await runManager('Verify availability',pin=>room.verify({plotId:localPlot.id,availability:status,area:patch.area??null,rate:patch.rate??null,facing:patch.facing??null,pin}));close();setNotice('Plot availability saved to the shared room.')}else{setData(v=>withLocalStatus(v,localPlot.id,status,patch));close();setNotice(status==='available'?'Plot availability saved on this device.':'Plot marked unavailable on this device.')}}} onBook={async(booking,extras)=>{if(room.active&&roomState){await room.book({plotId:localPlot.id,customer:booking.customer,phone:booking.phone,token:booking.token,paidOn:booking.paidOn??'',paymentRef:booking.paymentRef??'',due:booking.due,quotedTotal:booking.quotedTotal??null,rate:extras?.rate,salesperson:booking.salesperson})}else{setData(v=>addLocalBooking(withLocalStatus(v,localPlot.id,'pending_approval',extras?{rate:extras.rate}:{}),booking))}setLocalCreate(null);close();setNotice(room.active?'Request saved. The plot is held for approval.':'Request saved on this device. The plot is held for approval.');if(mapColorMode==='pdf')setMapColorMode('availability');setScreen('requests')}}/>}
 {(dialog==='booking')&&localCreate&&<LocalPlotForm key={'create-'+localCreate.plot.id} plot={localCreate.plot} mode="book" creating isAdmin onClose={()=>{setDialog(selectedId?'details':null);setOfficePlotId(null);setLocalCreate(null)}} onVerify={()=>{}} onBook={async(booking,extras)=>{if(room.active&&roomState){await room.book({plotId:localCreate.plot.id,customer:booking.customer,phone:booking.phone,token:booking.token,paidOn:booking.paidOn??'',paymentRef:booking.paymentRef??'',due:booking.due,quotedTotal:booking.quotedTotal??null,rate:extras?.rate,salesperson:booking.salesperson})}else{setData(v=>addLocalBooking(createLocalPlot(v,{...localCreate.plot,sector:localCreate.sector,sourceRef:localCreate.sourceRef},'available',{rate:extras?.rate},localCreate.mirrorIds),booking))}setLocalCreate(null);close();setNotice(room.active?'Booked. The request is held for approval.':'Booked. The request is held for approval on this device.');if(mapColorMode==='pdf')setMapColorMode('availability');setScreen('requests')}}/>}
 {dialog==='restore'&&restoreData&&<Sheet title="Restore browser backup" onClose={close} footer={<button className="primary full" onClick={restoreBackup}>Replace browser records</button>}><p>This backup contains {restoreData.plots.length} plots and {restoreData.bookings.length} saved requests. Restoring it replaces the records in this browser.</p><button className="secondary" onClick={backup}>Download current backup first</button></Sheet>}
 {dialog==='import'&&<Sheet title="Inventory preview" onClose={close} footer={<button className="primary full" disabled={!rows.some(r=>!r.errors.length)} onClick={importRows}>Import {rows.filter(r=>!r.errors.length).length} valid rows</button>}><p>{rows.length} rows found. Invalid rows are excluded.</p><div className="import-rows">{rows.map((r,i)=><article key={i}><strong>Sector {r.sector} · Plot {r.plotNumber}</strong><span>{r.area?.toLocaleString()??'Missing area'} sq ft</span><small className={r.errors.length?'error':'success'}>{r.errors.join(' · ')||'Ready to import'}</small></article>)}</div></Sheet>}
 {editingParcel&&demoAdmin&&<PlotDetailsEditor key={editingParcel.id} parcel={editingParcel} onSave={value=>savePlotDetails(editingParcel.id,value)} onReset={()=>savePlotDetails(editingParcel.id,{})} onClose={()=>setEditingParcelId(null)}/>}
 {pinPrompt&&<Sheet title="Manager PIN" onClose={()=>setPinPrompt(null)} footer={<button className="primary full" form="room-pin" type="submit">Continue</button>}>
  <form id="room-pin" className="office-form" onSubmit={async event=>{event.preventDefault();const pin=String(new FormData(event.currentTarget).get('pin')??'').trim();if(pin.length<4){setPinPrompt(p=>p&&{...p,error:'Use 4 or more characters.'});return}
   try{await pinPrompt.run(pin);room.savePin(pin);setPinPrompt(null)}catch(error){setPinPrompt(p=>p&&{...p,error:error instanceof Error?error.message:'Could not save. Try again.'})}}}>
   <p className="form-intro">{room.state?.hasPin?'Enter the manager PIN for this shared room. It guards approvals, sales and verification — bookers never need it.':'Choose a manager PIN for this shared room. It guards approvals, sales and verification — bookers never need it. The first PIN entered becomes the room PIN.'}</p>
   <label className="field">Manager PIN<input name="pin" type="password" inputMode="numeric" required autoFocus/></label>
   {pinPrompt.error&&<p className="error" role="alert">{pinPrompt.error}</p>}
  </form>
 </Sheet>}
 {dimEdit&&<DimensionEditSheet plot={dimEdit.plot} initial={dimEdit.initial} onClose={()=>setDimEdit(null)} onSave={async(aFt,bFt)=>{await saveDimensionOverride(dimEdit.plot.id,aFt,bFt);setDimEdit(null)}}/>}
 {dimBulk&&<DimensionBulkSheet plots={inventoryPlots} overrides={{...data.dimensionOverrides,...Object.fromEntries(officeDimensionMap)}} onClose={()=>setDimBulk(false)} onApply={async entries=>{if(sharedConfigured&&supabase){const rows=Object.entries(entries).map(([plotId,d])=>({plot_id:plotId,dim_a_ft:d.a,dim_b_ft:d.b,source:d.kind??'manual'}));const{error}=await supabase.from('amh_dimensions').upsert(rows);if(error)throw new Error(error.message);office.refresh?.();setNotice(`${rows.length} plots updated in the shared database.`)}else{setData(v=>({...v,dimensionOverrides:{...v.dimensionOverrides,...entries}}));setNotice(`${Object.keys(entries).length} plots updated on this device.`)}}}/>}
 {notice&&<div className="toast" role="status"><span>{notice}</span><button onClick={()=>setNotice('')} aria-label="Dismiss message"><X size={18}/></button></div>}
 </div>
}
