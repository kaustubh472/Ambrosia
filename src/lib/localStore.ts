import seed from '../data/inventory.json'
import boundaries from '../data/boundaries.json'
import sourceInventoryLinks from '../data/source-inventory-links.json'
import type { Plot, PlotStatus } from '../types'
import { validCorrection } from './plotDetails'
import type { PlotCorrections } from './plotDetails'

export type Booking = { id:string; plotId:string; sourceLabel?:string; sourceRef?:string; customer:string; phone:string; token:number; due:string; created:string; status:'pending_approval'|'token_taken'|'sold'|'rejected' }
export type LocalData = { plots:Plot[]; bookings:Booking[]; sourceStatuses:Record<string,PlotStatus>; plotCorrections:PlotCorrections; availableDefaultsApplied:boolean; role:'admin'|'sales'; activeSector:number }
export function sourceStatus(statuses:Record<string,PlotStatus>,id:string,parentId?:string,aliasIds:string[]=[]):PlotStatus{
 const inherited=[...(parentId?[statuses[parentId]]:[]),...aliasIds.map(alias=>statuses[alias])]
 const recorded=[statuses[id],...inherited].filter(Boolean)
 return (['sold','token_taken','pending_approval','unavailable','unverified','available'] as PlotStatus[]).find(status=>recorded.includes(status))??'available'
}
const inventoryAliases=new Map(sourceInventoryLinks.map(link=>[link.inventoryId,[link.sourceId,...(link.parentId?[link.parentId]:[]),...link.aliasIds]]))
export function inventoryPlotStatus(statuses:Record<string,PlotStatus>,plot:Plot):PlotStatus{
 const aliases=inventoryAliases.get(plot.id)
 return aliases?sourceStatus({...statuses,[plot.id]:plot.status},plot.id,undefined,aliases):plot.status
}
export const storageKey = 'amh-local-v1'
type Boundary = {polygon:number[][]; provenance:string}
const sourceBoundaries = boundaries as Record<string,Boundary>
export const sourcePlots:Plot[] = Object.entries(sourceBoundaries).map(([number,b])=>({id:`5-${number}`,sector:5,number:Number(number),area:null,status:'available',polygon:b.polygon.map(([y,x]):[number,number]=>[y,x]),mappingReview:'source-matched',sourceRef:b.provenance}))
export function loadData():LocalData {
  let saved:Partial<LocalData> = {}
  try { saved = JSON.parse(localStorage.getItem(storageKey) || '{}') } catch { /* Retain source inventory if the stored JSON cannot be decoded. */ }
  // Fill missing baseline sectors while retaining saved status, rates and extra records.
  const merged=new Map<string,Plot>(seed.map(p=>[p.id,p as Plot]))
  if(Array.isArray(saved.plots))for(const p of saved.plots)if(p&&typeof p.id==='string')merged.set(p.id,p)
  const plots = [...merged.values()].map(raw => {
    const p = !saved.availableDefaultsApplied&&raw.status==='unverified'?{...raw,status:'available' as const}:raw as Plot
    const sector = p.sector || Number(p.id.split('-')[0])
    const boundary = sector===5 ? sourceBoundaries[String(p.number)] : undefined
    const polygon = boundary ? boundary.polygon.map(([y,x]):[number,number]=>[y,x]) : p.polygon
    if (p.id === '5-906' && p.area === 623485) return {...p,sector,polygon,area:null,mappingReview:boundary?'source-matched' as const:'unresolved' as const,sourceRef:boundary?.provenance}
    return {...p,sector,polygon,mappingReview:boundary?'source-matched' as const:'unresolved' as const,sourceRef:boundary?.provenance}
  })
  const sourceStatuses:Record<string,PlotStatus>={}
  if(saved.sourceStatuses&&typeof saved.sourceStatuses==='object')for(const [id,status] of Object.entries(saved.sourceStatuses))if(['available','pending_approval','token_taken','sold','unverified','unavailable'].includes(status))sourceStatuses[id]=!saved.availableDefaultsApplied&&status==='unverified'?'available':status
  const plotCorrections:PlotCorrections={}
  if(saved.plotCorrections&&typeof saved.plotCorrections==='object')for(const [id,value] of Object.entries(saved.plotCorrections)){
    if(!id.startsWith('source-path-'))continue
    const correction=validCorrection(value)
    if(Object.keys(correction).length)plotCorrections[id]=correction
  }
  return { plots,bookings:Array.isArray(saved.bookings)?saved.bookings:[],sourceStatuses,plotCorrections,availableDefaultsApplied:true,role:saved.role === 'admin'?'admin':'sales',activeSector:[1,2,3,4,5].includes(saved.activeSector??0)?saved.activeSector!:5 }
}
export const labels = {available:'Available',pending_approval:'Pending approval',token_taken:'Token taken',sold:'Sold',unverified:'Unverified',unavailable:'Unavailable'}
