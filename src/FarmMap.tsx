import L from 'leaflet'
import { memo, useEffect, useRef, useState } from 'react'
import { MapContainer, Marker, Polygon, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import { FARMS, NORTH_GEOM, PLANNED, STATE_GEOM } from './lib/data'
import { annualGWh, revenueM } from './lib/engine'
import { fmt, usdM } from './lib/format'
import { toRings } from './lib/geo'
import { STATUS } from './lib/constants'
import { DAYS, newestTiles } from './lib/imagery'

const ACTIVE = L.latLngBounds([31.33, -114.82], [34.75, -109.05])
const OUTSIDE = [[[60, -150], [60, -80], [10, -80], [10, -150]], ...toRings(STATE_GEOM).map((p) => p[0])] as [number, number][][]
const NORTH = toRings(NORTH_GEOM)

/** Every site once, ready to draw: future sites first so operating farms sit on top. */
const SITES = [
  ...PLANNED.map((p) => ({ id: p.id, future: true, rings: toRings(p.geometry), tip: [p.name, `${p.mw ? `${fmt(p.mw)} MW` : 'Size not published'}, ${STATUS[p.status].toLowerCase()}`] })),
  ...FARMS.map((f) => ({ id: f.id, future: false, rings: toRings(f.geometry), tip: [f.name, `${fmt(f.acMw)} MW, ${usdM(revenueM(annualGWh(f)))} a year`] })),
]
type Site = (typeof SITES)[number]
const BOUNDS = new Map(SITES.map((s) => [s.id, L.latLngBounds(s.rings.flat(2))]))
const tipOf = ({ tip }: Site) => {
  const el = document.createElement('div'), b = document.createElement('b')
  b.textContent = tip[0]
  el.append(b, document.createElement('br'), tip[1])
  return el
}

/** Line and fill depend on three zoom steps only: a thick edge keeps real footprints visible at state scale, a faint fill lets the panels show close up. */
const stepOf = (zoom: number) => (zoom < 9 ? 0 : zoom < 11 ? 1 : 2)
const styleOf = (s: Site, step: number, on: boolean): L.PathOptions => s.future
  ? { color: on ? '#FFFFFF' : '#FFE600', weight: 2, lineJoin: 'miter', fillColor: '#FFE600', fillOpacity: step === 2 ? 0.2 : 0.4 }
  : { color: on ? '#FFFFFF' : '#F2601B', weight: [5, 3, 2][step], lineJoin: 'round', fillColor: '#F2601B', fillOpacity: step === 2 ? 0.12 : 0.45 }
const northLabel = L.divIcon({ className: 'mask-label', iconSize: [230, 32], html: '<b>Northern Arizona</b><br>Out of scope, not counted' })

function Fly({ id }: { id: string | null }) {
  const map = useMap()
  useEffect(() => {
    const b = id ? BOUNDS.get(id) : undefined
    map.fitBounds(b ?? ACTIVE, { padding: b ? [60, 60] : [8, 8], maxZoom: 14 })
  }, [map, id])
  useEffect(() => {
    const ro = new ResizeObserver(() => map.invalidateSize({ pan: false }))
    ro.observe(map.getContainer())
    return () => ro.disconnect()
  }, [map])
  return null
}

/** 512 px tiles, one zoom level down. The service has no tiles for wider views, so Esri stays underneath. */
function Newest({ url }: { url: string }) {
  const map = useMap()
  const [near, setNear] = useState(() => map.getZoom() >= 10)
  useMapEvents({ zoomend: () => setNear(map.getZoom() >= 10) })
  return near && <TileLayer url={url} tileSize={512} zoomOffset={-1} minZoom={10} maxNativeZoom={14} updateWhenZooming={false} zIndex={2} attribution="Copernicus Sentinel-2 via Microsoft Planetary Computer" />
}

/** All sites on one canvas, drawn by Leaflet directly so that zooming and selecting never re-render React. */
function Sites({ selected, onSelect }: Pick<Props, 'selected' | 'onSelect'>) {
  const map = useMap()
  const layers = useRef(new Map<string, { site: Site; layer: L.Polygon }>())
  const [renderer] = useState(() => L.canvas({ padding: 0.3 })) // kept across remounts: Leaflet throws if a canvas is removed while a redraw is queued
  const now = useRef({ selected, step: stepOf(map.getZoom()) })
  useEffect(() => {
    const all = layers.current, group = L.featureGroup()
    for (const site of SITES) {
      const layer = L.polygon(site.rings, { renderer, ...styleOf(site, now.current.step, site.id === now.current.selected) })
      layer.on('click', () => onSelect(site.id))
      layer.bindTooltip(() => tipOf(site), { className: 'sv', sticky: true })
      all.set(site.id, { site, layer })
      group.addLayer(layer)
    }
    group.addTo(map)
    const zoomed = () => {
      const step = stepOf(map.getZoom())
      if (step === now.current.step) return
      now.current.step = step
      for (const { site, layer } of all.values()) layer.setStyle(styleOf(site, step, site.id === now.current.selected))
    }
    map.on('zoomend', zoomed)
    return () => { map.off('zoomend', zoomed); group.remove(); all.clear() }
  }, [map, onSelect, renderer])
  useEffect(() => {
    const before = now.current.selected
    now.current.selected = selected
    for (const id of new Set([before, selected])) {
      const s = id ? layers.current.get(id) : undefined
      s?.layer.setStyle(styleOf(s.site, now.current.step, id === selected))
    }
  }, [selected])
  return null
}

interface Props { selected: string | null; onSelect: (id: string) => void; simulating: boolean; onMap: (map: L.Map | null) => void }

export default memo(function FarmMap(props: Props) {
  const [photos, setPhotos] = useState<'newest' | 'sharpest'>('newest')
  const [newest, setNewest] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => { newestTiles().then(setNewest, () => setFailed(true)) }, [])
  return (
    <>
      <svg width="0" height="0" className="absolute" aria-hidden>
        <pattern id="hatch-north" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="9" height="9" fill="#2A140D" fillOpacity="0.72" /><rect width="2.5" height="9" fill="#A65A36" fillOpacity="0.75" />
        </pattern>
      </svg>
      <MapContainer ref={props.onMap} bounds={ACTIVE} minZoom={6} maxZoom={17} zoomSnap={0.25} fadeAnimation={false} maxBounds={[[29.5, -118.5], [38.5, -105.5]]} className="h-full w-full">
        <TileLayer url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}" updateWhenZooming={false} keepBuffer={3} attribution="Imagery © Esri, Maxar | Farms: USPVDB, © OpenStreetMap | MW: EIA-860M" />
        {photos === 'newest' && newest && <Newest url={newest} />}
        <Polygon positions={OUTSIDE} interactive={false} pathOptions={{ stroke: false, fillColor: '#2A140D', fillOpacity: 0.78 }} />
        <Polygon positions={NORTH} interactive={false} pathOptions={{ color: '#D98A5B', weight: 1.5, fillColor: 'url(#hatch-north)', fillOpacity: 1 }} />
        <Marker position={[34.72, -111.75]} icon={northLabel} interactive={false} keyboard={false} />
        <Sites selected={props.selected} onSelect={props.onSelect} />
        <Fly id={props.selected} />
      </MapContainer>
      <div className="absolute top-3 left-14 z-[1000] rounded-md bg-panel p-1 shadow">
        <div role="group" aria-label="Map photos" className="flex">
          {(['newest', 'sharpest'] as const).map((p) => <button key={p} aria-pressed={p === photos} onClick={() => setPhotos(p)} className={`rounded px-2 py-0.5 ${p === photos ? 'bg-line font-semibold text-ink' : 'text-muted hover:text-ink'}`}>{p === 'newest' ? 'Newest photos' : 'Sharpest'}</button>)}
        </div>
        <p className="max-w-52 px-2 pt-0.5 text-xs text-muted" role="status">{photos === 'sharpest' ? 'Mixed dates. New farms may be missing.' : failed ? 'Newest photos unavailable. Showing older ones.' : `Last ${DAYS} days, once you zoom in`}</p>
      </div>
      <ul className="pointer-events-none absolute bottom-7 left-3 z-[1000] space-y-1 rounded-md bg-panel px-3 py-2 shadow">
        <li className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-solar" />Operating</li>
        <li className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm border border-[#b39b00] bg-future" />Future site</li>
        {props.simulating && <li className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-sim" />Your simulation</li>}
      </ul>
    </>
  )
})
