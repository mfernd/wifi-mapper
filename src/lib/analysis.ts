import { distance, roomNameAt } from './geometry'
import { classifyChange, formatValue, METRICS, type Change, type MetricKey } from './metrics'
import type { Floor, Home, Sample, Setup } from './types'

export function median(values: number[]): number | undefined {
  if (values.length === 0) return undefined
  const sorted = values.toSorted((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1]! + sorted[middle]!) / 2
}

const valuesOf = (samples: Sample[], key: MetricKey) =>
  samples.flatMap((s) => (s[key] === undefined ? [] : [s[key]]))

export interface RoomRow {
  id: string
  floor: string
  room: string
  /** By setup id. */
  values: Record<string, number | undefined>
}

export const roomRowId = (floor: Floor, room: string) => `${floor.id}/${room}`

/** Median of a metric per room, for every setup. */
export function roomRows(home: Home, key: MetricKey): RoomRow[] {
  return home.floors.flatMap((floor) => {
    const here = home.samples.filter((s) => s.floorId === floor.id && s[key] !== undefined)
    const roomOf = (s: Sample) => roomNameAt(floor, s) ?? 'Outside any room'

    const rooms = new Set([...floor.rooms.map((r) => r.name), ...here.map(roomOf)])
    return [...rooms].flatMap((room) => {
      const inside = here.filter((s) => roomOf(s) === room)
      if (inside.length === 0) return []
      const values = Object.fromEntries(
        home.setups.map(({ id }) => [
          id,
          median(
            valuesOf(
              inside.filter((s) => s.setupId === id),
              key,
            ),
          ),
        ]),
      )
      return [{ id: roomRowId(floor, room), floor: floor.name, room, values }]
    })
  })
}

export function rowChange(
  { values }: RoomRow,
  from: Setup,
  to: Setup,
  key: MetricKey,
): Change | undefined {
  const before = values[from.id]
  const after = values[to.id]
  return before === undefined || after === undefined
    ? undefined
    : classifyChange(before, after, key)
}

/**
 * The best value of a room, and every setup that gives it, give or take the usual noise.
 * No setup wins a room without any connection.
 */
export function bestInRoom({ values }: RoomRow, setups: Setup[], key: MetricKey) {
  const measured = setups.flatMap((setup) => {
    const value = values[setup.id]
    return value === undefined ? [] : [{ setup, value }]
  })
  if (measured.length === 0) return undefined
  const all = measured.map((m) => m.value)
  const value = METRICS[key].higherIsBetter ? Math.max(...all) : Math.min(...all)
  const dead = METRICS[key].higherIsBetter && value === 0
  const winners = measured.filter((m) => !dead && classifyChange(value, m.value, key) === 'same')
  return { value, setups: winners.map((m) => m.setup) }
}

/** The median room of a setup, and how many rooms that is based on. */
export function typicalRoom(rows: RoomRow[], setup: Setup) {
  const values = rows.flatMap((r) => r.values[setup.id] ?? [])
  return { value: median(values), rooms: values.length }
}

export interface Finding {
  tone: 'good' | 'warning' | 'bad' | 'info'
  title: string
  detail: string
}

const NEAR_ROUTER_M = 4
const MIN_SPOTS = 3
/** Share of the wired speed above which Wi-Fi is not what holds the connection back. */
const KEEPS_UP = 0.75
const FAR_DROP = 0.5
const BLOAT_MS = 60

const percent = (ratio: number) => `${Math.round(ratio * 100)}%`

function isNearRouter(setup: Setup, sample: Sample): boolean {
  const { router } = setup
  return !!router && router.floorId === sample.floorId && distance(router, sample) <= NEAR_ROUTER_M
}

