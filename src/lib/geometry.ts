import type { Floor, Point, Rect, Room } from './types'

export const MIN_ROOM = 0.5
const DEFAULT_LEVEL_HEIGHT_M = 2.5
const DEFAULT_FLOOR_THICKNESS_M = 0.3
export const FINEST_STEP = 0.01
/** From rough to exact, in metres. */
const STEPS = [0.25, 0.1, 0.05, FINEST_STEP]
const MIN_STEP_PX = 4
/** Shorter contacts are corners that meet, not a shared side. */
const MIN_SHARED_M = 0.1

export const levelHeight = (floor: Floor) => floor.levelHeight ?? DEFAULT_LEVEL_HEIGHT_M

export const floorThickness = (floor: Floor) => floor.floorThickness ?? DEFAULT_FLOOR_THICKNESS_M

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

export const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max)

/** Drops the noise of sums such as 8.94 − 5.25, and anything finer than 1 cm. */
export const hundredths = (value: number) => Math.round(value * 100) / 100

/** The finest step that a hand can still aim at, when one CSS pixel is `px` metres. */
export const dragStep = (px: number) =>
  STEPS.findLast((step) => step >= px * MIN_STEP_PX) ?? STEPS[0]!

/** The nearest of `lines` within `reach`, or else the nearest multiple of `step`. */
export function snapTo(value: number, step: number, lines: number[], reach: number): number {
  const away = (line: number) => Math.abs(line - value)
  const line = lines.toSorted((a, b) => away(a) - away(b))[0]
  const caught = line !== undefined && away(line) <= reach
  return hundredths(caught ? line : Math.round(value / step) * step)
}

/** The positions of all vertical walls in `x`, and of all horizontal ones in `y`. */
export const wallLines = (rects: Rect[]) => ({
  x: rects.flatMap((r) => [r.x, r.x + r.w]),
  y: rects.flatMap((r) => [r.y, r.y + r.h]),
})

/** `inset` leaves out a band of that width along the sides. */
export const contains = ({ x, y, w, h }: Rect, p: Point, inset = 0) =>
  p.x >= x + inset && p.x <= x + w - inset && p.y >= y + inset && p.y <= y + h - inset

/** Rooms sharing a name count as one, so an L-shaped room is two rectangles named alike. */
export const roomNameAt = (floor: Floor, p: Point): string | undefined =>
  floor.rooms.findLast((room) => contains(room, p))?.name

export function rectBetween(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: hundredths(Math.abs(a.x - b.x)),
    h: hundredths(Math.abs(a.y - b.y)),
  }
}

function dragSide(start: number, size: number, handle: number, to: number) {
  const end = start + size
  if (handle === 0.5) return { start, size }
  if (handle === 1) return { start, size: hundredths(Math.max(MIN_ROOM, to - start)) }
  const moved = Math.min(to, end - MIN_ROOM)
  return { start: moved, size: hundredths(end - moved) }
}

/**
 * Moves one wall or corner of `rect` to `p`, while the opposite one stays in place. `handle` is
 * its position from 0 to 1 across and down, so (1, 0.5) is the right wall.
 */
export function dragHandle(rect: Rect, handle: Point, p: Point): Rect {
  const across = dragSide(rect.x, rect.w, handle.x, p.x)
  const down = dragSide(rect.y, rect.h, handle.y, p.y)
  return { x: across.start, y: down.start, w: across.size, h: down.size }
}

/** The smallest rectangle around all of `rects`. */
export function enclose(rects: Rect[]): Rect {
  const x = Math.min(...rects.map((r) => r.x))
  const y = Math.min(...rects.map((r) => r.y))
  return {
    x,
    y,
    w: Math.max(...rects.map((r) => r.x + r.w)) - x,
    h: Math.max(...rects.map((r) => r.y + r.h)) - y,
  }
}

/** The floor together with the rooms that reach past its edges. */
export const planBounds = (floor: Floor, rooms: Rect[] = floor.rooms) =>
  enclose([{ x: 0, y: 0, w: floor.width, h: floor.height }, ...rooms])

