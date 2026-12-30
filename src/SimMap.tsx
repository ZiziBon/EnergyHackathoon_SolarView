import L from 'leaflet'
import { useCallback, useEffect, useRef, useState } from 'react'
import { fmt } from './lib/format'
import { PLANTS, areaKm2, maxMw, problem, type LatLng, type PlantType, type SimPlant } from './lib/plants'

const TEAL = '#12B5A6'
interface Props { map: L.Map; plants: SimPlant[]; drawing: PlantType | null; onDone: (ring: LatLng[]) => void; onCancel: () => void }

/** Simulated plants on the map, and the tool that draws their area. */
export default function SimMap({ map, plants, drawing, onDone, onCancel }: Props) {
  const [group] = useState(() => L.layerGroup())
  useEffect(() => {
    if (!map.getPane('sim')) map.createPane('sim').style.cssText = 'z-index:450;pointer-events:none'
    group.addTo(map)
    return () => { group.remove() }
  }, [map, group])
  useEffect(() => {
    group.clearLayers()
    for (const p of plants) L.polygon(p.ring, { pane: 'sim', interactive: false, color: TEAL, weight: 3, fillColor: TEAL, fillOpacity: 0.35 })
      .bindTooltip(`${PLANTS[p.type].name}, ${fmt(p.mw)} MW`, { permanent: true, direction: 'top', className: 'sv sim' }).addTo(group)
  }, [group, plants])
  return drawing && <Draw key={drawing} map={map} type={drawing} onDone={onDone} onCancel={onCancel} />
}

function Draw({ map, type, onDone, onCancel }: { map: L.Map; type: PlantType; onDone: Props['onDone']; onCancel: () => void }) {
  const [pts, setPts] = useState<LatLng[]>([])
  const [error, setError] = useState<string | null>(null)
  const now = useRef(pts)
  const draft = useRef<{ shape: L.Polygon; dots: L.LayerGroup } | null>(null)
  const change = useCallback((next: LatLng[]) => { now.current = next; setPts(next); setError(null) }, [])
  const finish = useCallback(() => { const why = problem(now.current); if (why) setError(why); else onDone(now.current) }, [onDone])
  const undo = useCallback(() => change(now.current.slice(0, -1)), [change])

  useEffect(() => {
    const box = map.getContainer(), look = { pane: 'sim', interactive: false, color: TEAL, weight: 3, dashArray: '6 5', fillColor: TEAL, fillOpacity: 0.25 }
    const shape = L.polygon([], look).addTo(map), dots = L.layerGroup().addTo(map)
    draft.current = { shape, dots }
    box.classList.add('drawing')
    map.doubleClickZoom.disable()
    const gap = (a: LatLng, e: L.LeafletMouseEvent) => map.latLngToContainerPoint(a).distanceTo(e.containerPoint)
    const click = (e: L.LeafletMouseEvent) => {
      const p = now.current
      if (p.length > 2 && gap(p[0], e) < 10) return finish()
      if (p.length && gap(p[p.length - 1], e) < 5) return // second half of a double-click
      change([...p, [e.latlng.lat, e.latlng.lng]])
    }
    const move = (e: L.LeafletMouseEvent) => { if (now.current.length) shape.setLatLngs([...now.current, e.latlng]) }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel()
      else if (e.target instanceof HTMLButtonElement) return
      else if (e.key === 'Enter') finish()
      else if (e.key === 'Backspace') { e.preventDefault(); undo() }
    }
    map.on('click', click).on('dblclick', finish).on('mousemove', move)
    document.addEventListener('keydown', key)
    return () => {
      map.off('click', click).off('dblclick', finish).off('mousemove', move)
      document.removeEventListener('keydown', key)
      map.doubleClickZoom.enable()
      box.classList.remove('drawing')
      shape.remove(); dots.remove()
    }
  }, [map, change, finish, undo, onCancel])

  useEffect(() => {
    const d = draft.current
    if (!d) return
    d.shape.setLatLngs(pts)
    d.dots.clearLayers()
    pts.forEach((p, i) => L.circleMarker(p, { pane: 'sim', interactive: false, radius: i ? 4 : 7, color: '#FFFFFF', weight: 2, fillColor: TEAL, fillOpacity: 1 }).addTo(d.dots))
  }, [pts])

  const km2 = pts.length > 2 ? areaKm2(pts) : 0, name = PLANTS[type].name.toLowerCase()
  return (
    <div className="absolute inset-x-3 bottom-7 z-[1001] mx-auto max-w-md rounded-md bg-panel px-4 py-3 shadow-lg">
      <p role="status" className={error ? 'font-semibold text-money' : ''}>
        {error ?? (km2 ? `${fmt(km2, 1)} km², room for ${fmt(maxMw(type, km2))} MW. Add corners or finish.` : pts.length ? 'Now mark the next corners.' : `Click the map to mark the corners of your ${name}.`)}
      </p>
      <div className="mt-2 flex gap-2">
        <button onClick={finish} disabled={pts.length < 3} className="rounded-md bg-[#0b6e65] px-3 py-1.5 font-semibold text-white disabled:cursor-default disabled:opacity-40">Finish</button>
        <button onClick={undo} disabled={!pts.length} className="rounded-md border border-line px-3 py-1.5 hover:bg-line disabled:cursor-default disabled:opacity-40">Undo corner</button>
        <button onClick={onCancel} className="rounded-md px-3 py-1.5 text-muted hover:text-ink">Cancel</button>
      </div>
    </div>
  )
}
