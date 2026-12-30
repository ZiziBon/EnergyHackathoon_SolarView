import type { Area } from './types'

/** GeoJSON [lon, lat] rings as Leaflet [lat, lon] rings. */
export const toRings = (g: Area): [number, number][][][] =>
  (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map((p) => p.map((r) => r.map(([x, y]) => [y, x])))
