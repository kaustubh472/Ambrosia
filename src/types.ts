export type PlotStatus = 'available' | 'pending_approval' | 'token_taken' | 'sold' | 'unverified' | 'unavailable'
export type Plot = { id: string; sector: number; number: number; area: number | null; status: PlotStatus; facing?: string | null; rate?: number | null; polygon?: [number, number][] | null; mappingReview?: 'source-matched' | 'unresolved'; sourceRef?: string }
