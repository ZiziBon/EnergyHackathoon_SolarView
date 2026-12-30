import { useEffect, useRef } from 'react'

const ROWS = [
  { y: 640, h: 34, w: 96, gap: 14 },
  { y: 700, h: 52, w: 138, gap: 20 },
  { y: 790, h: 84, w: 200, gap: 30 },
]

/** Desert sunset with rows of panels. Drawn here so the opening screen needs no network. */
const Scene = () => (
  <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice" className="absolute inset-0 h-full w-full" aria-hidden>
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#5a1f1a" /><stop offset="0.35" stopColor="#a8391c" /><stop offset="0.62" stopColor="#ee7a2b" /><stop offset="0.75" stopColor="#ffc56b" />
      </linearGradient>
      <linearGradient id="glass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ffb457" /><stop offset="0.5" stopColor="#b04a22" /><stop offset="1" stopColor="#5b2118" /></linearGradient>
    </defs>
    <rect width="1600" height="900" fill="url(#sky)" />
    <circle cx="1180" cy="500" r="120" fill="#ffe2a0" />
    <path d="M0 560 L120 560 L150 500 L330 500 L365 560 L620 570 L660 530 L760 530 L790 575 L1040 580 L1090 520 L1330 520 L1370 575 L1600 555 V900 H0 Z" fill="#b5441f" />
    <path d="M0 610 Q300 570 640 605 T1240 600 T1600 610 V900 H0 Z" fill="#7a2a18" />
    <path d="M0 650 Q500 620 1000 645 T1600 640 V900 H0 Z" fill="#43190f" />
    {ROWS.map(({ y, h, w, gap }) => Array.from({ length: Math.ceil(1700 / (w + gap)) }, (_, i) => {
      const x = i * (w + gap) - 40, s = h * 0.45
      return (
        <g key={`${y}-${i}`}>
          <path d={`M${x + s} ${y} h${w} l${-s} ${h} h${-w} Z`} fill="url(#glass)" stroke="#ffcf8a" strokeOpacity="0.5" strokeWidth="1.5" />
          <path d={`M${x + s / 2} ${y + h / 2} h${w} M${x + s + w / 3} ${y} l${-s} ${h} M${x + s + (w * 2) / 3} ${y} l${-s} ${h}`} stroke="#ffcf8a" strokeOpacity="0.35" fill="none" />
        </g>
      )
    }))}
  </svg>
)

export default function Intro({ open, farms, onStart }: { open: boolean; farms: number; onStart: () => void }) {
  const start = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (open) start.current?.focus({ preventScroll: true }) }, [open])
  return (
    <section aria-label="Introduction" inert={!open}
      className={`fixed inset-0 z-[2000] overflow-y-auto bg-dusk transition-[opacity,visibility] duration-500 motion-reduce:transition-none ${open ? 'visible opacity-100' : 'invisible opacity-0'}`}>
      <Scene />
      <div className="relative max-w-2xl px-6 pt-[12vh] pb-10 text-[#fff3e0] sm:px-14">
        <h1 className="text-5xl font-bold tracking-tight sm:text-7xl">SolarView</h1>
        <p className="mt-5 max-w-xl text-lg leading-relaxed sm:text-xl">
          See {farms} solar farms across southern and central Arizona from above: how much power they produce, what it sells for, how much of each local grid they could cover, and where the next ones are planned.
        </p>
        <button ref={start} onClick={onStart} className="mt-8 rounded-lg bg-sun px-6 py-3 text-base font-semibold text-dusk hover:bg-[#ffd27d] focus-visible:outline-[#fff3e0]">Explore the map</button>
      </div>
    </section>
  )
}
