import type { Sample } from './types'

export type MetricKey = 'down' | 'up' | 'latency' | 'loaded' | 'jitter' | 'signal'

export interface Metric {
  label: string
  unit: string
  higherIsBetter: boolean
  help: string
}

export const METRICS: Record<MetricKey, Metric> = {
  down: {
    label: 'Download',
    unit: 'Mbps',
    higherIsBetter: true,
    help: 'How fast data arrives.',
  },
  up: {
    label: 'Upload',
    unit: 'Mbps',
    higherIsBetter: true,
    help: 'How fast data leaves: calls, backups, sending files.',
  },
  latency: {
    label: 'Latency, idle',
    unit: 'ms',
    higherIsBetter: false,
    help: 'Round trip when nothing else is using the network.',
  },
  loaded: {
    label: 'Latency, busy',
    unit: 'ms',
    higherIsBetter: false,
    help: 'Round trip during a transfer. High values make calls and games stutter.',
  },
  jitter: {
    label: 'Jitter',
    unit: 'ms',
    higherIsBetter: false,
    help: 'How much latency varies from one packet to the next.',
  },
  signal: {
    label: 'Signal',
    unit: 'dBm',
    higherIsBetter: true,
    help: 'Typed in by hand: −50 is excellent, −70 is weak, −80 barely works.',
  },
}

export const METRIC_KEYS = Object.keys(METRICS) as MetricKey[]

export function formatValue(value: number | undefined, key: MetricKey): string {
  if (value === undefined) return '–'
  const digits = Math.abs(value) < 10 && value !== 0 ? 1 : 0
  return `${value.toFixed(digits).replace('-', '−')} ${METRICS[key].unit}`
}

/** Speeds use a square-root scale, which keeps slow rooms apart when one spot is very fast. */
export function scalePosition(value: number, [low, high]: [number, number], key: MetricKey) {
  const t = (value - low) / (high - low)
  return METRICS[key].unit === 'Mbps' ? Math.sqrt(Math.max(t, 0)) : t
}

/** The value drawn in the middle of the colour scale. */
export const scaleMiddle = ([low, high]: [number, number], key: MetricKey) =>
  low + (high - low) * (METRICS[key].unit === 'Mbps' ? 0.25 : 0.5)

export function niceCeil(value: number): number {
  const magnitude = 10 ** Math.floor(Math.log10(value))
  const step = [1, 2, 3, 4, 5, 6, 8, 10].find((s) => s * magnitude >= value) ?? 10
  return step * magnitude
}

/** Colour scale limits. Pass every sample of the home so that all setups share one scale. */
export function metricDomain(samples: Sample[], key: MetricKey): [number, number] {
  if (key === 'signal') return [-90, -30]
  const highest = Math.max(0, ...samples.map((s) => s[key] ?? 0))
  return [0, highest > 0 ? niceCeil(highest) : 1]
}

export type Change = 'better' | 'worse' | 'same'

/** Two runs at one spot commonly differ by this much, so smaller gaps are not called a change. */
const NOISE_RATIO = 0.2
const NOISE_MS = 5
const NOISE_DB = 5

export function classifyChange(before: number, after: number, key: MetricKey): Change {
  const gap = after - before
  const reference = Math.max(Math.abs(before), Math.abs(after))
  const unit = METRICS[key].unit
  const threshold =
    unit === 'dBm'
      ? NOISE_DB
      : unit === 'ms'
        ? Math.max(NOISE_MS, reference * NOISE_RATIO)
        : reference * NOISE_RATIO
  if (gap === 0 || Math.abs(gap) < threshold) return 'same'
  return gap > 0 === METRICS[key].higherIsBetter ? 'better' : 'worse'
}
