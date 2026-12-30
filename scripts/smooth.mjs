// Turns a survey-grid outline (staircase edges, power-line strips, touching parcels) into a clean site shape.
// 1. draw it on a fine grid  2. close hairline gaps, drop strips  3. trace  4. split into straight runs
// 5. fit a line through each run and meet neighbouring lines at sharp corners
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), r5 = (n) => Math.round(n * 1e5) / 1e5
const polysOf = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates)
const shoelace = (r) => r.reduce((s, [x, y], i) => { const [a, b] = r[(i || r.length) - 1]; return s + a * y - x * b }, 0) / 2
const areaOf = (polys) => polys.reduce((s, p) => s + p.reduce((t, r, i) => t + (i ? -1 : 1) * Math.abs(shoelace(r)), 0), 0)

/** Square dilation (on = 1) or erosion (on = 0) by k cells, one axis at a time. */
const spread = (m, W, H, k, on) => {
  if (k < 1) return m
  const pass = (src, n, len, at) => {
    const out = new Uint8Array(src.length)
    for (let a = 0; a < n; a++) { let last = -1e9; const near = new Int32Array(len).fill(1e9)
      for (let i = len - 1, nx = 1e9; i >= 0; i--) { if (src[at(a, i)] === on) nx = i; near[i] = nx }
      for (let i = 0; i < len; i++) { if (src[at(a, i)] === on) last = i; out[at(a, i)] = i - last <= k || near[i] - i <= k ? on : 1 - on } }
    return out
  }
  return pass(pass(m, H, W, (y, x) => y * W + x), W, H, (x, y) => y * W + x)
}

const trace = (m, W, H) => {
  const next = new Map(), on = (x, y) => x >= 0 && y >= 0 && x < W && y < H && m[y * W + x], id = (x, y) => y * (W + 1) + x
  const add = (a, b) => next.has(a) ? next.get(a).push(b) : next.set(a, [b])
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (on(x, y)) {
    if (!on(x, y - 1)) add(id(x, y), id(x + 1, y)); if (!on(x + 1, y)) add(id(x + 1, y), id(x + 1, y + 1))
    if (!on(x, y + 1)) add(id(x + 1, y + 1), id(x, y + 1)); if (!on(x - 1, y)) add(id(x, y + 1), id(x, y))
  }
  const rings = []
  while (next.size) { const s = next.keys().next().value, r = []; let c = s, before = 0
    do { r.push([c % (W + 1), Math.floor(c / (W + 1))]); const n = next.get(c); let k = 0
      if (n.length > 1) k = Math.max(0, n.findIndex((q) => Math.abs(q - c) !== Math.abs(before))) // where two corners touch, turn: keeps the pieces separate
      const b = n.splice(k, 1)[0]; if (!n.length) next.delete(c); before = b - c; c = b } while (c !== s)
    rings.push(r) }
  return rings
}

/** Indexes of the corners that keep every point within tol of the simplified ring. */
const corners = (r, tol) => {
  const n = r.length, far = (i) => { let b = 0, k = 0; r.forEach((p, j) => { const d = Math.hypot(p[0] - r[i][0], p[1] - r[i][1]); if (d > b) { b = d; k = j } }); return k }
  const a = far(0), b = far(a), keep = new Set([a, b])
  const cut = (i, j) => { const len = (j - i + n) % n, [x, y] = r[i], dx = r[j][0] - x, dy = r[j][1] - y, L = Math.hypot(dx, dy) || 1; let best = tol, at = -1
    for (let k = 1; k < len; k++) { const p = r[(i + k) % n], d = Math.abs(dx * (p[1] - y) - dy * (p[0] - x)) / L; if (d > best) { best = d; at = (i + k) % n } }
    if (at >= 0) { keep.add(at); cut(i, at); cut(at, j) } }
  cut(a, b); cut(b, a)
  return [...keep].sort((p, q) => p - q)
}

const sharpen = (r, tol) => {
  const ix = corners(r, tol), n = r.length
  if (ix.length < 3) return null
  const lines = ix.map((i, k) => { const len = (ix[(k + 1) % ix.length] - i + n) % n; let mx = 0, my = 0, a = 0, b = 0, c = 0; const pts = Array.from({ length: len + 1 }, (_, q) => r[(i + q) % n])
    for (const p of pts) { mx += p[0] / pts.length; my += p[1] / pts.length }
    for (const p of pts) { a += (p[0] - mx) ** 2; b += (p[0] - mx) * (p[1] - my); c += (p[1] - my) ** 2 }
    const t = Math.atan2(2 * b, a - c) / 2; return [mx, my, Math.cos(t), Math.sin(t)] })
  return ix.map((i, k) => { const [x, y, c, s] = lines[(k || ix.length) - 1], [u, v, d, e] = lines[k], det = c * e - s * d
    if (Math.abs(det) < 0.2) return r[i]
    const t = ((u - x) * e - (v - y) * d) / det, p = [x + t * c, y + t * s]
    return Math.hypot(p[0] - r[i][0], p[1] - r[i][1]) > tol * 2 ? r[i] : p })
}

