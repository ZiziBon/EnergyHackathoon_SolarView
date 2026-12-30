const API = 'https://planetarycomputer.microsoft.com/api/data/v1/mosaic'
export const DAYS = 120

/** Search for nearly cloud-free Sentinel-2 photos from the last DAYS days, newest on top. */
export const recentSearch = (now: Date) => {
  const day = (d: Date) => d.toISOString().slice(0, 10)
  const from = day(new Date(now.getTime() - DAYS * 864e5)), to = day(now)
  return {
    'filter-lang': 'cql2-json',
    filter: { op: 'and', args: [
      { op: '=', args: [{ property: 'collection' }, 'sentinel-2-l2a'] },
      { op: '<=', args: [{ property: 'eo:cloud_cover' }, 5] },
      { op: 'anyinteracts', args: [{ property: 'datetime' }, { interval: [`${from}T00:00:00Z`, `${to}T23:59:59Z`] }] },
    ] },
    sortby: [{ field: 'datetime', direction: 'desc' }],
  }
}

/** Tile address for the newest photos. Asked for on each visit, so the map keeps itself up to date. */
export async function newestTiles(): Promise<string> {
  const res = await fetch(`${API}/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(recentSearch(new Date())), signal: AbortSignal.timeout(15000) })
  if (!res.ok) throw new Error(`Imagery search failed (${res.status})`)
  const { searchid } = await res.json()
  return `${API}/${searchid}/tiles/WebMercatorQuad/{z}/{x}/{y}@2x?collection=sentinel-2-l2a&assets=visual&asset_bidx=visual%7C1,2,3&nodata=0&format=jpg`
}
