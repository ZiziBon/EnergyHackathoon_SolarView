// Regenerates src/data/planned.json: future solar sites in the four active zones. Not needed to run the app.
// usage: node scripts/build-planned.mjs <rawDir>
// rawDir must contain: osmsolar.json (Overpass solar plants), eia.json (EIA-860M rows),
//   plss.json    BLM CadNSDI sections  { '2N12W': [{ n: 1, g: Polygon }, ...] }
//   parcels.json Maricopa County assessor parcels (GeoJSON)
//   borders.json { key: [polygon, ...] } fetched December 2026 from public map services:
//     AZAZ...    BLM MLRS rights-of-way (nlsdbpubgis.blm.gov/arcgishub, BLM_Natl_MLRS_LUA_ROW), by serial number
//     Z..., CPA... Maricopa County planning cases (gis.maricopa.gov, PND/PlanNet), by case number
//     pinal...   Pinal County zoning cases (ArcGIS Online, DIFStudy2025_gdb), by OBJECTID
//     yellowbell MAG Developments 2025; every other key: assessor parcels (ADWR statewide layer), by owner or parcel number
import fs from 'node:fs'
import { smooth } from './smooth.mjs'
import path from 'node:path'

const read = (f) => JSON.parse(fs.readFileSync(path.join(process.argv[2], f), 'utf8'))
const plss = read('plss.json'), parcels = read('parcels.json').features, osm = read('osmsolar.json').elements, borders = read('borders.json')
const r5 = (n) => Math.round(n * 1e5) / 1e5
const ACRE = 4046.856, R = 6371008.8, rad = Math.PI / 180
const ringArea = (r) => { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[i][0] - r[j][0]) * rad * (2 + Math.sin(r[i][1] * rad) + Math.sin(r[j][1] * rad)); return Math.abs((s * R * R) / 2) }
const polysOf = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates)
const acresOf = (g) => polysOf(g).reduce((s, p) => s + p.reduce((t, r, i) => (i ? t - ringArea(r) : ringArea(r)), 0), 0) / ACRE
const multi = (rings) => (rings.length === 1 ? { type: 'Polygon', coordinates: rings } : { type: 'MultiPolygon', coordinates: rings.map((r) => [r]) })

