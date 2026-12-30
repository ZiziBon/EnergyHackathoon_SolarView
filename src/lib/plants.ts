import { GRIDS, PRICE_PER_MWH } from './constants'
import { FARMS, NORTH_GEOM, STATE_GEOM } from './data'
import { GWH_PER_NEW_MW } from './engine'
import type { Area, GridId } from './types'

export type PlantType = 'solar' | 'wind' | 'coal' | 'oil' | 'nuclear'
export type LatLng = [number, number]

interface PlantSpec {
  name: string
  /** MW that fit on 1 km². */
  mwPerKm2: number
  /** A real Arizona plant to compare the size with. */
  real?: { name: string; mw: number }
  /** Share of the year at full output. */
  runs: number
  /** Build cost, $ per kW, low to high (Lazard LCOE+, July 2026). */
  cost: [number, number]
  /** Tonnes of CO2 from the plant itself, per MWh. */
  co2: number
  /** Gallons of cooling or washing water used per MWh. */
  water: number
  note: string
}

const ACRES_PER_KM2 = 247.1, TONNES_PER_MWH = 0.453592 // of 1 lb per kWh
/** Sources and assumptions are listed in the README. */
export const PLANTS: Record<PlantType, PlantSpec> = {
  solar: { name: 'Solar farm', mwPerKm2: 43, runs: (GWH_PER_NEW_MW * 1000) / 8760, cost: [1250, 1850], co2: 0, water: 1, note: 'As dense as the farms already running in Arizona.' },
  wind: { name: 'Wind farm', mwPerKm2: 3, runs: 0.25, cost: [1900, 2750], co2: 0, water: 0, note: 'Turbines need wide spacing, so few MW fit. Most of the land stays usable.' },
  coal: { name: 'Coal plant', mwPerKm2: ACRES_PER_KM2, real: { name: 'the former Navajo coal plant', mw: 2250 }, runs: 0.487, cost: [3495, 7405], co2: 2.31 * TONNES_PER_MWH, water: 687, note: 'Mines are not included in the area.' },
  oil: { name: 'Oil plant', mwPerKm2: ACRES_PER_KM2, runs: 0.089, cost: [1100, 1650], co2: 2.46 * TONNES_PER_MWH, water: 826, note: 'US oil plants mostly wait as backup, so yearly output is low.' },
  nuclear: { name: 'Nuclear plant', mwPerKm2: ACRES_PER_KM2, real: { name: 'Palo Verde', mw: 3937 }, runs: 0.91, cost: [12300, 17570], co2: 0, water: 672, note: 'The most energy per km² of the five types.' },
}

export interface SimPlant { id: number; type: PlantType; ring: LatLng[]; areaKm2: number; mw: number; runs: number; grid: GridId }

export const maxMw = (type: PlantType, areaKm2: number) => Math.max(1, Math.round(areaKm2 * PLANTS[type].mwPerKm2))

/** What one simulated plant does in a year. Money is in $ million, water in million gallons, CO2 in tonnes. */
export function effect(p: Pick<SimPlant, 'type' | 'mw' | 'runs'>) {
  const s = PLANTS[p.type], gwh = (p.mw * 8760 * p.runs) / 1000
  return { mw: p.mw, gwh, revenueM: (gwh * PRICE_PER_MWH) / 1000, costM: s.cost.map((c) => (c * p.mw) / 1000) as [number, number], co2: gwh * 1000 * s.co2, waterM: (gwh * s.water) / 1000 }
}

export function effects(plants: SimPlant[]) {
  return plants.map(effect).reduce((a, b) => ({ mw: a.mw + b.mw, gwh: a.gwh + b.gwh, revenueM: a.revenueM + b.revenueM, costM: [a.costM[0] + b.costM[0], a.costM[1] + b.costM[1]] as [number, number], co2: a.co2 + b.co2, waterM: a.waterM + b.waterM }),
    { mw: 0, gwh: 0, revenueM: 0, costM: [0, 0] as [number, number], co2: 0, waterM: 0 })
}

interface GridRow { id: GridId; mw: number; revenueM: number; sharePct: number | null }
interface Outlook<G extends GridRow> { mw: number; gwh: number; revenueM: number; statePct: number; grids: G[] }

/** Adds simulated plants on top of a solar outlook. Demand stays the same, so they replace other power. The input is not changed. */
export function withPlants<G extends GridRow>(base: Outlook<G>, plants: SimPlant[], year: 'peak' | 'peak2035') {
  const sum = effects(plants)
  return {
    mw: base.mw + sum.mw, gwh: base.gwh + sum.gwh, revenueM: base.revenueM + sum.revenueM,
    statePct: (base.statePct * (base.gwh + sum.gwh)) / base.gwh,
    grids: base.grids.map((g) => {
      const mine = effects(plants.filter((p) => p.grid === g.id)), peak = GRIDS.find((x) => x.id === g.id)![year]
      const simPct = peak ? (mine.mw / peak) * 100 : 0
      return { ...g, mw: g.mw + mine.mw, revenueM: g.revenueM + mine.revenueM, simPct, sharePct: g.sharePct === null ? null : g.sharePct + simPct }
    }),
  }
}

