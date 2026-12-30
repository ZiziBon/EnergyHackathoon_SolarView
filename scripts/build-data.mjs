// Regenerates src/data/*.json from raw public downloads. Not needed to run the app.
// usage: node scripts/build-data.mjs <rawDir>
// rawDir must contain:
//   uspvdb.geojson  USGS/LBNL USPVDB v4.0          eia.json       EIA-860M rows { Operating: [...] } for AZ
//   osmsolar.json   Overpass solar plants          counties.json  US county boundaries (GeoJSON, FIPS ids)
import fs from 'node:fs'
import path from 'node:path'

const raw = process.argv[2]
const read = (f) => JSON.parse(fs.readFileSync(path.join(raw, f), 'utf8'))
const write = (f, d) => {
  const s = JSON.stringify(d)
  fs.writeFileSync(path.join('src/data', f), s)
  console.log(f, (s.length / 1024).toFixed(0) + ' KB')
}
const r5 = (n) => Math.round(n * 1e5) / 1e5
const R = 6371008.8, rad = Math.PI / 180

// ---------- geometry ----------
const ringArea = (ring) => {
  let s = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
    s += (ring[i][0] - ring[j][0]) * rad * (2 + Math.sin(ring[i][1] * rad) + Math.sin(ring[j][1] * rad))
  return Math.abs((s * R * R) / 2)
}
const polysOf = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates)
const area = (g) => polysOf(g).reduce((s, p) => s + ringArea(p[0]) - p.slice(1).reduce((h, r) => h + ringArea(r), 0), 0)
const inRing = (x, y, ring) => {
  let c = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c
  }
  return c
}
const inGeom = (x, y, g) => polysOf(g).some((p) => inRing(x, y, p[0]) && !p.slice(1).some((h) => inRing(x, y, h)))
const simplify = (pts, tol) => {
  if (pts.length < 5) return pts
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1
  // closed ring: split at the farthest point from the start so the baseline is not degenerate
  let far = 0, fd = -1
  pts.forEach((p, i) => { const d = (p[0] - pts[0][0]) ** 2 + (p[1] - pts[0][1]) ** 2; if (d > fd) { fd = d; far = i } })
  keep[far] = 1
  const stack = [[0, far], [far, pts.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop(); let md = 0, mi = 0
    const [ax, ay] = pts[a], [bx, by] = pts[b], L = Math.hypot(bx - ax, by - ay) || 1e-12
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((by - ay) * pts[i][0] - (bx - ax) * pts[i][1] + bx * ay - by * ax) / L
      if (d > md) { md = d; mi = i }
    }
    if (md > tol) { keep[mi] = 1; stack.push([a, mi], [mi, b]) }
  }
  return pts.filter((_, i) => keep[i])
}
const tidy = (g, tol) => {
  const ps = polysOf(g)
    .map((p) => p.map((r) => simplify(r, tol).map(([x, y]) => [r5(x), r5(y)])).filter((r) => r.length >= 4))
    .filter((p) => p.length)
  return ps.length === 1 ? { type: 'Polygon', coordinates: ps[0] } : { type: 'MultiPolygon', coordinates: ps }
}
const centroid = (g) => {
  let X = 0, Y = 0, A = 0
  for (const p of polysOf(g)) {
    const a = ringArea(p[0]), n = p[0].length - 1
    let x = 0, y = 0
    for (let i = 0; i < n; i++) { x += p[0][i][0]; y += p[0][i][1] }
    X += (x / n) * a; Y += (y / n) * a; A += a
  }
  return [r5(X / A), r5(Y / A)]
}
const joinRings = (ways) => {
  const open = ways.map((w) => w.map((p) => [p.lon, p.lat])), out = []
  const k = (p) => p.join()
  while (open.length) {
    let cur = open.pop(), grew = true
    while (k(cur[0]) !== k(cur.at(-1)) && grew) {
      grew = false
      for (let i = 0; i < open.length; i++) {
        const w = open[i]
        if (k(w[0]) === k(cur.at(-1))) cur = cur.concat(w.slice(1))
        else if (k(w.at(-1)) === k(cur.at(-1))) cur = cur.concat([...w].reverse().slice(1))
        else continue
        open.splice(i, 1); grew = true; break
      }
    }
    if (k(cur[0]) === k(cur.at(-1)) && cur.length > 3) out.push(cur)
  }
  return out
}
const osmGeom = (e) => {
  if (e.type === 'way') return { type: 'Polygon', coordinates: joinRings([e.geometry]) }
  const m = (role) => joinRings(e.members.filter((x) => x.type === 'way' && x.geometry && (role === 'inner') === (x.role === 'inner')).map((x) => x.geometry))
  const inner = m('inner')
  return { type: 'MultiPolygon', coordinates: m('outer').map((o) => [o, ...inner.filter((h) => inRing(h[0][0], h[0][1], o))]) }
}

