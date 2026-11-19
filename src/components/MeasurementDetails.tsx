import { useState } from 'react'
import { ExternalLink, Ruler } from 'lucide-react'
import type { Plot } from '../types'
import { dimensionExpression, getMeasurement } from '../lib/measurements'

export function MeasurementDetails({ plot }: { plot: Pick<Plot,'sector'|'number'|'area'> }) {
  const [unit, setUnit] = useState<'m' | 'ft'>('ft')
  const record = getMeasurement(plot.sector, plot.number)
  if (!record) return <p className="measurement-unavailable">Dimensions not available</p>

  const difference = plot.area !== null && record.printedAreaSqFt !== null
    ? record.printedAreaSqFt - plot.area
    : null
  const hasAreaEvidence = record.printedAreaSqM !== null || record.printedAreaSqFt !== null

  return <section className="measurement-panel">
    <div className="measurement-title"><Ruler size={19} /><h3>Dimensions from source scan</h3></div>
    <div className="measurement-meta"><span className="badge available">Source checked</span><span>Sector {record.sector} · Page {record.sourcePage}</span></div>
    <label className="unit-control">Display units<select value={unit} onChange={e => setUnit(e.target.value as 'm' | 'ft')}>
      <option value="m">Metres · original</option><option value="ft">Feet · converted</option>
    </select></label>
    <div className="dimension-formula"><strong>{dimensionExpression(record, unit)}</strong><span>{unit === 'm' ? 'metres' : 'feet — converted'}</span></div>
    <p className="measurement-explanation">{record.formulaKind === 'average-times'
      ? 'The source averages two measurements, then multiplies by another. It does not identify all four side lengths or their directions.'
      : 'Two dimensions are printed in the source. Frontage, depth and directions are not labelled.'}</p>
    {hasAreaEvidence && <dl className="measurement-areas">
      {record.printedAreaSqM !== null && <div><dt>Printed area · sq m</dt><dd>{record.printedAreaSqM.toLocaleString('en-IN')}</dd></div>}
      {record.printedAreaSqFt !== null && <div><dt>Printed area · sq ft</dt><dd>{record.printedAreaSqFt.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</dd></div>}
    </dl>}
    {difference !== null && Math.abs(difference) > .001 && <p className="measurement-discrepancy">Source area differs by {difference > 0 ? '+' : ''}{difference.toFixed(2)} sq ft. Both values are retained for admin review; pricing still uses the inventory area.</p>}
    {record.formulaNeedsReview && <p className="measurement-discrepancy">The printed formula calculates to {record.calculatedAreaSqM} sq m, while the scan prints {record.printedAreaSqM} sq m. Source discrepancy requires review; neither value has been silently corrected.</p>}
    <details><summary>Original expression & source context</summary><p>{record.expression} metres</p><p>Printed row: {record.rangeText}. A grouped row applies to each explicitly listed plot.</p><p>{record.sourceHeader}. Feet conversions use 1 m = 3.28084 ft; printed source areas are never recalculated.</p></details>
    <a className="secondary full" href={record.sourceImage} target="_blank" rel="noreferrer">View original scan <ExternalLink size={15} /></a>
    <small>Checked against the scan; not survey certified.</small>
  </section>
}
