import type { GridId } from './types'

/** peak = 2026 peak demand in MW, peak2035 = the utility's forecast; null where Arizona is only a small part of the grid. */
export const GRIDS: { id: GridId; name: string; peak: number | null; peak2035?: number; note?: string }[] = [
  { id: 'AZPS', name: 'APS', peak: 9164, peak2035: 12000 },
  { id: 'SRP', name: 'SRP', peak: 9072, peak2035: 14096 },
  // TEP publishes no 2035 figure that we could find: 1.2% a year from its last plan, plus 286 MW of signed data-center load
  { id: 'TEPC', name: 'TEP', peak: 2421, peak2035: 2980 },
  { id: 'CISO', name: 'California', peak: null, note: 'exported' },
  { id: 'WALC', name: 'Federal (WAPA)', peak: null, note: 'multi-state' },
  { id: 'COOP', name: 'Trico co-op', peak: null, note: 'local co-op' },
]

export const EIA_SEPT_2026_GWH = 12389 // all Arizona generation
export const SEPT_FRACTION = 0.085 // September's share of annual solar output

export const PRICE_PER_MWH = 55 // $, assumed wholesale tariff
/** Sunlight on the panels, kWh/m²/yr, typical for the southern Arizona desert. */
export const POA = { tracking: 2850, fixed: 2400 }
export const PERFORMANCE_RATIO = 0.8 // inverter, dust and transmission losses
export const HEAT_FACTOR = 0.96 // 0.4% lost per °C above 25, at 35 °C
export const CSP_CAPACITY_FACTOR = 0.32

export const STATUS = { building: 'Building', approved: 'Approved', proposed: 'Proposed' } as const

/** Share of each group of projects that gets built, by 2035. */
export const CHANCE = {
  likely: { building: 1, approved: 0.5, proposed: 0.13 }, // 13%: US projects that entered grid queues in 2000–2020 and were running by 2025 (Berkeley Lab). 50% is our assumption.
  all: { building: 1, approved: 1, proposed: 1 },
} as const
export const NEW_DC_RATIO = 1.27 // panel MW per grid MW, the average of today's farms
