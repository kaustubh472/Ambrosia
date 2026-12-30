import seed from '../data/inventory.json'
import boundaries from '../data/boundaries.json'
import sourceInventoryLinks from '../data/source-inventory-links.json'
import type { Plot, PlotStatus } from '../types'
import { validCorrection } from './plotDetails'
import type { PlotCorrections } from './plotDetails'

export type Booking = { id:string; plotId:string; sourceLabel?:string; sourceRef?:string; customer:string; phone:string; token:number; due:string; created:string; status:'pending_approval'|'token_taken'|'sold'|'rejected'|'released'; paidOn?:string; paymentRef?:string; quotedTotal?:number; note?:string; salesperson?:string }
export type LocalData = { plots:Plot[]; bookings:Booking[]; sourceStatuses:Record<string,PlotStatus>; plotCorrections:PlotCorrections; dimensionOverrides:Record<string,{a:number;b:number;kind?:'manual'|'estimated'|'placeholder';updated?:string}>; availableDefaultsApplied:boolean; role:'admin'|'sales'; activeSector:number }
export function sourceStatus(statuses:Record<string,PlotStatus>,id:string,parentId?:string,aliasIds:string[]=[]):PlotStatus{
 const inherited=[...(parentId?[statuses[parentId]]:[]),...aliasIds.map(alias=>statuses[alias])]
 const recorded=[statuses[id],...inherited].filter(Boolean)
 return (['sold','token_taken','pending_approval','unavailable','unverified','available'] as PlotStatus[]).find(status=>recorded.includes(status))??'unverified'
}
const inventoryAliases=new Map(sourceInventoryLinks.map(link=>[link.inventoryId,[link.sourceId,...(link.parentId?[link.parentId]:[]),...link.aliasIds]]))
export function inventoryPlotStatus(statuses:Record<string,PlotStatus>,plot:Plot):PlotStatus{
 const aliases=inventoryAliases.get(plot.id)
 return aliases?sourceStatus({...statuses,[plot.id]:plot.status},plot.id,undefined,aliases):plot.status
}
export type LocalDecision='approve'|'reject'|'release'|'sell'|'reverse'|'withdraw'
export function quotedTotal(plot:{area:number|null;rate?:number|null}):number|null{
 return plot.area!=null&&plot.rate!=null&&plot.area>0&&plot.rate>0?plot.area*plot.rate:null
}
export function linkedSourceIds(plotId:string):string[]{return inventoryAliases.get(plotId)??[]}
// Browser bookings mirror the office lifecycle: a status change also updates the linked
// source-boundary records so the whole-project map recolors, and verification wins the
// same way an office verify does.
export function withLocalStatus(data:LocalData,plotId:string,status:PlotStatus,patch:Partial<Plot>={},mirrorIds:string[]=[]):LocalData{
 const plots=data.plots.map(p=>p.id===plotId?{...p,...patch,status}:p)
 const sourceStatuses={...data.sourceStatuses}
 for(const id of [...linkedSourceIds(plotId),...mirrorIds])sourceStatuses[id]=status
 return {...data,plots,sourceStatuses}
}
// Verifying an unlinked source outline creates its inventory record on this device and
// mirrors the status onto the outline (and its parent/aliases) so the map recolors.
export function createLocalPlot(data:LocalData,plot:Plot,status:PlotStatus,patch:{area?:number;rate?:number;facing?:string|null},mirrorIds:string[]):LocalData{
 const full:Plot={...plot,...patch,status}
 return withLocalStatus({...data,plots:[...data.plots.filter(p=>p.id!==full.id),full]},full.id,status,{},mirrorIds)
}
export function addLocalBooking(data:LocalData,booking:Booking):LocalData{
 return {...withLocalStatus(data,booking.plotId,'pending_approval'),bookings:[booking,...data.bookings]}
}
const appendNote=(existing:string|undefined,addition:string)=>existing?`${existing} · ${addition}`:addition
const withNote=(booking:Booking,addition?:string):Booking=>addition?{...booking,note:appendNote(booking.note,addition)}:booking
export function decideLocalBooking(data:LocalData,bookingId:string,decision:LocalDecision,note='',refund=''):LocalData{
 const booking=data.bookings.find(b=>b.id===bookingId)
 if(!booking||!data.plots.some(p=>p.id===booking.plotId))return data
 const apply=(next:Booking,bookingStatus:Booking['status'],plotStatus:PlotStatus):LocalData=>({...withLocalStatus(data,booking.plotId,plotStatus),bookings:data.bookings.map(b=>b.id===bookingId?{...next,status:bookingStatus}:b)})
 if(decision==='approve'&&booking.status==='pending_approval')return apply(withNote(booking),'token_taken','token_taken')
 if(decision==='reject'&&booking.status==='pending_approval')return apply(withNote(booking,note),'rejected','available')
 if(decision==='release'&&booking.status==='token_taken')return apply(withNote(booking,refund?`${note} · Refund: ${refund}`:note),'released','available')
 if(decision==='sell'&&booking.status==='token_taken')return apply(withNote(booking,note),'sold','sold')
 if(decision==='reverse'&&booking.status==='sold')return apply(withNote(booking,`Sale reversed · ${note}`),'sold','available')
 if(decision==='withdraw'&&booking.status==='pending_approval')return apply(withNote(booking,'Withdrawn by salesperson'),'released','available')
 return data
}
export function editLocalBooking(data:LocalData,bookingId:string,patch:Pick<Booking,'customer'|'phone'|'token'|'paidOn'|'paymentRef'|'due'>):LocalData{
 return {...data,bookings:data.bookings.map(b=>b.id===bookingId?withNote({...b,...patch},`Edited from ${b.customer} · ${b.phone} · token ${b.token} · ${b.paymentRef??'—'}`):b)}
}
export const storageKey = 'amh-local-v1'
type Boundary = {polygon:number[][]; provenance:string}
const sourceBoundaries = boundaries as Record<string,Boundary>
export const sourcePlots:Plot[] = Object.entries(sourceBoundaries).map(([number,b])=>({id:`5-${number}`,sector:5,number:Number(number),area:null,status:'unverified',polygon:b.polygon.map(([y,x]):[number,number]=>[y,x]),mappingReview:'source-matched',sourceRef:b.provenance}))
export function loadData():LocalData {
  let saved:Partial<LocalData> = {}
  try { saved = JSON.parse(localStorage.getItem(storageKey) || '{}') ?? {} } catch { /* Retain source inventory if the stored JSON cannot be decoded. */ }
  return mergeLocalData(saved)
}

