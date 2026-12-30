import { describe, expect, it } from 'vitest'
import { FARMS, PLANNED } from './data'
import { byGrid, forecast, totals } from './engine'
import { PLANTS, allGrids, areaKm2, effect, inScope, maxMw, nearestGrid, overlaps, problem, withPlants, type LatLng, type SimPlant } from './plants'

const box = (lat: number, lon: number, d: number): LatLng[] => [[lat, lon], [lat + d, lon], [lat + d, lon + d], [lat, lon + d]]
const plant = (over: Partial<SimPlant> = {}): SimPlant => ({ id: 1, type: 'nuclear', ring: box(33.3, -113, 0.05), areaKm2: 20, mw: 1000, runs: 0.91, grid: 'AZPS', ...over })

describe('simulated plants', () => {
  it('turns MW into energy, sales, cost, CO2 and water', () => {
    const e = effect({ type: 'coal', mw: 1000, runs: 0.5 })
    expect(e.gwh).toBeCloseTo(4380)
    expect(e.revenueM).toBeCloseTo(240.9)
    expect(e.costM).toEqual([3495, 7405])
    expect(e.co2 / 1e6).toBeCloseTo(4.59, 2)
    expect(e.waterM).toBeCloseTo(3009, 0)
    for (const t of ['solar', 'wind', 'nuclear'] as const) expect(effect({ type: t, mw: 100, runs: 0.3 }).co2).toBe(0)
  })
  it('sizes a plant by its land, with no upper limit', () => {
    expect(maxMw('solar', 10)).toBe(430)
    expect(maxMw('wind', 10)).toBe(30)
    expect(maxMw('nuclear', 4)).toBe(988)
    expect(maxMw('nuclear', 40)).toBe(9884)
    const perKm2 = (t: keyof typeof PLANTS) => effect({ type: t, mw: maxMw(t, 100), runs: PLANTS[t].runs }).gwh
    for (const t of ['solar', 'wind', 'coal', 'oil'] as const) expect(perKm2('nuclear')).toBeGreaterThan(perKm2(t))
    expect(perKm2('nuclear') / perKm2('solar')).toBeCloseTo(16.4, 0)
    const pv = FARMS.filter((f) => f.tech === 'PV'), real = pv.reduce((s, f) => s + f.acMw, 0) / pv.reduce((s, f) => s + f.areaKm2, 0)
    expect(PLANTS.solar.mwPerKm2 / real).toBeCloseTo(1, 1)
  })
  it('adds to the chosen grid only and leaves the real figures alone', () => {
    const real = { ...totals(FARMS), grids: byGrid(FARMS) }, saved = JSON.stringify(real)
    const next = withPlants(real, [plant()], 'peak')
    expect(next.mw - real.mw).toBeCloseTo(1000)
    expect(next.grids[0].sharePct! - real.grids[0].sharePct!).toBeCloseTo(1000 / 91.64)
    expect(next.grids.slice(1).map((g) => g.mw)).toEqual(real.grids.slice(1).map((g) => g.mw))
    expect(next.grids.reduce((s, g) => s + g.mw, 0)).toBeCloseTo(next.mw, 0)
    expect(JSON.stringify(real)).toBe(saved)
    expect(withPlants(real, [], 'peak').statePct).toBeCloseTo(real.statePct)
  })
  it('measures 2035 shares against 2035 demand', () => {
    const later = forecast(FARMS, PLANNED, 'likely')
    expect(withPlants(later, [plant({ mw: 1200 })], 'peak2035').grids[0].simPct).toBeCloseTo(10)
  })
})

describe('all local grids together', () => {
  const later = forecast(FARMS, PLANNED, 'all')
  it('shows the simulated share of the combined peak', () => {
    const t = allGrids(withPlants(later, [plant({ mw: 1000 }), plant({ id: 2, mw: 454, grid: 'SRP' })], 'peak2035').grids, 'peak2035')
    expect(t.peak).toBe(12000 + 14096 + 2980)
    expect(t.simPct).toBeCloseTo((1454 / 29076) * 100)
    expect(t.sharePct - allGrids(withPlants(later, [], 'peak2035').grids, 'peak2035').sharePct).toBeCloseTo(t.simPct)
    expect(t.oldPct).toBeCloseTo((byGrid(FARMS).slice(0, 3).reduce((s, g) => s + g.mw, 0) / 29076) * 100)
  })
  it('leaves out plants that feed another grid', () => {
    expect(allGrids(withPlants(later, [plant({ grid: 'CISO' })], 'peak2035').grids, 'peak2035').simMw).toBe(0)
  })
})

describe('drawn areas', () => {
  it('measures area', () => expect(areaKm2(box(33, -112, 0.1))).toBeCloseTo(103.6, 0))
  it('rejects the north, other states, crossed borders and tiny areas', () => {
    expect(problem(box(33.3, -113, 0.05))).toBeNull()
    expect(problem(box(35.5, -112, 0.05))).toMatch(/hatched north/)
    expect(problem(box(33.3, -116, 0.05))).toMatch(/inside Arizona/)
    expect(problem([[34, -112], [36, -112], [34, -111.9]])).toMatch(/hatched north/)
    expect(problem([[33.3, -113], [33.35, -112.95], [33.35, -113], [33.3, -112.95]])).toMatch(/crosses/)
    expect(problem(box(33.3, -113, 0.001))).toMatch(/too small/)
    expect(problem([[33.3, -113], [33.4, -113]])).toMatch(/3 corners/)
    expect(inScope([33.45, -112.07])).toBe(true)
  })
  it('finds the farms underneath and the closest grid', () => {
    const f = FARMS.find((x) => x.tech === 'CSP')!, [lon, lat] = f.at
    expect(overlaps(box(lat - 0.1, lon - 0.1, 0.2))).toContain(f.name)
    expect(overlaps(box(31.6, -112.4, 0.01))).toEqual([])
    expect(f.grids[nearestGrid(box(lat - 0.01, lon - 0.01, 0.02))]).toBeGreaterThan(0)
  })
})
