import seed from '../data/inventory.json'
import boundaries from '../data/boundaries.json'
import type { Plot } from '../types'

export type Booking = { id:string; plotId:string; customer:string; phone:string; token:number; due:string; created:string; status:'pending_approval'|'token_taken'|'sold'|'rejected' }
export type LocalData = { plots:Plot[]; bookings:Booking[]; role:'admin'|'sales'; activeSector:number }
export const storageKey = 'amh-local-v1'
type Boundary = {polygon:number[][]; provenance:string}
const sourceBoundaries = boundaries as Record<string,Boundary>
export const sourcePlots:Plot[] = Object.entries(sourceBoundaries).map(([number,b])=>({id:`5-${number}`,sector:5,number:Number(number),area:null,status:'unverified',polygon:b.polygon.map(([y,x]):[number,number]=>[y,x]),mappingReview:'source-matched',sourceRef:b.provenance}))
export function loadData():LocalData {
  let saved:Partial<LocalData> = {}
  try { saved = JSON.parse(localStorage.getItem(storageKey) || '{}') } catch { /* Retain source inventory if the stored JSON cannot be decoded. */ }
  // Fill missing baseline sectors while retaining saved status, rates and extra records.
  const merged=new Map<string,Plot>(seed.map(p=>[p.id,p as Plot]))
  if(Array.isArray(saved.plots))for(const p of saved.plots)if(p&&typeof p.id==='string')merged.set(p.id,p)
  const plots = [...merged.values()].map(raw => {
    const p = raw as Plot
    const sector = p.sector || Number(p.id.split('-')[0])
    const boundary = sector===5 ? sourceBoundaries[String(p.number)] : undefined
    const polygon = boundary ? boundary.polygon.map(([y,x]):[number,number]=>[y,x]) : p.polygon
    if (p.id === '5-906' && p.area === 623485) return {...p,sector,polygon,area:null,status:p.status==='available'?'unverified' as const:p.status,mappingReview:boundary?'source-matched' as const:'unresolved' as const,sourceRef:boundary?.provenance}
    return {...p,sector,polygon,mappingReview:boundary?'source-matched' as const:'unresolved' as const,sourceRef:boundary?.provenance}
  })
  return { plots,bookings:Array.isArray(saved.bookings)?saved.bookings:[],role:saved.role === 'admin'?'admin':'sales',activeSector:[1,2,3,4,5].includes(saved.activeSector??0)?saved.activeSector!:5 }
}
export const labels = {available:'Available',pending_approval:'Pending approval',token_taken:'Token taken',sold:'Sold',unverified:'Unverified',unavailable:'Unavailable'}
