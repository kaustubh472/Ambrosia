import type L from 'leaflet'
import config from '../data/map-config.json'
import project from '../data/project-map.json'
import type { Plot } from '../types'

export type MapParcel = { plot: Plot; boundary: [number, number][]; anchor: [number, number] }
export type RoadLabel = typeof project.labels[number]
export const projectLayers = project
// Saved boundaries remain in crop pixels. The map alone converts to full PDF points.
export function toProject([y,x]: [number,number]): [number,number] {
  return [project.height - ((config.height-y)/config.scale + config.cropPdfPoints[1]), x/config.scale + config.cropPdfPoints[0]]
}
export function parcelFeature(plot: Plot): MapParcel | null {
  if (!plot.polygon?.length) return null
  const boundary=plot.polygon.map(toProject)
  const ys=boundary.map(p=>p[0]),xs=boundary.map(p=>p[1])
  return {plot,boundary,anchor:[(Math.min(...ys)+Math.max(...ys))/2,(Math.min(...xs)+Math.max(...xs))/2]}
}
export const projectBounds: L.LatLngBoundsExpression=[[0,0],[project.height,project.width]]
export const sectorBounds: L.LatLngBoundsExpression=[toProject([0,0]),toProject([config.height,config.width])]


export type SourceParcel = { id:string; polygon:[number,number][]; number:number|null; sector:number|null; inventoryId:string|null; sourceRef:string; review:string; labelAnchor:[number,number]|null }
export type Landmark = { id:string; name:string; kind:string; anchor:number[]; labelSource:string; sourceRef:string; review:string; description:string; priority:number; areaClip?:number[] }
export type SourceSector = { id:number; anchor:number[]; bounds:number[]; sourceRef:string }
export type SourceSelection = {kind:'parcel';parcel:SourceParcel}|{kind:'landmark';landmark:Landmark}|{kind:'sector';sector:SourceSector}
export type FullProject = {width:number;height:number;sourceSha256:string;parcels:SourceParcel[];landmarks:Landmark[];sectors:SourceSector[];labels:(RoadLabel & {sourceText:string})[]}
export const sourcePosition=([x,y]:number[]):[number,number]=>[project.height-y,x]
export function sourceSelectionBounds(selection:SourceSelection):L.LatLngBoundsExpression {
 if(selection.kind==='parcel')return selection.parcel.polygon.map(sourcePosition)
 const bounds=selection.kind==='sector'?selection.sector.bounds:selection.landmark.areaClip
 if(bounds)return [sourcePosition([bounds[0],bounds[1]]),sourcePosition([bounds[2],bounds[3]])]
 if(selection.kind!=='landmark')return projectBounds
 const [x,y]=selection.landmark.anchor
 return [sourcePosition([x-50,y-50]),sourcePosition([x+50,y+50])]
}