function mergeLocalData(saved: Partial<LocalData>): LocalData {
  // Fill missing baseline sectors while retaining saved status, rates and extra records.
  const merged=new Map<string,Plot>(seed.map(p=>[p.id,p as Plot]))
  if(Array.isArray(saved.plots))for(const p of saved.plots)if(p&&typeof p.id==='string')merged.set(p.id,p)
  const plots = [...merged.values()].map(p => {
    const sector = p.sector || Number(p.id.split('-')[0])
    const boundary = sector===5 ? sourceBoundaries[String(p.number)] : undefined
    const polygon = boundary ? boundary.polygon.map(([y,x]):[number,number]=>[y,x]) : p.polygon
    if (p.id === '5-906' && p.area === 623485) return {...p,sector,polygon,area:null,mappingReview:boundary?'source-matched' as const:'unresolved' as const,sourceRef:boundary?.provenance}
    return {...p,sector,polygon,mappingReview:boundary?'source-matched' as const:'unresolved' as const,sourceRef:boundary?.provenance}
  })
  const sourceStatuses:Record<string,PlotStatus>={}
  if(saved.sourceStatuses&&typeof saved.sourceStatuses==='object')for(const [id,status] of Object.entries(saved.sourceStatuses))if(['available','pending_approval','token_taken','sold','unverified','unavailable'].includes(status))sourceStatuses[id]=status
  const plotCorrections:PlotCorrections={}
  if(saved.plotCorrections&&typeof saved.plotCorrections==='object')for(const [id,value] of Object.entries(saved.plotCorrections)){
    if(!id.startsWith('source-path-'))continue
    const correction=validCorrection(value)
    if(Object.keys(correction).length)plotCorrections[id]=correction
  }
  const dimensionOverrides:LocalData['dimensionOverrides']={}
  if(saved.dimensionOverrides&&typeof saved.dimensionOverrides==='object')for(const [id,entry] of Object.entries(saved.dimensionOverrides)){
    if(!plotIdentity.test(id)||!entry||typeof entry!=='object')continue
    const a=Number(entry.a),b=Number(entry.b)
    if(!(a>0)||!(b>0))continue
    const kind=entry.kind
    dimensionOverrides[id]={a,b,kind:kind==='estimated'||kind==='placeholder'||kind==='manual'?kind:undefined,updated:typeof entry.updated==='string'?entry.updated:undefined}
  }
  return { plots,bookings:Array.isArray(saved.bookings)?saved.bookings:[],sourceStatuses,plotCorrections,dimensionOverrides,availableDefaultsApplied:true,role:saved.role === 'admin'?'admin':'sales',activeSector:[1,2,3,4,5].includes(saved.activeSector??0)?saved.activeSector!:5 }
}
export const labels = {available:'Available',pending_approval:'Pending approval',token_taken:'Token taken',sold:'Sold',unverified:'Unverified',unavailable:'Unavailable'}
export const plainLabels:Record<PlotStatus,string>={available:'Available',pending_approval:'Booked — pending approval',token_taken:'Booked — token taken',sold:'Sold',unverified:'Not set up',unavailable:'Not available'}

