import { distance, openSpaces, roomNameAt } from './geometry'
import { classifyChange, METRICS, type MetricKey } from './metrics'
import type { Floor, Point, Sample } from './types'

/** No estimate is made further than this from a measurement. */
const REACH_M = 6
/** Extra distance given to measurements from another space, standing in for the wall. */
const WALL_M = 2
const EPSILON_M = 0.15

export interface HeatPoint extends Point {
  value: number
  room: string | undefined
  /** From `openSpaces`, or undefined outside any room. */
  space: string | undefined
}

export function heatPoints(floor: Floor, samples: Sample[], key: MetricKey): HeatPoint[] {
  const spaces = openSpaces(floor)
  return samples.flatMap((s) => {
    const value = s[key]
    if (s.floorId !== floor.id || value === undefined) return []
    const room = roomNameAt(floor, s)
    return [{ x: s.x, y: s.y, value, room, space: spaces.get(room ?? '') }]
  })
}

/** Inverse-distance weighting, or undefined where the nearest measurement is out of reach. */
export function estimate(
  p: Point,
  space: string | undefined,
  points: HeatPoint[],
): number | undefined {
  let weights = 0
  let total = 0
  let nearest = Infinity
  for (const point of points) {
    const d = distance(p, point) + (point.space === space ? 0 : WALL_M)
    nearest = Math.min(nearest, d)
    const weight = 1 / (d * d + EPSILON_M * EPSILON_M)
    weights += weight
    total += weight * point.value
  }
  return nearest <= REACH_M ? total / weights : undefined
}

/**
 * The best estimate among several setups. Where some were measured in the room, the others do not
 * count, so that a guess from next door cannot beat a measurement.
 */
export function bestEstimate(
  p: Point,
  room: string | undefined,
  space: string | undefined,
  setups: HeatPoint[][],
  higherIsBetter: boolean,
): number | undefined {
  const here = setups.filter((points) => points.some((point) => point.room === room))
  const values = (here.length ? here : setups).flatMap((points) => estimate(p, space, points) ?? [])
  if (values.length === 0) return undefined
  return higherIsBetter ? Math.max(...values) : Math.min(...values)
}

/** Whether a setup that was measured in the same room clearly does better at this spot. */
export function isBeaten(spot: HeatPoint, others: HeatPoint[][], key: MetricKey): boolean {
  const rivals = others.filter((points) => points.some((point) => point.room === spot.room))
  const { higherIsBetter } = METRICS[key]
  const best = bestEstimate(spot, spot.room, spot.space, rivals, higherIsBetter)
  return best !== undefined && classifyChange(spot.value, best, key) === 'better'
}
