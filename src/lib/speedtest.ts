import SpeedTest, { type ConfigOptions } from '@cloudflare/speedtest'
import type { Reading } from './types'

const TARGET: string = import.meta.env.VITE_SPEED_TARGET ?? 'https://speed.cloudflare.com'

const PROBE_TIMEOUT_MS = 8_000

/** Stops early on slow links and stays under about 250 MB on fast ones. */
const CONFIG: ConfigOptions = {
  autoStart: false,
  measurementTargets: [TARGET],
  logAimApiUrl: null,
  abortTestDuration: 40_000,
  abortRequestDuration: 12_000,
  measurements: [
    { type: 'latency', numPackets: 1 },
    { type: 'download', bytes: 1e5, count: 1, bypassMinDuration: true },
    { type: 'latency', numPackets: 12 },
    { type: 'download', bytes: 1e6, count: 2 },
    { type: 'download', bytes: 1e7, count: 2 },
    { type: 'download', bytes: 2.5e7, count: 2 },
    { type: 'download', bytes: 5e7, count: 2 },
    { type: 'upload', bytes: 1e5, count: 2 },
    { type: 'upload', bytes: 1e6, count: 2 },
    { type: 'upload', bytes: 1e7, count: 2 },
    { type: 'upload', bytes: 2.5e7, count: 2 },
  ],
}

const tidy = (value: number | null | undefined) =>
  value === null || value === undefined ? undefined : Math.round(value * 10) / 10

export class SpeedTestError extends Error {}

const LIMITED =
  'Cloudflare is limiting tests from your connection. Wait a few minutes, then try again.'
const UNREACHABLE =
  'The test server cannot be reached. Check the connection, or mark this spot as having no connection.'
const UNFINISHED =
  'The test could not finish: the connection is too weak, or Cloudflare is limiting tests. Try again, or mark this spot as having no connection.'

/** Returns what is wrong, if anything. The engine alone retries for many seconds before failing. */
async function probe(cancelled: AbortSignal): Promise<string | undefined> {
  try {
    const signal = AbortSignal.any([cancelled, AbortSignal.timeout(PROBE_TIMEOUT_MS)])
    const response = await fetch(`${TARGET}/__down?bytes=0`, { cache: 'no-store', signal })
    if (response.ok) return undefined
    return response.status === 429 ? LIMITED : UNREACHABLE
  } catch {
    return UNREACHABLE
  }
}

export interface RunningTest {
  result: Promise<Reading>
  cancel: () => void
}

export function startSpeedTest(onProgress: (reading: Reading) => void): RunningTest {
  const engine = new SpeedTest(CONFIG)
  const { promise, resolve, reject } = Promise.withResolvers<Reading>()

  const read = (): Reading => {
    const { results } = engine
    const down = results.getDownloadBandwidth()
    const up = results.getUploadBandwidth()
    const loaded = [results.getDownLoadedLatency(), results.getUpLoadedLatency()].filter(
      (v) => v !== undefined,
    )
    return {
      down: tidy(down === undefined ? undefined : down / 1e6),
      up: tidy(up === undefined ? undefined : up / 1e6),
      latency: tidy(results.getUnloadedLatency()),
      jitter: tidy(results.getUnloadedJitter()),
      loaded: loaded.length ? tidy(Math.max(...loaded)) : undefined,
    }
  }

  const aborter = new AbortController()
  const stop = (message: string) => {
    aborter.abort()
    engine.pause()
    reject(new SpeedTestError(message))
  }

  engine.onResultsChange = () => onProgress(read())
  engine.onFinish = () => {
    const reading = read()
    if (reading.down === undefined) stop(UNFINISHED)
    else resolve(reading)
  }

  void probe(aborter.signal).then((problem) => {
    if (aborter.signal.aborted) return
    if (problem) stop(problem)
    else engine.play()
  })

  return { result: promise, cancel: () => stop('Test cancelled.') }
}