/** APS, SRP and TEP as one grid: capacity against their combined peak demand. Grids that are mostly outside Arizona have no peak here and are left out. */
export function allGrids(rows: (GridRow & { simPct: number; oldPct: number })[], year: 'peak' | 'peak2035') {
  let peak = 0, mw = 0, revenueM = 0, simMw = 0, oldMw = 0
  for (const g of rows) {
    const p = GRIDS.find((x) => x.id === g.id)![year]
    if (!p) continue
    peak += p; mw += g.mw; revenueM += g.revenueM; simMw += (g.simPct * p) / 100; oldMw += (g.oldPct * p) / 100
  }
  const pct = (n: number) => (n / peak) * 100
  return { peak, mw, revenueM, simMw, sharePct: pct(mw), simPct: pct(simMw), oldPct: pct(oldMw) }
}

// ---------- the drawn area ----------
const polys = (g: Area) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates) as LatLng[][][]
const inRing = (x: number, y: number, r: LatLng[]) => {
  let c = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c
  return c
}
const inArea = (x: number, y: number, g: Area) => polys(g).some((p) => inRing(x, y, p[0]) && !p.slice(1).some((h) => inRing(x, y, h)))
/** Is this [lat, lon] point in the part of Arizona the app covers? */
export const inScope = ([lat, lon]: LatLng) => inArea(lon, lat, STATE_GEOM) && !inArea(lon, lat, NORTH_GEOM)

export function areaKm2(ring: LatLng[]) {
  const lat = ring.reduce((s, p) => s + p[0], 0) / ring.length, k = 111.32 * Math.cos((lat * Math.PI) / 180) * 110.9
  return (Math.abs(ring.reduce((s, [y, x], i) => { const [b, a] = ring[(i || ring.length) - 1]; return s + a * y - x * b }, 0)) / 2) * k
}

const side = (a: LatLng, b: LatLng, c: LatLng) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))
const crosses = (r: LatLng[]) => r.some((a, i) => r.some((c, j) => {
  if (j <= i + 1 || (i === 0 && j === r.length - 1)) return false
  const b = r[i + 1], d = r[(j + 1) % r.length]
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0
}))

/** Why this area cannot be used, or null when it is fine. */
export function problem(ring: LatLng[]): string | null {
  if (ring.length < 3) return 'Mark at least 3 corners.'
  if (crosses(ring)) return 'The border crosses itself. Undo the last corner.'
  if (areaKm2(ring) < 0.05) return 'That area is too small. Zoom in or draw a bigger one.'
  const out = ring.some((a, i) => { const b = ring[(i + 1) % ring.length]; return Array.from({ length: 50 }, (_, k) => k / 50).some((t) => !inScope([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])) })
  return out ? 'Keep the area inside Arizona and out of the hatched north.' : null
}

/** Operating farms under the drawn area. */
export function overlaps(ring: LatLng[]) {
  const xy = ring.map(([y, x]) => [x, y] as LatLng), xs = xy.map((p) => p[0]), ys = xy.map((p) => p[1])
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  return FARMS.filter((f) => polys(f.geometry).some(([r]) => {
    const near = r.some(([x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1), bx = r.map((p) => p[0]), by = r.map((p) => p[1])
    if (!near && (Math.max(...bx) < x0 || Math.min(...bx) > x1 || Math.max(...by) < y0 || Math.min(...by) > y1)) return false
    return r.some(([x, y]) => inRing(x, y, xy)) || xy.some(([x, y]) => inRing(x, y, r))
      || r.some((a, i) => i > 0 && xy.some((c, j) => { const b = r[i - 1], d = xy[(j + 1) % xy.length]; return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0 }))
  })).map((f) => f.name)
}

/** The grid that takes most of the output of the closest operating farm. */
export function nearestGrid(ring: LatLng[]): GridId {
  const lat = ring.reduce((s, p) => s + p[0], 0) / ring.length, lon = ring.reduce((s, p) => s + p[1], 0) / ring.length
  const far = (f: (typeof FARMS)[number]) => ((f.at[0] - lon) * 0.835) ** 2 + (f.at[1] - lat) ** 2
  const f = FARMS.reduce((a, b) => (far(b) < far(a) ? b : a))
  return (Object.entries(f.grids) as [GridId, number][]).reduce((a, b) => (b[1] > a[1] ? b : a))[0]
}