/** Says what limits one setup, and so whether changing the router can help. */
export function diagnose(home: Home, setup: Setup): Finding[] {
  const samples = home.samples.filter((s) => s.setupId === setup.id && s.down !== undefined)
  if (samples.length < MIN_SPOTS) {
    return [
      {
        tone: 'info',
        title: 'Not enough measurements yet',
        detail: `“${setup.name}” has ${samples.length} measured ${samples.length === 1 ? 'spot' : 'spots'}. Measure at least ${MIN_SPOTS}, ideally one or two per room.`,
      },
    ]
  }

  const findings: Finding[] = []
  const near = samples.filter((s) => isNearRouter(setup, s))
  const far = samples.filter((s) => !isNearRouter(setup, s))
  const nearDown = median(valuesOf(near, 'down'))
  const farDown = median(valuesOf(far, 'down'))
  const everywhere = median(valuesOf(samples, 'down'))!
  const wired = setup.wiredDown

  if (!setup.router) {
    findings.push({
      tone: 'info',
      title: 'Place the router on the plan',
      detail: 'Without its position, a slow radio and poor coverage look the same.',
    })
  }

  if (!wired) {
    findings.push({
      tone: 'info',
      title: 'Add a wired speed',
      detail:
        'Test once with a computer plugged into the router by cable. It shows how much of your internet line Wi-Fi is losing.',
    })
  } else if (everywhere >= wired * KEEPS_UP) {
    findings.push({
      tone: 'good',
      title: 'Wi-Fi keeps up with your line',
      detail: `The typical spot gets ${formatValue(everywhere, 'down')}, ${percent(everywhere / wired)} of the wired ${formatValue(wired, 'down')}. A new router would not make most rooms faster.`,
    })
  } else if (nearDown !== undefined && nearDown < wired * KEEPS_UP) {
    findings.push({
      tone: 'bad',
      title: 'Wi-Fi is slow even next to the router',
      detail: `Within ${NEAR_ROUTER_M} m you get ${formatValue(nearDown, 'down')}, ${percent(nearDown / wired)} of the wired ${formatValue(wired, 'down')}. The limit is the router’s radio, its settings, or this device. If a second, recent device is just as slow, a faster router should help.`,
    })
  }

  if (nearDown && farDown !== undefined && farDown < nearDown * FAR_DROP) {
    findings.push({
      tone: 'warning',
      title: 'Speed drops with distance',
      detail: `Away from the router the typical spot gets ${formatValue(farDown, 'down')}, against ${formatValue(nearDown, 'down')} near it. Try moving the router first. If that is not enough, a second access point usually does more than a stronger router.`,
    })
  }

  const dead = samples.filter((s) => s.down === 0)
  if (dead.length > 0) {
    const rooms = new Set(
      dead.map((s) => {
        const floor = home.floors.find((f) => f.id === s.floorId)
        return (floor && roomNameAt(floor, s)) ?? floor?.name ?? 'Unknown'
      }),
    )
    findings.push({
      tone: 'bad',
      title:
        dead.length === 1
          ? 'One spot has no connection'
          : `${dead.length} spots have no connection`,
      detail: `Where: ${[...rooms].join(', ')}.`,
    })
  }

  const bloat = median(
    samples.flatMap((s) =>
      s.loaded === undefined || s.latency === undefined ? [] : [s.loaded - s.latency],
    ),
  )
  if (bloat !== undefined && bloat >= BLOAT_MS) {
    findings.push({
      tone: 'warning',
      title: 'Latency climbs when the network is busy',
      detail: `Transfers add ${formatValue(bloat, 'latency')} of delay at the typical spot. A router with smart queue management (SQM) can reduce this when the queue is on the internet line rather than on Wi-Fi.`,
    })
  }

  return findings
}

/** Sums up what changed between two setups, using only rooms measured in both. */
export function compare(home: Home, before: Setup, after: Setup, key: MetricKey): Finding {
  const rows = roomRows(home, key).filter((r) => rowChange(r, before, after, key))
  if (rows.length === 0) {
    return {
      tone: 'info',
      title: 'No room measured in both setups',
      detail: `Measure the same spots with “${before.name}” and “${after.name}” to compare them.`,
    }
  }
  const changes = rows.map((r) => rowChange(r, before, after, key))
  const better = changes.filter((c) => c === 'better').length
  const worse = changes.filter((c) => c === 'worse').length
  const same = rows.length - better - worse
  const typicalBefore = formatValue(typicalRoom(rows, before).value, key)
  const typicalAfter = formatValue(typicalRoom(rows, after).value, key)

  const [tone, title]: [Finding['tone'], string] =
    better > rows.length / 2
      ? ['good', `“${after.name}” is better in ${better} of ${rows.length} rooms`]
      : worse > rows.length / 2
        ? ['bad', `“${after.name}” is worse in ${worse} of ${rows.length} rooms`]
        : better || worse
          ? ['warning', `Mixed result: ${better} better, ${worse} worse, ${same} unchanged`]
          : ['info', 'No meaningful difference']

  return {
    tone,
    title,
    detail: `The typical room goes from ${typicalBefore} to ${typicalAfter}. Small gaps count as unchanged, because repeated Wi-Fi tests vary that much on their own.`,
  }
}