const plotIdentity = /^(?:[1-5]-\d+|source-path-\d+(?:-face-[a-f0-9]+|-plot-\d+)?)$/
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

export function parseBrowserBackup(text: string): LocalData {
  const value: unknown = JSON.parse(text)
  if (!isObject(value) || !Array.isArray(value.plots) || !Array.isArray(value.bookings)) throw new Error('Expected a browser backup with plots and bookings.')
  const ids = new Set<string>()
  for (const plot of value.plots) {
    if (!isObject(plot) || typeof plot.id !== 'string' || !plotIdentity.test(plot.id) || ids.has(plot.id) ||
      typeof plot.status !== 'string' || !Object.hasOwn(labels, plot.status)) throw new Error('The backup contains an invalid or duplicate plot.')
    ids.add(plot.id)
    if (plot.id.startsWith('source-path-')) continue
    const [sector, number] = plot.id.split('-').map(Number)
    if (plot.sector !== sector || plot.number !== number || (plot.area !== null && (typeof plot.area !== 'number' || !Number.isFinite(plot.area) || plot.area <= 0)) ||
      (plot.rate != null && (typeof plot.rate !== 'number' || !Number.isFinite(plot.rate) || plot.rate < 0)) ||
      (plot.polygon != null && (!Array.isArray(plot.polygon) || !plot.polygon.every(point => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite))))) {
      throw new Error('The backup contains invalid plot details.')
    }
  }
  const bookingIds = new Set<string>()
  for (const booking of value.bookings) {
    if (!isObject(booking) || typeof booking.id !== 'string' || !booking.id || bookingIds.has(booking.id) ||
      typeof booking.plotId !== 'string' || !plotIdentity.test(booking.plotId) || typeof booking.customer !== 'string' ||
      typeof booking.phone !== 'string' || typeof booking.token !== 'number' || !Number.isFinite(booking.token) || booking.token <= 0 ||
      typeof booking.created !== 'string' || typeof booking.due !== 'string' || typeof booking.status !== 'string' ||
      !['pending_approval','token_taken','sold','rejected','released'].includes(booking.status) ||
      (booking.paidOn != null && typeof booking.paidOn !== 'string') || (booking.paymentRef != null && typeof booking.paymentRef !== 'string') ||
      (booking.note != null && typeof booking.note !== 'string') || (booking.salesperson != null && typeof booking.salesperson !== 'string') ||
      (booking.quotedTotal != null && (typeof booking.quotedTotal !== 'number' || !Number.isFinite(booking.quotedTotal) || booking.quotedTotal <= 0))
    ) throw new Error('The backup contains an invalid or duplicate booking.')
    bookingIds.add(booking.id)
  }
  if (value.dimensionOverrides != null) {
    if (!isObject(value.dimensionOverrides)) throw new Error('The backup contains invalid dimension overrides.')
    for (const [id, entry] of Object.entries(value.dimensionOverrides)) {
      if (!plotIdentity.test(id) || !isObject(entry) || !Number.isFinite(Number((entry as { a?: unknown }).a)) || Number((entry as { a?: unknown }).a) <= 0 ||
        !Number.isFinite(Number((entry as { b?: unknown }).b)) || Number((entry as { b?: unknown }).b) <= 0) throw new Error('The backup contains invalid dimension overrides.')
    }
  }
  const sourceStatuses = value.sourceStatuses
  if (sourceStatuses != null && (!isObject(sourceStatuses) || Object.entries(sourceStatuses).some(([id, status]) => !plotIdentity.test(id) || typeof status !== 'string' || !Object.hasOwn(labels, status)))) {
    throw new Error('The backup contains invalid source availability records.')
  }
  return mergeLocalData(value as Partial<LocalData>)
}