/** Replaces each staircase (at least 5 short edges turning left, right, left...) with one straight diagonal through the middle of the steps. */
const ramps = (r, limit) => {
  const n = r.length; if (n < 6) return r
  const len = (i) => Math.hypot(r[(i + 1) % n][0] - r[i % n][0], r[(i + 1) % n][1] - r[i % n][1])
  const turn = (i) => { const a = r[(i + n - 1) % n], b = r[i % n], c = r[(i + 1) % n]; return Math.sign((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) }
  const flips = (i) => turn(i) !== turn(i + 1) && len(i) < limit // edge i sits between two opposite turns
  let s = 0; while (s < n && flips(s)) s++
  if (s === n) return r
  const out = []
  for (let k = 1; k <= n;) { const i = s + k; let e = 0; while (k + e <= n && flips(i + e)) e++
    if (e < 5) { out.push(r[i % n]); k++; continue }
    const mid = (j) => [0, 1].map((q) => (r[j % n][q] + r[(j + 1) % n][q]) / 2)
    out.push(mid(i), mid(i + e - 1)); k += e + 1 }
  return out.length > 2 ? out : r
}

/** diagonals: also turn staircases into straight lines. Right for survey-grid desert applications, wrong for square farm fields. */
export function smooth(geometry, diagonals) {
  const src = polysOf(geometry), all = src.flat(2), lat0 = all.reduce((s, p) => s + p[1], 0) / all.length, kx = 111320 * Math.cos((lat0 * Math.PI) / 180), ky = 110900
  const x0 = Math.min(...all.map((p) => p[0])), y0 = Math.max(...all.map((p) => p[1]))
  const metres = src.map((p) => p.map((r) => r.map(([x, y]) => [(x - x0) * kx, (y0 - y) * ky]))), raw = areaOf(metres), size = Math.sqrt(raw)
  const cell = clamp(size / 130, 8, 30), pad = 8, tol = clamp(size * 0.04, 25, 150) / cell
  const W = Math.ceil(((Math.max(...all.map((p) => p[0])) - x0) * kx) / cell) + pad * 2, H = Math.ceil(((y0 - Math.min(...all.map((p) => p[1]))) * ky) / cell) + pad * 2
  let m = new Uint8Array(W * H)
  for (const p of metres) for (let y = 0; y < H; y++) { const yy = (y - pad + 0.5) * cell, xs = []
    for (const r of p) for (let i = 1; i < r.length; i++) { const [a, b] = r[i - 1], [c, d] = r[i]; if (b > yy !== d > yy) xs.push(a + ((yy - b) / (d - b)) * (c - a)) }
    xs.sort((a, b) => a - b)
    for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.max(0, Math.ceil(xs[i] / cell + pad - 0.5)); x < W && (x - pad + 0.5) * cell < xs[i + 1]; x++) m[y * W + x] = 1 }
  const gap = Math.round(clamp(size * 0.012, 15, 45) / cell); m = spread(spread(m, W, H, gap, 1), W, H, gap, 0)
  const count = (q) => q.reduce((s, v) => s + v, 0), full = count(m)
  let open = m
  for (let strip = Math.min(450, size * 0.12); strip > 30; strip *= 0.7) { const k = Math.floor(strip / cell / 2), q = spread(spread(m, W, H, k, 0), W, H, k, 1); if (count(q) > full * 0.8) { open = q; break } }
  const rings = trace(open, W, H).map((r) => ({ raw: Math.abs(shoelace(r)), hole: shoelace(r) < 0, r: sharpen(r, tol) })).map((q) => ({ ...q, r: q.r && diagonals ? ramps(q.r, (size * 0.2) / cell) : q.r })).filter((q) => q.r && q.raw * cell * cell > (q.hole ? 0.006 : 0.03) * full * cell * cell)
  const geo = (r) => { const q = r.map(([x, y]) => [r5(x0 + ((x - pad) * cell) / kx), r5(y0 - ((y - pad) * cell) / ky)]); return [...q, q[0]] }
  const inside = ([x, y], r) => r.reduce((c, [a, b], i) => { const [d, e] = r[(i || r.length) - 1]; return b > y !== e > y && x < ((d - a) * (y - b)) / (e - b) + a ? !c : c }, false)
  const outer = rings.filter((q) => !q.hole), polys = outer.map((q) => [geo(q.r)])
  for (const h of rings.filter((q) => q.hole)) { const i = outer.findIndex((o) => inside(h.r[0], o.r)); if (i >= 0) polys[i].push(geo(h.r)) }
  const shape = polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys }
  return { shape, landM2: full * cell * cell } // land in the record, counting overlapping parcels once
}
