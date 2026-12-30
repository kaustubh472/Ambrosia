import type { SourceParcel } from './mapFeatures'
import type { Plot } from '../types'

export type PlotCorrection={number?:number;areaSqFt?:number}
export type PlotCorrections=Record<string,PlotCorrection>
export const parcelNumber=(parcel:SourceParcel)=>parcel.displayNumber??parcel.number
export const parcelArea=(parcel:SourceParcel)=>parcel.displayAreaSqFt??parcel.printedAreaSqFt
export const canEditParcel=(parcel:SourceParcel)=>parcel.featureKind==='plot'&&!!(parcel.canEditNumber||parcel.canEditArea||parcel.hasCorrection)

export function validCorrection(value:unknown):PlotCorrection{
 const record=value&&typeof value==='object'?value as PlotCorrection:{}
 const correction:PlotCorrection={}
 if(typeof record.number==='number'&&Number.isSafeInteger(record.number)&&record.number>0)correction.number=record.number
 if(typeof record.areaSqFt==='number'&&Number.isFinite(record.areaSqFt)&&record.areaSqFt>0&&Math.abs(record.areaSqFt*100-Math.round(record.areaSqFt*100))<.000001)correction.areaSqFt=record.areaSqFt
 return correction
}

export function resolveParcelDetails(parcel:SourceParcel,inventory:Map<string,Plot>,corrections:PlotCorrections):SourceParcel{
 const matched=inventory.get(parcel.inventoryId??parcel.inventoryMatchId??'')
 const correction=validCorrection(corrections[parcel.id])
 const number=parcel.number??matched?.number??null
 const area=parcel.printedAreaSqFt??matched?.area??null
 return {...parcel,displayNumber:correction.number??number,displayAreaSqFt:correction.areaSqFt??area,canEditNumber:number===null||correction.number!==undefined,canEditArea:area===null||correction.areaSqFt!==undefined,hasCorrection:correction.number!==undefined||correction.areaSqFt!==undefined}
}

export function validateCorrection(number:string,area:string,editNumber:boolean,editArea:boolean):{correction:PlotCorrection;error:string}{
 const correction:PlotCorrection={}
 if(editNumber&&number.trim()){
  const value=Number(number)
  if(!/^\d+$/.test(number.trim())||!Number.isSafeInteger(value)||value<=0)return {correction,error:'Enter a positive whole plot number.'}
  correction.number=value
 }
 if(editArea&&area.trim()){
  const value=Number(area)
  if(!Number.isFinite(value)||value<=0||Math.abs(value*100-Math.round(value*100))>.000001)return {correction,error:'Enter a positive area with up to two decimal places.'}
  correction.areaSqFt=value
 }
 return {correction,error:''}
}
