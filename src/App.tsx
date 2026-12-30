import type { Map as LeafletMap } from 'leaflet'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import FarmMap from './FarmMap'
import Intro from './Intro'
import SimMap from './SimMap'
import Simulator from './Simulator'
import { GRIDS, PRICE_PER_MWH, STATUS } from './lib/constants'
import { FARMS, PLANNED, UNPLACED } from './lib/data'
import { annualGWh, byGrid, forecast, revenueM, totals } from './lib/engine'
import { fmt, usdM } from './lib/format'
import { PLANTS, allGrids, areaKm2, maxMw, nearestGrid, withPlants, type LatLng, type PlantType, type SimPlant } from './lib/plants'
import type { Farm, PlannedSite } from './lib/types'

const TOTAL = totals(FARMS)
const FUTURE_MW = PLANNED.reduce((s, p) => s + (p.mw ?? 0), 0)
const BY_GRID = byGrid(FARMS)
const PROJECTS = [...PLANNED, ...UNPLACED]
const VIEWS = {
  today: { label: 'Today', data: { ...TOTAL, growth: 1, grids: BY_GRID.map((g) => ({ ...g, addedMw: 0, oldPct: g.sharePct ?? 0 })) }, note: 'Solar capacity against 2026 peak demand.' },
  likely: { label: '2035 likely', data: forecast(FARMS, PROJECTS, 'likely'), note: 'Assumes projects under construction finish, half of approved ones are built, and 13% of proposals are.' },
  all: { label: '2035 all built', data: forecast(FARMS, PROJECTS, 'all'), note: 'Assumes every future project with a published size is built. An upper limit, not an expectation.' },
}

const Big = ({ value, unit, label, was }: { value: string; unit?: string; label: string; was?: string | false | null }) => (
  <div>
    <div className="text-2xl font-bold text-ink">{value}{unit && <span className="ml-1 text-sm font-normal text-muted">{unit}</span>}</div>
    <div className="text-muted">{label}</div>
    {was && <div className="text-muted">{was}</div>}
  </div>
)

const pct = (n: number) => (n > 0 && n < 0.1 ? 'under 0.1%' : `${fmt(n, 1)}%`)