// ---------- legal land descriptions -> polygons. A section is split into 8 x 8 ten-acre cells. ----------
const corners = (g) => {
  const pts = polysOf(g).flatMap((p) => p[0]), pick = (f) => pts.reduce((a, b) => (f(b) > f(a) ? b : a))
  return { nw: pick(([x, y]) => y - x), ne: pick(([x, y]) => x + y), se: pick(([x, y]) => x - y), sw: pick(([x, y]) => -x - y) }
}
/** 'S2 NW NE' = south half of the NW quarter of the NE quarter. Returns [col, row, width, height] in cells from the NW corner. */
const part = (t) => t === 'ALL' ? [0, 0, 8, 8] : /^\d/.test(t) ? t.split(' ').map(Number) : t.split(' ').reverse().reduce(([x, y, w, h], k) => {
  if (k === 'N2') return [x, y, w, h / 2]
  if (k === 'S2') return [x, y + h / 2, w, h / 2]
  if (k === 'W2') return [x, y, w / 2, h]
  if (k === 'E2') return [x + w / 2, y, w / 2, h]
  return [x + (k[1] === 'E' ? w / 2 : 0), y + (k[0] === 'S' ? h / 2 : 0), w / 2, h / 2]
}, [0, 0, 8, 8])
/** Is the middle of ring h's first edge, nudged inwards, inside ring r? */
const within = (h, r) => { const x = (Math.min(...h.map((p) => p[0])) + Math.max(...h.map((p) => p[0]))) / 2, y = h[0][1] * 0.5 + (h.reduce((s, p) => s + p[1], 0) / h.length) * 0.5; return r.reduce((c, [a, b], i) => { const [d, e] = r[(i || r.length) - 1]; return b > y !== e > y && x < ((d - a) * (y - b)) / (e - b) + a ? !c : c }, false) }
const LOT = { L1: 'NE NE', L2: 'NW NE', L3: 'NE NW', L4: 'NW NW' }
const legal = (desc) => {
  const edges = new Map()
  for (const [twp, secs] of Object.entries(desc)) for (const [nums, text] of Object.entries(secs)) for (const n of nums.split(',').map(Number)) {
    const c = corners(plss[twp].find((s) => s.n === n).g), on = new Set()
    for (const t of text.split(',').map((q) => q.trim())) { const [x, y, w, h] = part(LOT[t] ?? t); for (let i = x; i < x + w; i++) for (let j = y; j < y + h; j++) on.add(i + ',' + j) }
    const at = (i, j) => { const u = i / 8, v = j / 8; return [0, 1].map((k) => r5((1 - v) * ((1 - u) * c.nw[k] + u * c.ne[k]) + v * ((1 - u) * c.sw[k] + u * c.se[k]))).join() }
    for (const q of on) {
      const [i, j] = q.split(',').map(Number), loop = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]
      loop.forEach((a, k) => { const b = loop[(k + 1) % 4]; if (!edges.delete(b + '|' + a)) edges.set(a + '|' + b, [a, b]) })
    }
  }
  const next = new Map(); for (const [a, b] of edges.values()) (next.get(a) ?? next.set(a, []).get(a)).push(b)
  const rings = []
  while (next.size) {
    const s = next.keys().next().value, ring = [s]; let c = s
    do { const n = next.get(c); if (!n) break; const b = n.pop(); if (!n.length) next.delete(c); ring.push(b); c = b } while (c !== s)
    const pts = ring.map((k) => k.split(',').map(Number))
    rings.push(pts.filter((p, i) => { if (!i || i === pts.length - 1) return true; const a = pts[i - 1], b = pts[i + 1]; return Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) > 1e-9 }))
  }
  // Outer rings run clockwise. Anti-clockwise rings are enclosed land that is not part of the site.
  const real = rings.filter((r) => r.length > 3 && ringArea(r) > 1000), cw = (r) => r.reduce((s, [x, y], i) => { const [a, b] = r[(i || r.length) - 1]; return s + (x - a) * (y + b) }, 0) > 0
  const polys = real.filter(cw).map((r) => [r])
  for (const h of real.filter((r) => !cw(r))) polys.filter((p) => within(h, p[0])).sort((a, b) => ringArea(a[0]) - ringArea(b[0]))[0].push(h)
  return polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys }
}

// ---------- other sources ----------
const parcel = (...apns) => multi(apns.flatMap((a) => polysOf(parcels.find((p) => p.properties.APN === a).geometry).map((p) => p[0].map(([x, y]) => [r5(x), r5(y)]))))
const outline = (id) => { const e = osm.find((x) => x.id === id); return multi((e.type === 'way' ? [e.geometry] : e.members.filter((m) => m.role !== 'inner' && m.geometry).map((m) => m.geometry)).filter((g) => g[0].lat === g.at(-1).lat && g[0].lon === g.at(-1).lon).map((g) => g.map((p) => [r5(p.lon), r5(p.lat)]))) }
/** Polygons from borders.json, merged into one shape. Slivers such as power-line strips under 2 acres are dropped. */
const shape = (...keys) => { const p = keys.flatMap((k) => borders[k]).filter((q) => ringArea(q[0]) > 2 * ACRE); return p.length === 1 ? { type: 'Polygon', coordinates: p[0] } : { type: 'MultiPolygon', coordinates: p } }
/** Outline traced from a published site map: pixel corners, then pixel-to-degree functions. */
const traced = (px, lon, lat) => multi([[...px, px[0]].map(([x, y]) => [r5(lon(x)), r5(lat(y))])])

