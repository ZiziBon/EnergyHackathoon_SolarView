import { memo } from 'react'
import { GRIDS } from './lib/constants'
import { fmt, usdM } from './lib/format'
import { PLANTS, effect, effects, maxMw, overlaps, type PlantType, type SimPlant } from './lib/plants'
import type { GridId } from './lib/types'

const TYPES = Object.keys(PLANTS) as PlantType[]
const money = (m: number) => (m >= 1000 ? `$${fmt(m / 1000, 1)}B` : usdM(m))
const range = ([a, b]: [number, number]) => `${money(a)} to ${money(b)}`
const co2 = (t: number) => (t === 0 ? 'None' : t >= 1e6 ? `${fmt(t / 1e6, 1)}M tonnes` : `${fmt(t)} tonnes`)
const water = (m: number) => (m === 0 ? 'None' : m >= 1000 ? `${fmt(m / 1000, 1)}B gallons` : `${fmt(m, m < 10 ? 1 : 0)}M gallons`)

const Costs = ({ e }: { e: ReturnType<typeof effect> }) => (
  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
    {[['Cost to build', range(e.costM)], ['CO₂ a year', co2(e.co2)], ['Water a year', water(e.waterM)]].map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="text-right">{v}</dd></div>)}
  </dl>
)

interface Props {
  plants: SimPlant[]; open: number | null; drawing: PlantType | null
  onDraw: (t: PlantType) => void; onOpen: (id: number | null) => void
  onChange: (id: number, next: Partial<SimPlant>) => void; onRemove: (id: number) => void
}

export default memo(function Simulator({ plants, open, drawing, onDraw, onOpen, onChange, onRemove }: Props) {
  return (
    <section aria-label="Your plants" className="px-5 pb-5">
      <h3 className="mb-2 font-semibold">{plants.length ? 'Add another plant' : 'Pick a plant, then draw its area on the map'}</h3>
      <div className="grid grid-cols-5 gap-1.5">
        {TYPES.map((t) => <button key={t} aria-pressed={t === drawing} onClick={() => onDraw(t)} className={`rounded-md border py-1.5 font-medium ${t === drawing ? 'border-[#0b6e65] bg-[#0b6e65] text-white' : 'border-[#d9b996] hover:bg-line'}`}>{PLANTS[t].name.split(' ')[0]}</button>)}
      </div>
      {plants.length > 0 && (
        <ul className="mt-3 border-b border-line">
          {plants.map((p) => <Plant key={p.id} p={p} open={p.id === open} onOpen={onOpen} onChange={onChange} onRemove={onRemove} />)}
        </ul>
      )}
      {plants.length > 1 && <div className="mt-3"><p className="mb-1 font-semibold">All {plants.length} plants together</p><Costs e={effects(plants)} /></div>}
    </section>
  )
})

const Plant = memo(function Plant({ p, open, onOpen, onChange, onRemove }: { p: SimPlant; open: boolean } & Pick<Props, 'onOpen' | 'onChange' | 'onRemove'>) {
  const e = effect(p), top = maxMw(p.type, p.areaKm2), under = open ? overlaps(p.ring) : []
  const id = `plant-${p.id}`, real = PLANTS[p.type].real
  return (
    <li className="border-t border-line">
      <button aria-expanded={open} onClick={() => onOpen(open ? null : p.id)} className="grid w-full grid-cols-[1fr_auto_76px] gap-3 py-2 text-left hover:bg-line/60">
        <span className="font-semibold">{PLANTS[p.type].name}</span><span>{fmt(p.mw)} MW</span><span className="text-right text-money">{usdM(e.revenueM)}</span>
      </button>
      {open && (
        <div className="space-y-2.5 pb-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="text-muted">Type
              <select value={p.type} onChange={(ev) => { const type = ev.target.value as PlantType; onChange(p.id, { type, mw: maxMw(type, p.areaKm2), runs: PLANTS[type].runs }) }} className="mt-0.5 block w-full rounded-md border border-[#d9b996] bg-panel px-2 py-1.5 text-ink">
                {TYPES.map((t) => <option key={t} value={t}>{PLANTS[t].name}</option>)}
              </select>
            </label>
            <label className="text-muted">Feeds
              <select value={p.grid} onChange={(ev) => onChange(p.id, { grid: ev.target.value as GridId })} className="mt-0.5 block w-full rounded-md border border-[#d9b996] bg-panel px-2 py-1.5 text-ink">
                {GRIDS.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </label>
            <div><label htmlFor={`${id}-mw`} className="flex justify-between text-muted">Size <span className="text-ink">{fmt(p.mw)} MW</span></label>
              <input id={`${id}-mw`} type="range" min={1} max={top} value={p.mw} disabled={top === 1} onChange={(ev) => onChange(p.id, { mw: +ev.target.value })} className="w-full accent-[#0b6e65]" /></div>
            <div><label htmlFor={`${id}-runs`} className="flex justify-between text-muted">Yearly output <span className="text-ink">{fmt(p.runs * 100)}%</span></label>
              <input id={`${id}-runs`} type="range" min={1} max={95} value={Math.round(p.runs * 100)} aria-valuetext={`${fmt(p.runs * 100)}% of the maximum`} onChange={(ev) => onChange(p.id, { runs: +ev.target.value / 100 })} className="w-full accent-[#0b6e65]" /></div>
          </div>
          <Costs e={e} />
          <p className="text-muted"><button onClick={() => onRemove(p.id)} className="float-right ml-3 text-money underline underline-offset-2">Remove</button>{fmt(p.areaKm2, 1)} km², {fmt(e.gwh / p.areaKm2, e.gwh / p.areaKm2 < 10 ? 1 : 0)} GWh a year from each km². {PLANTS[p.type].note}{real && ` This is ${fmt(p.mw / real.mw, 1)} times the size of ${real.name}.`}{under.length > 0 && ` This area overlaps ${under.slice(0, 2).join(' and ')}${under.length > 2 ? ` and ${under.length - 2} more` : ''}, already operating.`}</p>
        </div>
      )}
    </li>
  )
})