// ---------- zones: counties dissolved into the four active regions + the excluded north ----------
const SPLIT = -112.5 // Maricopa County west of this meridian = Buckeye / Tonopah / Gila Bend corridor
const ZONE = {
  Coconino: 'northern', Navajo: 'northern', Apache: 'northern', Yavapai: 'northern', Mohave: 'northern',
  Yuma: 'western', 'La Paz': 'western', Pima: 'south_central', 'Santa Cruz': 'south_central',
  Pinal: 'eastern', Gila: 'eastern', Graham: 'eastern', Greenlee: 'eastern', Cochise: 'eastern',
}
const counties = read('counties.json').features.filter((f) => f.id.startsWith('04'))
const parts = {}
const add = (z, ring) => (parts[z] ??= []).push(ring)
const withSplit = (ring) => {
  const o = []
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i], b = ring[i + 1]; o.push([r5(a[0]), r5(a[1])])
    if ((a[0] - SPLIT) * (b[0] - SPLIT) < 0) {
      const [p, q] = a[0] < b[0] ? [a, b] : [b, a] // direction-independent so shared edges stay identical
      o.push([SPLIT, r5(p[1] + ((q[1] - p[1]) * (SPLIT - p[0])) / (q[0] - p[0]))])
    }
  }
  o.push(o[0]); return o
}
for (const c of counties) for (const p of polysOf(c.geometry)) {
  const ring = withSplit(p[0])
  if (c.properties.NAME === 'Maricopa') {
    const half = (keep) => { const h = ring.slice(0, -1).filter((q) => keep(q[0])); return [...h, h[0]] }
    add('western', half((x) => x <= SPLIT)); add('greater_phoenix', half((x) => x >= SPLIT))
  } else add(ZONE[c.properties.NAME], ring)
}
const dissolve = (rings) => {
  const E = new Map()
  for (const r of rings) {
    let s = 0; for (let i = 0; i < r.length - 1; i++) s += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]
    const q = s < 0 ? [...r].reverse() : r
    for (let i = 0; i < q.length - 1; i++) {
      const a = q[i].join(), b = q[i + 1].join(); if (a === b) continue
      if (E.has(b + '|' + a)) E.delete(b + '|' + a); else E.set(a + '|' + b, [a, b])
    }
  }
  const next = new Map(); for (const [a, b] of E.values()) (next.get(a) ?? next.set(a, []).get(a)).push(b)
  const out = []
  while (next.size) {
    const s = next.keys().next().value; const ring = [s]; let c = s
    do { const n = next.get(c); if (!n) break; const b = n.pop(); if (!n.length) next.delete(c); ring.push(b); c = b } while (c !== s)
    if (ring.length > 4) out.push(ring.map((k) => k.split(',').map(Number)))
  }
  const big = Math.max(...out.map(ringArea)); return out.filter((r) => ringArea(r) > big * 0.002)
}
const zones = {}
for (const z in parts) { const rs = dissolve(parts[z]); zones[z] = rs.length === 1 ? { type: 'Polygon', coordinates: rs } : { type: 'MultiPolygon', coordinates: rs.map((r) => [r]) } }
const state = dissolve(Object.values(parts).flat())
const zoneAt = ([x, y]) => Object.keys(zones).find((z) => inGeom(x, y, zones[z])) ?? null
write('zones.json', { zones, state: { type: 'MultiPolygon', coordinates: state.map((r) => [r]) } })
for (const z in zones) console.log(' ', z, (area(zones[z]) / 1e6).toFixed(0), 'km2')