/** One grid: capacity, sales, share of peak demand, and a bar split into today, planned and simulated. */
const GridLine = ({ name, g, note, before }: { name: string; g: { mw: number; revenueM: number; sharePct: number | null; oldPct: number; simPct: number }; note?: string; before?: number | null }) => (
  <>
    <div className="grid grid-cols-[1fr_76px_64px_86px] gap-2">
      <span className="text-ink">{name}</span>
      <span className="text-right">{fmt(g.mw)} MW</span>
      <span className="text-right text-money">{usdM(g.revenueM)}</span>
      <span className={`text-right ${g.sharePct === null ? 'text-muted' : 'font-semibold text-ink'}`}>{g.sharePct === null ? note : <>{before != null && <span className="font-normal text-muted">{fmt(before)}% → </span>}{fmt(g.sharePct)}%</>}</span>
    </div>
    {g.sharePct !== null && <div className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-line"><div className="bg-solar" style={{ width: `${g.oldPct}%` }} /><div className="bg-[#e0b400]" style={{ width: `${g.sharePct - g.simPct - g.oldPct}%` }} /><div className="bg-sim" style={{ width: `${g.simPct}%` }} /></div>}
  </>
)

const FarmRow = memo(function FarmRow({ farm, open, onToggle }: { farm: Farm; open: boolean; onToggle: (id: string) => void }) {
  const ref = useRef<HTMLLIElement>(null)
  useEffect(() => { if (open) ref.current?.scrollIntoView({ block: 'nearest' }) }, [open])
  const gwh = annualGWh(farm)
  const feeds = GRIDS.filter((g) => farm.grids[g.id]).map((g) => g.name).join(' and ')
  return (
    <li ref={ref} className="border-t border-line">
      <button aria-expanded={open} onClick={() => onToggle(farm.id)} className={`grid w-full grid-cols-[1fr_72px_64px] gap-2 px-5 py-2 text-left ${open ? 'bg-line' : 'hover:bg-line/60'}`}>
        <span className="text-ink">{farm.name}</span>
        <span className="text-right text-ink">{fmt(farm.acMw)} MW</span>
        <span className="text-right text-money">{usdM(revenueM(gwh))}</span>
        {open && <span className="col-span-3 text-muted">{fmt(gwh)} GWh a year, {fmt(farm.areaKm2, 1)} km², feeds {feeds}{farm.commissioned && `, running since ${farm.commissioned.slice(0, 4)}`}</span>}
      </button>
    </li>
  )
})

const FutureRow = memo(function FutureRow({ site, open, onToggle }: { site: PlannedSite; open: boolean; onToggle: (id: string) => void }) {
  const ref = useRef<HTMLLIElement>(null)
  useEffect(() => { if (open) ref.current?.scrollIntoView({ block: 'nearest' }) }, [open])
  return (
    <li ref={ref} className={`border-t border-line ${open ? 'bg-line' : ''}`}>
      <button aria-expanded={open} onClick={() => onToggle(site.id)} className="grid w-full grid-cols-[1fr_72px_76px] gap-2 px-5 py-2 text-left hover:bg-line/60">
        <span>{site.name}</span>
        <span className="text-right">{site.mw ? `${fmt(site.mw)} MW` : '—'}</span>
        <span className="text-right text-muted">{STATUS[site.status]}</span>
      </button>
      {open && (
        <p className="px-5 pb-2 text-muted">
          {fmt(site.areaKm2, 1)} km²{site.opens && `, expected ${site.opens}`}. Border: {site.border}.{' '}
          <a href={site.source} target="_blank" rel="noreferrer" className="text-money underline underline-offset-2">Source</a>
        </p>
      )}
    </li>
  )
})

export default function App() {
  const [selected, setSelected] = useState<string | null>(null)
  const [intro, setIntro] = useState(true)
  const [tab, setTab] = useState<'running' | 'future'>('running')
  const [view, setView] = useState<keyof typeof VIEWS>('today')
  const [mode, setMode] = useState<'real' | 'sim'>('real')
  const [map, setMap] = useState<LeafletMap | null>(null)
  const [plants, setPlants] = useState<SimPlant[]>([])
  const [openPlant, setOpenPlant] = useState<number | null>(null)
  const [drawing, setDrawing] = useState<PlantType | null>(null)
  const nextId = useRef(1), mapBox = useRef<HTMLElement>(null)
  const { data: base, note } = VIEWS[view], ahead = view !== 'today', sim = mode === 'sim', built = sim && plants.length > 0
  const data = useMemo(() => withPlants(base, sim ? plants : [], ahead ? 'peak2035' : 'peak'), [base, sim, plants, ahead])
  const year = ahead ? 'peak2035' : 'peak', whole = allGrids(data.grids, year)
  // What the small "before" figures compare with: the same view without your plants, or today
  const before = built ? base : ahead ? VIEWS.today.data : null, word = built ? 'before' : 'now'
  const draw = useCallback((t: PlantType) => { setDrawing(t); mapBox.current?.scrollIntoView({ block: 'nearest' }) }, [])
  const cancel = useCallback(() => setDrawing(null), [])
  const done = useCallback((ring: LatLng[]) => {
    if (!drawing) return
    const id = nextId.current++, km2 = areaKm2(ring)
    setPlants((all) => [...all, { id, type: drawing, ring, areaKm2: km2, mw: maxMw(drawing, km2), runs: PLANTS[drawing].runs, grid: nearestGrid(ring) }])
    setOpenPlant(id); setDrawing(null)
  }, [drawing])
  const change = useCallback((id: number, next: Partial<SimPlant>) => setPlants((all) => all.map((p) => (p.id === id ? { ...p, ...next } : p))), [])
  const remove = useCallback((id: number) => setPlants((all) => all.filter((p) => p.id !== id)), [])
  // Stable callbacks, so the map and the unchanged rows skip rendering
  const select = useCallback((id: string) => { setSelected(id); setTab(PLANNED.some((p) => p.id === id) ? 'future' : 'running') }, [])
  const toggle = useCallback((id: string) => setSelected((now) => (now === id ? null : id)), [])
  return (
    <>
    <Intro open={intro} farms={FARMS.length} onStart={() => setIntro(false)} />
    <div inert={intro} className="flex min-h-full flex-col lg:h-full lg:flex-row">
      <main ref={mapBox} className="relative isolate h-[55vh] lg:h-auto lg:flex-1">
        <FarmMap selected={selected} onSelect={select} simulating={sim} onMap={setMap} />
        {map && sim && <SimMap map={map} plants={plants} drawing={drawing} onDone={done} onCancel={cancel} />}
        {selected && <button onClick={() => setSelected(null)} className="absolute right-3 top-3 z-[1000] rounded-md border border-line bg-panel px-3 py-1.5 font-medium text-ink shadow hover:bg-line">Show all</button>}
      </main>

      <aside className="tnum flex flex-col border-line bg-panel lg:w-[400px] lg:overflow-y-auto lg:border-l">
        <header className="mb-4 bg-gradient-to-r from-[#8f2f17] to-[#c94a16] px-5 py-4 text-[#fff3e0]">
          <div className="flex items-baseline justify-between"><h2 className="text-xl font-bold">SolarView</h2><button onClick={() => setIntro(true)} className="underline underline-offset-2 focus-visible:outline-[#fff3e0]">Intro</button></div>
          <p>{FARMS.length} solar farms in southern and central Arizona</p>
        </header>

        <div role="group" aria-label="Mode" className="mx-5 mb-3 grid grid-cols-2 gap-2">
          {([['real', 'Real solar farms'], ['sim', 'Simulation']] as const).map(([m, label]) => <button key={m} aria-pressed={m === mode} onClick={() => { setMode(m); setDrawing(null) }} className={`rounded-md border px-2 py-2 font-semibold ${m === mode ? (m === 'sim' ? 'border-[#0b6e65] bg-[#0b6e65] text-white' : 'border-money bg-money text-white') : 'border-[#d9b996] hover:bg-line'}`}>{label}</button>)}
        </div>

        {sim && <Simulator plants={plants} open={openPlant} drawing={drawing} onDraw={draw} onOpen={setOpenPlant} onChange={change} onRemove={remove} />}

        <div role="group" aria-label="Forecast" className="mx-5 mb-4 grid grid-cols-3 rounded-md border border-line bg-line/50 p-0.5">
          {(Object.keys(VIEWS) as (keyof typeof VIEWS)[]).map((v) => <button key={v} aria-pressed={v === view} onClick={() => setView(v)} className={`rounded px-2 py-1 ${v === view ? 'bg-panel font-semibold text-ink shadow-sm' : 'text-muted hover:text-ink'}`}>{VIEWS[v].label}</button>)}
        </div>

        <section aria-label="Totals" aria-live="polite" className="grid grid-cols-2 gap-x-4 gap-y-4 px-5 pb-5">
          <Big value={fmt(data.mw)} unit="MW" label="total capacity" was={before && `${word} ${fmt(before.mw)}`} />
          <Big value={usdM(data.revenueM)} label="sales a year" was={before && `${word} ${usdM(before.revenueM)}`} />
          <Big value={fmt(data.gwh)} unit="GWh" label="energy a year" was={before && `${word} ${fmt(before.gwh)}`} />
          <Big value={`${fmt(data.statePct, 1)}%`} label="of Arizona's electricity" was={before && `${word} ${fmt(before.statePct, 1)}%`} />
        </section>

        <section className="border-t border-line px-5 py-4">
          <h3 className="font-semibold text-ink">Share of each local grid</h3>
          <p className="mb-3 text-muted">{built && 'Solar plus your plants. '}{note}{ahead && ` Demand grows ${fmt((base.growth - 1) * 100)}%, so shares can fall.`}{data.grids.some((g) => (g.sharePct ?? 0) > 100) && ' Above 100% means more capacity than the grid needs at its peak.'}</p>
          <div className="mb-3 border-b border-line pb-3 font-semibold">
            <GridLine name="All local grids" g={whole} before={before && allGrids(withPlants(before, [], year).grids, before === base ? year : 'peak').sharePct} />
            <p className="mt-1.5 font-normal text-muted">
              {!built ? `APS, SRP and TEP together, ${fmt(whole.peak)} MW at peak.`
                : whole.simMw > 0 ? <><b className="text-[#0b6e65]">Your simulation: {pct(whole.simPct)}</b> of the whole grid, {fmt(whole.simMw)} of {fmt(whole.peak)} MW at peak (APS, SRP and TEP together).</>
                : 'Your plants feed other grids, so they add nothing to APS, SRP or TEP.'}
            </p>
          </div>
          <ul className="space-y-2.5">
            {data.grids.map((g, k) => (
              <li key={g.id}><GridLine name={g.name} g={g} note={g.note} before={before?.grids[k].sharePct} /></li>
            ))}
          </ul>
        </section>

        {!sim && <section className="flex min-h-0 flex-1 lg:min-h-72 flex-col border-t border-line pt-4">
          <div role="tablist" aria-label="Solar farms" className="flex gap-1 border-b border-line px-5">
            {([['running', `Operating (${FARMS.length})`, 'border-solar'], ['future', `Future (${PLANNED.length + UNPLACED.length})`, 'border-future']] as const).map(([id, label, edge]) => (
              <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`-mb-px border-b-4 px-2 pb-1.5 ${tab === id ? `${edge} font-semibold` : 'border-transparent text-muted hover:text-ink'}`}>{label}</button>
            ))}
          </div>
          <div role="tabpanel" className="scroll min-h-40 flex-1 overflow-y-auto max-lg:max-h-[60vh]">
            {tab === 'running' ? (
              <ul>{FARMS.map((f) => <FarmRow key={f.id} farm={f} open={f.id === selected} onToggle={toggle} />)}</ul>
            ) : (
              <>
                <p className="px-5 py-2 text-muted">{fmt(FUTURE_MW)} MW reported across {PLANNED.length} mapped sites, not counted in the totals above. Many proposals are never built.</p>
                <ul>{PLANNED.map((p) => <FutureRow key={p.id} site={p} open={p.id === selected} onToggle={toggle} />)}</ul>
                <h3 className="border-t border-line px-5 pb-1 pt-4 font-semibold">Announced, no border published</h3>
                <ul className="px-5 pb-4 text-muted">{UNPLACED.map((u) => <li key={u.name} className="flex justify-between gap-3 py-0.5"><span>{u.name}, {u.county} County</span><span>{u.mw ? `${fmt(u.mw)} MW` : '—'}</span></li>)}</ul>
              </>
            )}
          </div>
        </section>}
        <p className="border-t border-line px-5 py-2.5 text-xs text-muted">{sim ? `A what-if estimate, not a real project. Every plant sells at $${PRICE_PER_MWH} per MWh. Sales are not profit, and demand stays the same.` : `Energy, sales and 2035 figures are estimates, at $${PRICE_PER_MWH} per MWh.`}</p>
      </aside>
    </div>
    </>
  )
}