export interface Segment {
  from: Point
  to: Point
}

/** The side that two rooms share, if they touch without overlapping. */
export function sharedSide(a: Rect, b: Rect): Segment | undefined {
  const from = { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) }
  const to = { x: Math.min(a.x + a.w, b.x + b.w), y: Math.min(a.y + a.h, b.y + b.h) }
  const flat = hundredths(from.y) === hundredths(to.y) && to.x - from.x > MIN_SHARED_M
  const upright = hundredths(from.x) === hundredths(to.x) && to.y - from.y > MIN_SHARED_M
  return flat || upright ? { from, to } : undefined
}

export const isOpenBetween = ({ openings = [] }: Floor, a: Room, b: Room) =>
  a.name === b.name || openings.some((pair) => pair.includes(a.id) && pair.includes(b.id))

export interface Opening extends Segment {
  rooms: [Room, Room]
}

/** The shared sides that have no wall. */
export const openSides = (floor: Floor): Opening[] =>
  floor.rooms.flatMap((a, i) =>
    floor.rooms.slice(i + 1).flatMap((b) => {
      const side = isOpenBetween(floor, a, b) && sharedSide(a, b)
      return side ? [{ ...side, rooms: [a, b] as [Room, Room] }] : []
    }),
  )

/** Maps each room name to its space: rooms without walls between them are in the same one. */
export function openSpaces(floor: Floor): Map<string, string> {
  const spaces = new Map(floor.rooms.map(({ name }) => [name, name]))
  for (const { rooms } of openSides(floor)) {
    const [kept, joined] = rooms.map(({ name }) => spaces.get(name)!)
    for (const [name, space] of spaces) if (space === joined) spaces.set(name, kept!)
  }
  return spaces
}

type Span = [start: number, end: number]

function mergeSpans(spans: Span[]): Span[] {
  const merged: Span[] = []
  for (const [start, end] of spans.toSorted((a, b) => a[0] - b[0])) {
    const last = merged.at(-1)
    if (last && start <= last[1]) last[1] = Math.max(last[1], end)
    else merged.push([start, end])
  }
  return merged
}

const cutSpans = (spans: Span[], gaps: Span[]): Span[] =>
  gaps.reduce(
    (left, [from, to]) =>
      left
        .flatMap(([start, end]): Span[] => [
          [start, Math.min(end, from)],
          [Math.max(start, to), end],
        ])
        .filter(([start, end]) => hundredths(end - start) > 0),
    spans,
  )

/** The outlines of all rooms, with shared walls counted once and `openings` left out. */
export function wallSegments(rooms: Room[], openings: Segment[] = []): Segment[] {
  const rows = new Map<number, Span[]>()
  const columns = new Map<number, Span[]>()
  const add = (lines: Map<number, Span[]>, at: number, span: Span) => {
    const key = hundredths(at)
    lines.set(key, [...(lines.get(key) ?? []), span])
  }
  for (const { x, y, w, h } of rooms) {
    add(rows, y, [x, x + w])
    add(rows, y + h, [x, x + w])
    add(columns, x, [y, y + h])
    add(columns, x + w, [y, y + h])
  }
  const gaps = (y: number): Span[] =>
    openings.flatMap(({ from, to }) =>
      hundredths(from.y) === y && hundredths(to.y) === y ? [[from.x, to.x]] : [],
    )
  const gapsUpright = (x: number): Span[] =>
    openings.flatMap(({ from, to }) =>
      hundredths(from.x) === x && hundredths(to.x) === x ? [[from.y, to.y]] : [],
    )
  return [
    ...[...rows].flatMap(([y, spans]) =>
      cutSpans(mergeSpans(spans), gaps(y)).map(([a, b]) => ({ from: { x: a, y }, to: { x: b, y } })),
    ),
    ...[...columns].flatMap(([x, spans]) =>
      cutSpans(mergeSpans(spans), gapsUpright(x)).map(([a, b]) => ({
        from: { x, y: a },
        to: { x, y: b },
      })),
    ),
  ]
}
