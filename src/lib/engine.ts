import { CHANCE, CSP_CAPACITY_FACTOR, EIA_SEPT_2026_GWH, GRIDS, HEAT_FACTOR, NEW_DC_RATIO, PERFORMANCE_RATIO, POA, PRICE_PER_MWH, SEPT_FRACTION } from './constants'
import type { Farm, PlannedSite } from './types'

/** Modelled yearly output in GWh. */
export function annualGWh(f: Farm): number {
  if (f.tech === 'CSP') return (f.acMw * 8760 * CSP_CAPACITY_FACTOR) / 1000
  const sun = /fixed/.test(f.tracking) ? POA.fixed : POA.tracking
  return (f.dcMw * sun * PERFORMANCE_RATIO * HEAT_FACTOR) / 1000
}

/** Yearly sales in $ million. */
export const revenueM = (gwh: number) => (gwh * PRICE_PER_MWH) / 1000

export function totals(farms: Farm[]) {
  const mw = farms.reduce((s, f) => s + f.acMw, 0)
  const gwh = farms.reduce((s, f) => s + annualGWh(f), 0)
  return { mw, gwh, revenueM: revenueM(gwh), statePct: ((gwh * SEPT_FRACTION) / EIA_SEPT_2026_GWH) * 100 }
}

/** Solar capacity, sales and share of peak demand for each grid operator. */
export function byGrid(farms: Farm[]) {
  return GRIDS.map((g) => {
    let mw = 0, gwh = 0
    for (const f of farms) {
      const part = f.grids[g.id] ?? 0
      mw += part
      gwh += annualGWh(f) * (part / f.acMw)
    }
    return { ...g, mw, revenueM: revenueM(gwh), sharePct: g.peak ? (mw / g.peak) * 100 : null }
  })
}

/** Yearly GWh from each new MW (tracking panels). */
export const GWH_PER_NEW_MW = (NEW_DC_RATIO * POA.tracking * PERFORMANCE_RATIO * HEAT_FACTOR) / 1000

type Project = Partial<Pick<PlannedSite, 'status' | 'grids'>> & { mw: number | null }

/**
 * Totals and grid shares in 2035: today's farms plus a share of the planned MW, against 2035 demand.
 * Projects with no announced buyer are split between the grids the way today's solar is.
 */
export function forecast(farms: Farm[], projects: Project[], scenario: keyof typeof CHANCE) {
  const now = totals(farms), grids = byGrid(farms)
  const added = Object.fromEntries(GRIDS.map((g) => [g.id, 0]))
  let open = 0
  for (const p of projects) {
    if (!p.mw || !p.status) continue
    const mw = p.mw * CHANCE[scenario][p.status]
    if (p.grids) for (const [id, part] of Object.entries(p.grids)) added[id] += mw * part
    else open += mw
  }
  const rows = grids.map((g) => {
    const extra = added[g.id] + open * (g.mw / now.mw)
    return { ...g, addedMw: extra, mw: g.mw + extra, revenueM: g.revenueM + revenueM(extra * GWH_PER_NEW_MW), sharePct: g.peak2035 ? ((g.mw + extra) / g.peak2035) * 100 : null, oldPct: g.peak2035 ? (g.mw / g.peak2035) * 100 : 0 }
  })
  const addedMw = rows.reduce((s, r) => s + r.addedMw, 0), gwh = now.gwh + addedMw * GWH_PER_NEW_MW
  // Arizona's electricity use is assumed to grow as fast as the three utilities' combined peak.
  const sum = (k: 'peak' | 'peak2035') => GRIDS.reduce((s, g) => s + (g[k] ?? 0), 0), growth = sum('peak2035') / sum('peak')
  return { addedMw, growth, mw: now.mw + addedMw, gwh, revenueM: revenueM(gwh), statePct: (now.statePct * gwh) / now.gwh / growth, grids: rows }
}
