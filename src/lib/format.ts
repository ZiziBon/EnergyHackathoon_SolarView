export const fmt = (n: number, d = 0) => n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })
/** $ million, with one decimal for small farms. */
export const usdM = (m: number) => `$${fmt(m, m < 10 ? 1 : 0)}M`
