import { distance, roomNameAt } from './geometry'
import type { MetricKey } from './metrics'
import type { Floor, Point, Sample } from './types'

/** No estimate is made further than this from a measurement. */
const REACH_M = 6
/** Extra distance given to measurements from another room, standing in for the wall. */
const WALL_M = 2
const EPSILON_M = 0.15

export interface HeatPoint extends Point {
  value: number
  room: string | undefined
}

export function heatPoints(floor: Floor, samples: Sample[], key: MetricKey): HeatPoint[] {
  return samples.flatMap((s) => {
    const value = s[key]
    if (s.floorId !== floor.id || value === undefined) return []
    return [{ x: s.x, y: s.y, value, room: roomNameAt(floor, s) }]
  })
}

/** Inverse-distance weighting, or undefined where the nearest measurement is out of reach. */
export function estimate(
  p: Point,
  room: string | undefined,
  points: HeatPoint[],
): number | undefined {
  let weights = 0
  let total = 0
  let nearest = Infinity
  for (const point of points) {
    const d = distance(p, point) + (point.room === room ? 0 : WALL_M)
    nearest = Math.min(nearest, d)
    const weight = 1 / (d * d + EPSILON_M * EPSILON_M)
    weights += weight
    total += weight * point.value
  }
  return nearest <= REACH_M ? total / weights : undefined
}
