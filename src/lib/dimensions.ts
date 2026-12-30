import { getMeasurement, type Measurement } from './measurements'

export type DimensionKind = 'source' | 'manual' | 'estimated' | 'placeholder'
export type DimensionOverride = { a: number; b: number; kind?: 'manual' | 'estimated' | 'placeholder'; updated?: string }
export type DimensionView = {
  kind: DimensionKind
  aFt: number; bFt: number
  aM: number; bM: number
  badge: string
  badgeClass: string
  note: string
  record?: Measurement
}
const PLACEHOLDER_FT = { a: 30, b: 40 }
const FT_PER_M = 1 / 0.3048

/** Dimensions for ANY plot: real scan > manual override > estimate from area > placeholder. Never empty. */
export function resolveDimension(plot: { sector: number; number: number; area: number | null }, override?: DimensionOverride): DimensionView {
  if (override && override.a > 0 && override.b > 0) {
    const kind: DimensionKind = override.kind === 'estimated' || override.kind === 'placeholder' ? override.kind : 'manual'
    return {
      kind,
      aFt: override.a, bFt: override.b,
      aM: override.a / FT_PER_M, bM: override.b / FT_PER_M,
      badge: kind === 'estimated' ? 'Estimated from area' : kind === 'placeholder' ? 'Placeholder' : 'Manually set',
      badgeClass: kind === 'estimated' ? 'available' : kind === 'placeholder' ? 'unverified' : 'pending_approval',
      note: kind === 'estimated'
        ? 'Square estimate derived from the plot area — replace with measured values when available.'
        : kind === 'placeholder'
          ? 'Temporary placeholder dimensions — set the real frontage and depth.'
          : 'Set by the team. Not from the source scan.',
    }
  }
  const record = getMeasurement(plot.sector, plot.number)
  if (record) {
    let aM = record.terms[0]
    let bM = record.terms[1] ?? record.terms[0]
    if (record.formulaKind === 'average-times') { aM = (record.terms[0] + record.terms[1]) / 2; bM = record.terms[2] ?? aM }
    return {
      kind: 'source',
      aFt: aM * FT_PER_M, bFt: bM * FT_PER_M,
      aM, bM,
      badge: 'Source checked', badgeClass: 'available',
      note: 'From the source scan.',
      record,
    }
  }
  if (plot.area != null && plot.area > 0) {
    const sideFt = Math.sqrt(plot.area)
    return {
      kind: 'estimated',
      aFt: sideFt, bFt: sideFt,
      aM: sideFt / FT_PER_M, bM: sideFt / FT_PER_M,
      badge: 'Estimated from area', badgeClass: 'available',
      note: `Square estimate derived from the plot area (${plot.area.toLocaleString('en-IN')} sq ft) — replace with measured values when available.`,
    }
  }
  return {
    kind: 'placeholder',
    aFt: PLACEHOLDER_FT.a, bFt: PLACEHOLDER_FT.b,
    aM: PLACEHOLDER_FT.a / FT_PER_M, bM: PLACEHOLDER_FT.b / FT_PER_M,
    badge: 'Placeholder', badgeClass: 'unverified',
    note: 'Temporary placeholder dimensions — set the real frontage and depth.',
  }
}