// ---------- solar farms: capacity from EIA-860M, footprint from USPVDB else OSM ----------
const eia = {}
for (const r of read('eia.json').Operating) {
  if (!/Solar|Batter/.test(r.Technology)) continue
  const a = (eia[r['Plant ID']] ??= { name: r['Plant Name'], owner: r['Entity Name'], ba: r['Balancing Authority Code'], pv: 0, dc: 0, bess: 0, date: '', csp: false, at: [+r.Longitude, +r.Latitude] })
  const mw = +r['Nameplate Capacity (MW)']
  if (/Batter/.test(r.Technology)) { a.bess += mw; continue }
  a.pv += mw; a.dc += +r['DC Net Capacity (MW)'] || 0; a.csp ||= /Thermal/.test(r.Technology)
  const d = `${r['Operating Year']}-${String(r['Operating Month']).padStart(2, '0')}`
  if (d > a.date) a.date = d
}
const OSM_FOR = { // plants commissioned after (or missing from) USPVDB v4.0
  20593556: ['69684'], 20596504: ['68466'], 20596503: ['63798', '69055', '69237', '69054', '69238'], 20593558: ['67474'],
  20593557: ['66670'], 1511789363: ['68281'], 21007113: ['67823'], 20353343: ['68414'], 20050382: ['67503'], 1459739866: ['67797'],
  17388844: ['67964'], 20593479: ['69256'], 1465214978: ['57679'], 20058443: ['68492'], 342688406: ['58413'], 543004994: ['57563'],
}
// USPVDB draws these together with a neighbouring plant; the OSM outline is plant-specific
// 406863 (McFarland B) is drawn on Ironwood Solar, 12 km west of the real plant
// The last three: USPVDB gives West Line and Central Line blocks that were bare ground in mid-2023, after both had opened. They are Eleven Mile's.
const OSM_FOOTPRINT = { 406517: 17388846, 406279: 21408395, 405768: 1036090307, 406863: 16708152, 406171: 19393967, 406098: 15822853, 405635: 15823004 }
const NAMES = { 20593556: 'Maricopa Solar', 20596503: 'Atlas Solar (I, II, IV–VI)', 20593558: 'Harquahala 2', 20593557: 'Harquahala Sun', 401975: 'Sun Streams 1', 403572: 'OE AZ1', 342688406: 'Copper Crossing', 1511789363: 'Box Canyon Solar', 20050382: 'Serrano Solar', 57563: 'Hyder Solar' }
const clean = (n) => n.replace(/,? LLC$/i, '').replace(/ \(AZ\)$/, '').trim()
const solar = read('osmsolar.json').elements
const farms = [], used = new Set(), dropped = []
const push = (f) => {
  const c = centroid(f.g); const zone = zoneAt(c)
  if (!zone || zone === 'northern') { dropped.push(`${f.name} ${f.ac}`); return }
  const csp = f.csp, dcKnown = f.dc > f.ac * 1.001
  farms.push({
    id: f.id, name: f.name, owner: f.owner, grids: f.grids, tech: csp ? 'CSP' : 'PV', tracking: f.tracking, zone, at: c,
    acMw: +f.ac.toFixed(1), dcMw: +(csp ? f.ac : dcKnown ? f.dc : f.ac * 1.3).toFixed(1), dcEstimated: !csp && !dcKnown,
    bessMw: +(f.bess || 0).toFixed(1), areaKm2: +(area(f.g) / 1e6).toFixed(3), commissioned: f.date, imageDate: f.img, confidence: f.conf, footprint: f.src, geometry: tidy(f.g, 0.00015),
  })
}
const usp = new Map()
for (const f of read('uspvdb.geojson').features) if (f.properties.p_state === 'AZ' && !usp.has(f.properties.case_id)) usp.set(f.properties.case_id, f)
for (const [id, f] of usp) {
  const p = f.properties, e = eia[p.eia_id]; used.add(String(p.eia_id))
  const ac = e?.pv; if (!(ac >= 1)) continue // must still be on EIA's operating list
  const d = String(p.p_img_date)
  const alt = solar.find((x) => x.id === OSM_FOOTPRINT[id])
  push({ id: 'uspvdb-' + id, name: NAMES[id] ?? clean(p.p_name), owner: e?.owner ?? null, grids: e ? { [e.ba]: +ac.toFixed(1) } : {}, g: alt ? osmGeom(alt) : f.geometry, ac, dc: Math.max(e?.dc || 0, p.p_cap_dc || 0), bess: e?.bess, csp: /Solana/.test(p.p_name),
    tracking: /Solana/.test(p.p_name) ? 'parabolic trough' : p.p_axis ?? 'single-axis', date: e?.date || String(p.p_year), img: alt ? null : `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, conf: alt ? 0.6 : p.p_dig_conf / 4, src: alt ? 'OpenStreetMap' : 'USPVDB v4.0' })
}
for (const [oid, ids] of Object.entries(OSM_FOR)) {
  const e = solar.find((x) => String(x.id) === oid), fresh = ids.filter((i) => !used.has(i))
  if (!e || !fresh.length) { console.log('  skip osm', oid, !e ? 'missing' : 'already in USPVDB'); continue }
  fresh.forEach((i) => used.add(i)); const s = fresh.map((i) => eia[i]), sum = (k) => s.reduce((t, a) => t + a[k], 0)
  push({ id: 'osm-' + oid, name: NAMES[oid] ?? clean(s[0].name), owner: s[0].owner, grids: s.reduce((m, a) => ({ ...m, [a.ba]: +((m[a.ba] ?? 0) + a.pv).toFixed(1) }), {}), g: osmGeom(e), ac: sum('pv'), dc: sum('dc'), bess: sum('bess'), csp: false, tracking: 'single-axis', date: s.map((a) => a.date).sort().at(-1), img: null, conf: 0.6, src: 'OpenStreetMap' })
}
// Operating plants that need a hand-made match. Trico's two are missing from EIA; Wilmot II has no published outline.
const extra = (id, name, owner, ac, grids, g, date, src, conf, bess = 0) => push({ id, name, owner, grids, g, ac, dc: 0, bess, csp: false, tracking: 'single-axis', date, img: null, conf, src })
const osmShape = (id) => osmGeom(solar.find((x) => x.id === id))
extra('osm-655999396', 'Avion Solar', 'Trico Electric Cooperative', 10, { COOP: 10 }, osmShape(655999396), '2018-12', 'OpenStreetMap', 0.6)
extra('osm-1108581092', 'Chirreon Solar', 'Trico Electric Cooperative', 10, { COOP: 10 }, osmShape(1108581092), '2022-10', 'OpenStreetMap', 0.6)
extra('osm-1592933571', 'Tucson CAVSARP', 'Onyx Asset Services Group', 7.2, { TEPC: 7.2 }, osmShape(1592933571), '2025-08', 'OpenStreetMap', 0.6)
// Traced from Sentinel-2 photos of December 2026: panel blocks absent in 2024, 2.1 km2 in all. Corners are in 480 px tiles at zoom 14.
{ const blocks = [
    [[100, 345], [300, 345], [300, 435], [370, 435], [370, 457], [300, 462], [298, 477], [245, 477], [210, 460], [210, 445], [175, 435], [130, 412], [100, 412]],
    [[92, 458], [150, 470], [195, 478], [255, 497], [264, 515], [264, 563], [205, 558], [130, 538], [92, 532]],
    [[448, 380], [530, 380], [555, 396], [555, 423], [448, 423]], [[350, 515], [350, 500], [380, 480], [405, 480], [405, 515]], [[425, 490], [458, 490], [458, 516], [425, 516]],
    [[1014, 286], [1302, 286], [1302, 388], [1240, 388], [1200, 368], [1125, 354], [1058, 352], [1030, 325], [1014, 312]],
    [[848, 344], [990, 364], [990, 382], [1084, 382], [1108, 412], [1168, 462], [1184, 488], [1184, 504], [1148, 504], [1140, 487], [1000, 480], [955, 455], [890, 400], [848, 375]],
    [[848, 446], [885, 446], [916, 472], [985, 502], [1025, 540], [1038, 575], [1034, 600], [1022, 607], [872, 607], [848, 590]]]
  const lon = (x) => r5(((3148 + (x - 700) / 480) / 2 ** 14) * 360 - 180), lat = (y) => r5(Math.atan(Math.sinh(Math.PI * (1 - (2 * (6654.29167 + (y - 450) / 480)) / 2 ** 14))) / rad)
  extra('sentinel-69254', 'Wilmot Energy Center II', 'Wilmot Energy Center II, LLC', 100, { TEPC: 100 }, { type: 'MultiPolygon', coordinates: blocks.map((b) => [[...b, b[0]].map(([x, y]) => [lon(x), lat(y)])]) }, '2026-04', 'Sentinel-2 photo', 0.3, 100) }
// Found by the satellite detector, not on EIA's list. MW is the company's own figure; APS serves the plant.
{ const [w, s, e, n] = [-112.16013, 33.7726, -112.15283, 33.77451]
  extra('sentinel-tsmc', 'TSMC Arizona solar canopy', 'TSMC Arizona', 14.5, { AZPS: 14.5 }, { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] }, null, 'Satellite photo', 0.3) }
// Copper Crossing's outline encloses the older Poseidon array; count that land once
{ const c = farms.find((f) => f.name === 'Copper Crossing'), q = farms.find((f) => f.name === 'Poseidon Solar'); c.areaKm2 = +(c.areaKm2 - q.areaKm2).toFixed(3) }
farms.sort((a, b) => b.acMw - a.acMw); write('farms.json', farms)
console.log('  farms', farms.length, 'AC', farms.reduce((s, f) => s + f.acMw, 0).toFixed(0), 'dropped north:', dropped.join('; '))
console.log('  EIA plants >=1MW with no footprint:', Object.entries(eia).filter(([i, a]) => a.pv >= 1 && !used.has(i)).map(([i, a]) => `${i} ${a.name} ${a.pv.toFixed(1)}`).join('; '))
// A farm drawn far from EIA's coordinates is probably on the wrong site (this is how McFarland B went wrong)
for (const f of farms) { const e = Object.values(eia).find((a) => a.name.replace(/,? LLC$/i, '') === f.name), d = e && Math.hypot((e.at[0] - f.at[0]) * 93, (e.at[1] - f.at[1]) * 111); if (d > 4) console.log('  FAR FROM EIA', f.name, d.toFixed(1) + ' km', e.at.join()) }
for (const f of farms.filter((f) => f.acMw >= 20)) console.log('  ', f.name.padEnd(36), f.zone.padEnd(15), f.acMw, f.dcMw, f.dcEstimated ? 'est' : '', f.areaKm2, 'gcr', (f.dcMw / (f.areaKm2 * 210)).toFixed(2), f.footprint)
for (let i = 0; i < farms.length; i++) for (let j = 0; j < i; j++) if (inGeom(...farms[i].at, farms[j].geometry)) console.log('  OVERLAP', farms[i].name, '/', farms[j].name)
