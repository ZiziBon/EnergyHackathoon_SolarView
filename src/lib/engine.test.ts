import { recentSearch } from './imagery'
import { describe, expect, it } from 'vitest'
import { GRIDS } from './constants'
import { FARMS, NORTH_GEOM, PLANNED, UNPLACED } from './data'
import { annualGWh, byGrid, totals, forecast } from './engine'

const farm = (n: string) => FARMS.find((f) => f.name.startsWith(n))!

describe('future sites', () => {
  it('has unique, sourced sites that never double as operating farms', () => {
    expect(new Set([...PLANNED, ...FARMS].map((s) => s.id)).size).toBe(PLANNED.length + FARMS.length)
    const running = new Set(FARMS.map((f) => f.name))
    for (const s of PLANNED) {
      expect(s.source, s.name).toMatch(/^https:/)
      expect(running.has(s.name), s.name).toBe(false)
      expect(s.areaKm2, s.name).toBeGreaterThan(0.1)
    }
    for (const u of UNPLACED) expect(PLANNED.some((s) => s.name === u.name), u.name).toBe(false)
  })
  it('stays inside Arizona and out of the northern mask', () => {
    const inside = (x: number, y: number, r: number[][]) => r.reduce((c, [a, b], i) => { const [d, e] = r[(i || r.length) - 1]; return b > y !== e > y && x < ((d - a) * (y - b)) / (e - b) + a ? !c : c }, false)
    const north = NORTH_GEOM.type === 'Polygon' ? [NORTH_GEOM.coordinates] : NORTH_GEOM.coordinates
    for (const s of PLANNED) for (const p of s.geometry.type === 'Polygon' ? [s.geometry.coordinates] : s.geometry.coordinates) for (const [x, y] of p[0]) {
      expect(x > -114.9 && x < -109 && y > 31.3 && y < 35, s.name).toBe(true)
      expect(north.some((q) => inside(x, y, q[0])), s.name).toBe(false)
    }
  })
})

describe('2035 forecast', () => {
  const projects = [...PLANNED, ...UNPLACED], likely = forecast(FARMS, projects, 'likely'), all = forecast(FARMS, projects, 'all')
  it('adds exactly the weighted MW, and the grids add up to the total', () => {
    const sum = (w: Record<string, number>) => projects.reduce((s, p) => s + (p.status ? (p.mw ?? 0) * w[p.status] : 0), 0)
    expect(likely.addedMw).toBeCloseTo(sum({ building: 1, approved: 0.5, proposed: 0.13 }), 3)
    expect(all.addedMw).toBeCloseTo(sum({ building: 1, approved: 1, proposed: 1 }), 3)
    for (const f of [likely, all]) expect(f.grids.reduce((s, g) => s + g.mw, 0)).toBeCloseTo(f.mw, 0)
    expect(forecast(FARMS, [], 'all').mw).toBeCloseTo(totals(FARMS).mw, 6)
  })
  it('sends a project with a known buyer to that grid only', () => {
    const f = forecast(FARMS, [{ mw: 100, status: 'building', grids: { SRP: 1 } }], 'likely')
    expect(f.grids.map((g) => Math.round(g.addedMw))).toEqual([0, 100, 0, 0, 0, 0])
  })
  it('has no circles: every future outline is a real, named boundary', () => {
    for (const s of PLANNED) {
      expect(s.border, s.name).toBeTruthy()
      if (s.grids) expect(Object.values(s.grids).reduce((x, y) => x + y, 0), s.name).toBe(1)
      const r = s.geometry.type === 'Polygon' ? s.geometry.coordinates[0] : s.geometry.coordinates[0][0]
      const n = r.length - 1, cx = r.slice(1).reduce((t, p) => t + p[0], 0) / n, cy = r.slice(1).reduce((t, p) => t + p[1], 0) / n
      const d = r.map(([x, y]) => Math.hypot((x - cx) * 0.84, y - cy))
      expect(n > 12 && Math.max(...d) / Math.min(...d) < 1.05, s.name).toBe(false)
    }
  })
})

describe('solar totals', () => {
  it('computes output and sales by hand-checked formula', () => {
    expect(annualGWh(farm('Sonoran Solar'))).toBeCloseTo((504.4 * 2850 * 0.8 * 0.96) / 1000)
    expect(annualGWh(farm('Solana'))).toBeCloseTo((280 * 8760 * 0.32) / 1000)
    const t = totals(FARMS)
    expect(t.revenueM).toBeCloseTo((t.gwh * 55) / 1000)
    expect(Math.abs(t.statePct - 18.9)).toBeLessThan(2) // EIA September 2026 benchmark
  })
  it('gives every megawatt to exactly one grid', () => {
    const known = new Set<string>(GRIDS.map((g) => g.id))
    for (const f of FARMS) {
      expect(Object.keys(f.grids).every((g) => known.has(g)), f.name).toBe(true)
      expect(Object.values(f.grids).reduce((a, b) => a + b, 0), f.name).toBeCloseTo(f.acMw, 0)
    }
    const g = byGrid(FARMS), t = totals(FARMS)
    expect(Math.abs(g.reduce((s, x) => s + x.mw, 0) - t.mw)).toBeLessThan(0.5)
    expect(Math.abs(g.reduce((s, x) => s + x.revenueM, 0) - t.revenueM)).toBeLessThan(0.5)
  })
  it('splits Atlas between APS and California', () => {
    expect(farm('Atlas').grids).toEqual({ AZPS: 300, CISO: 700 })
  })
  it('measures share against each utility peak', () => {
    for (const g of byGrid(FARMS)) g.peak ? expect(g.sharePct).toBeCloseTo((g.mw / g.peak) * 100) : expect(g.sharePct).toBeNull()
  })
})

it('asks for photos from the last 120 days, newest first', () => {
  const q = recentSearch(new Date('2026-12-30T12:00:00Z'))
  expect(JSON.stringify(q)).toContain('["2026-09-01T00:00:00Z","2026-12-30T23:59:59Z"]')
  expect(q.sortby[0].direction).toBe('desc')
})

it('draws McFarland B and Ironwood on their own sites, and no farm too small for its MW', () => {
  const b = FARMS.find((f) => f.name.startsWith('McFarland B'))!, i = PLANNED.find((s) => s.name === 'Ironwood Solar')!
  expect(Math.hypot((b.at[0] + 113.476) * 93, (b.at[1] - 32.9575) * 111)).toBeLessThan(4)
  expect((i.geometry.coordinates as number[][][]).flat()[0][0]).toBeLessThan(-113.57)
  for (const f of FARMS) if (f.acMw >= 100) expect(f.acMw / f.areaKm2, f.name).toBeLessThan(65)
})