const EIA = 'https://www.eia.gov/electricity/data/eia860m/', FR = (d, n) => `https://www.govinfo.gov/content/pkg/FR-${d}/html/${n}.htm`
const INM = 'https://inmaricopa.com/mapping-pinal-countys-energy-boom-16-energy-projects-taking-shape/', LONG = 'https://www.longroadenergy.com/portfolio/'
const MC = 'https://gis.maricopa.gov/arcgis/rest/services/PND/PlanNet/MapServer', BLM = 'https://gbp-blm-egis.hub.arcgis.com/search?q=MLRS%20rights%20of%20way'
const LAND = 'BLM land record', CASE = 'county planning case', LOTS = 'county parcel records', MAP = "developer's published map"
const PP = (s) => `https://pinalpost.com/${s}/`
const PIONEER = ['21222003', '21222005', '21223001', '21223002', '21222004', '21224001', '21214004', '21215005'].map((n) => 'pio_' + n) // matched to the developer's aerial map
const share = (id, k = 1) => ({ [id]: k })
// [name, solar MW or null, status, year or null, boundary source, geometry, link, stated acres (checked below), grid shares or null if no buyer is known]
const SITES = [
  // under construction
  ['Ironwood Solar', 168, 'building', 2026, 'OpenStreetMap', outline(1560040057), EIA, 0, share('AZPS')], // mapped there as Elisabeth, but EIA puts Ironwood here and BLM puts Elisabeth 9 km east
  ['Kitt Solar', 100, 'building', 2026, 'OpenStreetMap', outline(1487530964), EIA, 0, share('AZPS')],
  ['Winchester Solar I and II', 175.6, 'building', 2027, 'OpenStreetMap', outline(21007112), EIA, 0, { TEPC: 0.5, WALC: 0.5 }],
  ['Pioneer Clean Energy Center', 300, 'building', 2027, LOTS, shape(...PIONEER), 'https://brightnightpower.com/pioneer/', 0, share('AZPS')],
  ['Selma Energy Center', 125, 'building', 2027, LOTS, shape('selma'), EIA, 1052],
  // approved by a county or by BLM
  ['Jove Solar', 600, 'approved', 2027, LAND, shape('AZAZ105838954'), 'https://www.publicpower.org/periodical/article/blm-approves-600-mw-solar-project-arizona'],
  ['Elisabeth Solar', 350, 'approved', 2028, LAND, legal({ '5S12W': { 15: 'S2 NE NE,S2 NW NE,S2 NE,S2 NE NW,S2 NW NW,SE', 17: 'SE NE,SE', 20: 'NE,SE NW,E2 SW,SE', 22: 'E2 NE,E2 SE', 23: 'W2', 26: 'N2 NE NW,NW NW', 28: 'W2 NE,W2,W2 SE', 29: 'NE,E2 NW,E2 SW,SE', 33: 'NW NW NE,N2 NW,NW SW NW' } }), FR('2024-12-12', '2024-29142'), 2560, share('CISO')],
  ['Pinyon Solar', 300, 'approved', null, LAND, shape('AZAZ105845138', 'Z240026'), FR('2024-12-12', '2024-29142')],
  ['Harquahala Sun III–V', 1550, 'approved', null, CASE, shape('Z2023131', 'CPA250006'), MC],
  ['Hyder Energy Center', 475, 'approved', null, CASE, shape('Z2024059'), MC],
  ['Eloy Valley Energy Center III', 400, 'approved', 2027, CASE, shape('pinal902'), PP('eloy-valley-energy-center-iii-supervisors-approve-rezone'), 1263],
  ['Grand Verde Solar', 350, 'approved', 2028, CASE, shape('Z240007'), 'https://www.kjzz.org/business/2026-08-03/virginia-company-eyes-4-000-acres-of-state-trust-land-outside-buckeye-for-solar-farm', 4000],
  ['Sonak Solar', 275, 'approved', null, LOTS, shape('sonak'), INM, 1887],
  ['Cactus Flower Solar', 270, 'approved', null, CASE, shape('pinal501'), PP('2137-acre-cactus-flower-solar-and-battery-storage-approved'), 2137],
  ['Tap Solar Farm', 250, 'approved', null, LOTS, shape('tap'), INM, 1089],
  ['Ore Town Solar', 145, 'approved', 2030, CASE, shape('pinal980'), PP('ore-town-solar-and-battery-san-manuel-mine-approved'), 1227, share('AZPS')],
  ['Table Top Solar Park', 96, 'approved', null, "newspaper's site map", multi([[[-111.82601, 32.83578], [-111.82591, 32.8502], [-111.84325, 32.85027], [-111.84321, 32.83581], [-111.82601, 32.83578]]]), PP('table-top-solar-and-battery-storage-rezoning-approved-near-casa-grande'), 643, share('AZPS')],
  ['Griffin Energy Project', null, 'approved', null, MAP, legal({ '7S4E': { 10: 'N2 NE', 11: 'N2,0 4 8 3,0 7 3 1', 12: 'W2', 13: 'W2,W2 E2', 14: 'SE,0 0 1 1', 15: 'NE', 24: 'N2 E2 NW,N2 W2 NE' } }), PP('supervisors-approve-griffin-energy-solar-gas-and-battery-project-for-data-center'), 2685],
  ['Tonopah data center solar', null, 'approved', null, CASE, shape('tonopah'), 'https://azbex.com/planning-development/maricopa-county-board-approves-rezoning-for-638-acre-data-center-solar-site/', 638],
  ['Desert Gem Solar', null, 'approved', null, CASE, shape('Z2024066'), MC],
  ['Dandelion Energy Park', null, 'approved', null, CASE, shape('Z250028'), MC],
  ['Mariposa Energy Park', null, 'approved', null, CASE, shape('Z250025', 'AZAZ105857560'), MC],
  ['Harquahala Flats', null, 'approved', 2028, CASE, shape('Z250001'), 'https://www.maricopa.gov/AgendaCenter/ViewFile/Item/9796?fileID=95488', 321],
  ['Sun Basin I', null, 'approved', null, CASE, shape('Z2024039'), LONG],
  ['Sun Basin III', null, 'approved', null, CASE, shape('Z2024040'), LONG, 520],
  ['Sun Basin V', null, 'approved', null, CASE, shape('Z2024042'), LONG, 1112],
  ['Sun Basin VI', null, 'approved', null, CASE, shape('Z2024037'), LONG, 80],
  // proposed
  ['Ranegras Plains Energy Center', 700, 'proposed', null, LAND, legal({ '3N14W': { '17,18,21,22': 'ALL', 19: 'N2,N2 SE', 20: 'N2,N2 SW,SE SW,SE', 23: 'SW NW,W2 SW,SE SW', 25: 'SW SW', 26: 'W2 NE,NW,S2', 27: 'N2,N2 SE', 28: 'N2 NE,SE NE,N2 NW', 35: 'NE NE' }, '3N15W': { 12: 'N2 NE,SE', 13: 'E2', 24: 'N2 NE' } }), FR('2023-11-09', '2023-24744'), 4674],
  ['Vulcan Energy Center', 800, 'proposed', null, LAND, legal({ '2S6W': { 1: 'L4,SW NE,S2 NW,SW,W2 SE', 2: 'L1,L2,L3,S2 NE,SE NW,E2 SW,SE', '3,12': 'ALL', 4: 'NE,NE NW,N2 NW NW,N2 SE NW,SE', 5: 'S2 NW SW,SW SW,S2 SE SW', 6: 'S2 NW NE,SW NE,S2 SE NE,NW,S2', 7: 'N2,NE SW,N2 SE,SE SE', 8: 'NW NE,S2 NE,NW,S2', 9: 'SW,SW SE', 10: 'NE,N2 NW,N2 NE SE', 11: 'E2,E2 NW,E2 SW', 13: 'N2,N2 NE SW,N2 SE', 14: 'NE NE,N2 NW NE,N2 SE NE', 15: 'W2 SW', 16: 'W2 NE NE,W2 NE,SE NE,NW,N2 NE SE', 17: 'N2 NE,N2 SE NE,NE NW,N2 NW NW' }, '1S7W': { 26: 'SW,S2 SE', 27: 'S2 NE,NW,S2', 28: 'E2 SE', 33: 'NE NE,S2 NE,NW SE', 34: 'N2,SE', 35: 'N2,SW,N2 SE,SW SE' }, '2S7W': { 1: 'S2 NE,E2 SW,S2 NW SW,SE', 2: 'L4', 3: 'L1', 12: 'N2 NE,SE NE,NE NW' } }), FR('2023-07-07', '2023-14411'), 8911],
  ['Socorro Solar', null, 'proposed', null, LAND, legal({ '3N13W': { '1,10,11,12': 'ALL', 2: 'L1,SE NE,S2 SW,NE SE,S2 SE', 3: 'S2 SW,S2 SE', 4: 'SE SE', 9: 'NE NE,S2 NE,N2 SE', 13: 'N2 NE' }, '4N13W': { 35: 'SE NE,E2 SE', 36: 'NW,S2' } }), FR('2024-09-24', '2024-21734'), 3919.56],
  ['Parker Solar', 250, 'proposed', null, LAND, legal({ '8N19W': { 13: 'W2 NW,W2 SW', 14: 'NE,E2 NW,NE SW,S2 SW,SE', 23: 'ALL', 24: 'W2 NW,W2 SW', 25: 'NW', 26: 'N2' } }), FR('2024-09-24', '2024-21734'), 1960],
  ['Painted Rock Energy Center', null, 'proposed', null, LOTS, parcel('40320007H', '40320011E', '40320012C', '40320013C', '40320014A', '40320014B'), 'https://www.maricopa.gov/AgendaCenter/ViewFile/Item/10643?fileID=103495', 1211],
  ['Painted Rock Energy Center Northeast', null, 'proposed', null, LOTS, parcel('40318029', '40319018', '40319019', '40319020'), 'https://www.maricopa.gov/AgendaCenter/ViewFile/Item/10644?fileID=103496', 1920],
  ['Sawtooth Solar', 250, 'proposed', 2028, LOTS, shape('sawtooth'), EIA, 0, share('AZPS')],
  ['Three Sisters Solar', 300, 'proposed', 2029, LOTS, legal({ '16S25E': { 7: 'S2', 8: 'N2,W2 SE,SE SE', 17: 'NW,S2 NE,S2', 18: 'NE,NW,SE,NE SW,SE SW,NW SW,N2 SW SW' }, '16S24E': { 12: 'SE', 13: 'NE,N2 SE,N2 S2 SE' } }), 'https://brightnightpower.com/three-sisters/', 2366, share('AZPS')],
  ['Three Points Solar', 500, 'proposed', 2029, MAP, traced([[287, 27], [545, 22], [545, 122], [648, 124], [648, 20], [849, 26], [849, 158], [700, 222], [643, 222], [643, 424], [595, 426], [593, 334], [491, 377], [491, 176], [434, 176], [434, 326], [488, 326], [488, 378], [478, 382], [470, 622], [466, 714], [367, 710], [360, 912], [55, 902], [66, 631], [18, 631], [18, 583], [70, 583], [72, 532], [224, 532], [230, 430], [124, 430], [128, 233], [234, 232], [236, 78], [287, 76]], (x) => -111.2691 + (x - 434) * 8.256e-5, (y) => 32.10152 - (y - 233) * 7.234e-5), 'https://www.threepointssolar.com/', 0, share('TEPC')],
  ['Winchester Solar III', 200, 'proposed', null, LOTS, shape('winch3'), 'https://public.destinyhosted.com/cochidocs/2026/PZC/20260408_3263/9258_02_SU26-04_Staff_Presentation.pdf', 1250],
  ['Marigold Energy Center', 600, 'proposed', 2033, LOTS, shape('marigold'), INM, 0, share('SRP')],
  ['Rosebud Energy Project', null, 'proposed', null, "newspaper's site map", multi([[[-111.9968, 32.9672], [-111.9812, 32.9672], [-111.9812, 32.9602], [-111.9777, 32.9601], [-111.9878, 32.9509], [-111.9917, 32.9509], [-111.9917, 32.9538], [-111.9968, 32.9538], [-111.9968, 32.9592], [-111.9929, 32.9598], [-111.9929, 32.9635], [-111.9968, 32.9635], [-111.9968, 32.9672]]]), PP('rosebud-energy-project-would-put-solar-panels-and-batteries-on-nissan-owned-farmland-near-maricopa'), 512],
  ['Yellow Bell Solar', 200, 'proposed', null, 'regional planning map', shape('yellowbell'), 'https://azmag.gov/'],
  ['EVelution Energy', 28, 'proposed', null, LOTS, shape('evelution'), 'https://cleanview.co/power-projects/planned/solar-farms/arizona'],
  ['Southwest Bend Solar I and II', null, 'proposed', null, CASE, shape('Z260034', 'Z260035'), MC, 380],
  ['Belmont Energy Center', null, 'proposed', null, CASE, shape('Z260025'), MC, 3181],
  ['Calypte Solar', 685, 'proposed', null, LAND, shape('AZAZ106307115'), 'https://gilaherald.com/public-invited-to-a-virtual-forum-on-proposed-6000-acre-solar-farm-just-south-of-safford/'],
  ['Bouse Solar', 1010, 'proposed', null, LAND, shape('AZAZ105853173'), BLM],
  // Open BLM applications. MW is only given where the case name states it.
  ...[['Dunes Solar', 'AZAZ106378280', 500], ['Stanley Solar', 'AZAZ106275341,AZAZ106799633'], ['Pimlico North Solar', 'AZAZ105857446'], ['Pimlico South Solar', 'AZAZ105857447'], ['Solstice Solar', 'AZAZ106369064'], ['Cactus Wren Solar', 'AZAZ106728286'], ['Innergex Pinal application', 'AZAZ106311697'], ['Rainbow Star Solar', 'AZAZ106740304'], ['Desert Willow Solar', 'AZAZ105842018'], ['Bluewater Solar', 'AZAZ106380215'], ['Sunbee Solar', 'AZAZ106240008'], ['Ambrosia Solar', 'AZAZ106809647'], ['Pink Sky Solar', 'AZAZ106367850'], ['Ghost Town Solar', 'AZAZ106843403'], ['Pinal West TAP Solar', 'AZAZ106089196'], ['Rock Daisy II Solar', 'AZAZ106369568'], ['Southwest Crossroads Solar', 'AZAZ105863656'], ['Yellow Cups Solar', 'AZAZ106088717'], ['Solar King Energy', 'AZAZ106836367'], ['Caballero Solar', 'AZAZ105862519'], ['Round Mountain Solar', 'AZAZ106392146'], ['High Desert Solar', 'AZAZ106344054'], ['Goldfield Solar', 'AZAZ106369594'], ['Vulture City Solar', 'AZAZ106744972']]
    .map(([name, id, mw = null]) => [name, mw, 'proposed', null, LAND, shape(...id.split(',')), BLM]),
]
// No published outline, so not drawn. [name, MW, county, and for projects on EIA's planned list: status, grid]
const UNPLACED = [
  ['Desert Sand Solar', 300, 'Maricopa', 'proposed', 'AZPS'], ['Atlas Solar X', 225, 'La Paz', 'proposed', 'CISO'], ['Atlas Solar XI', 200, 'La Paz', 'proposed', 'CISO'], ['La Paz Solar Tower', 200, 'La Paz', 'proposed', 'WALC'],
  ['West Valley North', 1400, 'Maricopa'], ['West Valley South', 1100, 'Maricopa'], ['Domestic Chicken', 559, 'Maricopa'], ['Desert Rainbow Solar', 550, 'Maricopa'], ['Rainbow Valley Energy Center', 550, 'Maricopa'], ['Alisa Solar Complex 2', 500, 'Yuma'], ['Hoodini', 460, 'Yuma'], ['Eloy Valley Solar', 350, 'Pinal'],
  ['Arizona City Solar', 275, 'Pinal'], ['Copper Rose', 250, 'Cochise'], ['SunDog Energy Center', 200, 'Pinal'], ['Sun Basin II', null, 'Maricopa'], ['Sun Basin IV', null, 'Maricopa'],
]
// Shapes with few corners are already clean
const busy = (g) => polysOf(g).some((p) => p.flat().length > 14) || polysOf(g).length > 3
const sites = SITES.map(([name, mw, status, opens, from, record, source, stated, grids = null]) => {
  const tidy = [LAND, CASE, LOTS, MAP, 'regional planning map'].includes(from) && name !== 'Three Points Solar' && busy(record)
  const acres = acresOf(record), { shape: geometry, landM2 } = tidy ? smooth(record, from === LAND) : { shape: record }, border = tidy ? `${from}, simplified` : from
  if (tidy) console.log('  smoothed', name.padEnd(38), `${(((acresOf(geometry) * ACRE) / landM2 - 1) * 100).toFixed(0)}% area`, polysOf(record).flat(2).length, '->', polysOf(geometry).flat(2).length, 'points')
  if (stated) console.log(name.padEnd(38), 'drawn', acres.toFixed(0), 'official', stated, `${((acres / stated - 1) * 100).toFixed(1)}%`)
  return { id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, mw, status, opens, border, grids, areaKm2: +((acresOf(geometry) * ACRE) / 1e6).toFixed(2), source, geometry }
}).sort((a, b) => (b.mw ?? 0) - (a.mw ?? 0))
fs.writeFileSync('src/data/planned.json', JSON.stringify({ sites, unplaced: UNPLACED.map(([name, mw, county, status, grid]) => ({ name, mw, county, ...(status && { status, grids: share(grid) }) })) }))
const sum = (s) => sites.filter((x) => !s || x.status === s).reduce((t, x) => t + (x.mw ?? 0), 0)
console.log(sites.length, 'sites', sum(), 'MW | building', sum('building'), 'approved', sum('approved'), 'proposed', sum('proposed'))
