import type { MultiPolygon, Polygon } from 'geojson'

export type LngLat = [number, number]
export type Area = Polygon | MultiPolygon
export type GridId = 'AZPS' | 'SRP' | 'TEPC' | 'CISO' | 'WALC' | 'COOP'

export interface Farm {
  id: string
  name: string
  tech: 'PV' | 'CSP'
  tracking: string
  at: LngLat
  acMw: number
  dcMw: number
  areaKm2: number
  commissioned: string | null
  /** MW AC delivered to each grid operator (EIA-860M balancing authority). */
  grids: Partial<Record<GridId, number>>
  geometry: Area
  /** Where the outline came from. */
  footprint: string
}

export interface PlannedSite {
  id: string
  name: string
  /** Reported solar MW, or null when none was published. */
  mw: number | null
  status: 'building' | 'approved' | 'proposed'
  opens: number | null
  /** Who published the outline. */
  border: string
  /** Share of output per grid, or null when no buyer has been announced. */
  grids: Partial<Record<GridId, number>> | null
  areaKm2: number
  source: string
  geometry: Area
}

/** Announced, but no outline is published. status and grids are set only for projects on EIA's planned list. */
export interface Unplaced extends Partial<Pick<PlannedSite, 'status' | 'grids'>> {
  name: string
  mw: number | null
  county: string
}
