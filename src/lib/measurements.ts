import reviewed from '../data/measurements-reviewed.json'

export type Measurement = (typeof reviewed)[number]
export const metresToFeet = 1 / 0.3048
export function getMeasurement(sector:number,plotNumber:number):Measurement|undefined {
  return reviewed.find(r=>r.sector===sector&&r.plotNumbers.includes(plotNumber))
}
export function dimensionExpression(record:Measurement,unit:'m'|'ft'='m'):string {
  const terms=record.terms.map(n=>(n*(unit==='ft'?metresToFeet:1)).toFixed(2))
  return record.formulaKind==='average-times'?`(${terms[0]} + ${terms[1]}) / 2 x ${terms[2]}`:`${terms[0]} x ${terms[1]}`
}
