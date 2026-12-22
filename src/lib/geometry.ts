import type { Floor, Point, Room } from './types'

export const GRID = 0.25
export const MIN_ROOM = 0.5
const DEFAULT_LEVEL_HEIGHT_M = 2.5

export const levelHeight = (floor: Floor) => floor.levelHeight ?? DEFAULT_LEVEL_HEIGHT_M

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

export const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max)

export const snap = (value: number) => Math.round(value / GRID) * GRID

export const contains = (room: Room, p: Point) =>
  p.x >= room.x && p.x <= room.x + room.w && p.y >= room.y && p.y <= room.y + room.h

/** Rooms sharing a name count as one, so an L-shaped room is two rectangles named alike. */
export const roomNameAt = (floor: Floor, p: Point): string | undefined =>
  floor.rooms.findLast((room) => contains(room, p))?.name

export function rectBetween(a: Point, b: Point) {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(a.x - b.x),
    h: Math.abs(a.y - b.y),
  }
}

export function snapToFloor(floor: Floor, p: Point): Point {
  return {
    x: clamp(snap(p.x), 0, floor.width),
    y: clamp(snap(p.y), 0, floor.height),
  }
}

export interface Segment {
  from: Point
  to: Point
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

/** The outlines of all rooms, with walls shared by neighbours counted once. */
export function wallSegments(rooms: Room[]): Segment[] {
  const rows = new Map<number, Span[]>()
  const columns = new Map<number, Span[]>()
  const add = (lines: Map<number, Span[]>, at: number, span: Span) => {
    const key = Math.round(at * 100) / 100
    lines.set(key, [...(lines.get(key) ?? []), span])
  }
  for (const { x, y, w, h } of rooms) {
    add(rows, y, [x, x + w])
    add(rows, y + h, [x, x + w])
    add(columns, x, [y, y + h])
    add(columns, x + w, [y, y + h])
  }
  return [
    ...[...rows].flatMap(([y, spans]) =>
      mergeSpans(spans).map(([a, b]) => ({ from: { x: a, y }, to: { x: b, y } })),
    ),
    ...[...columns].flatMap(([x, spans]) =>
      mergeSpans(spans).map(([a, b]) => ({ from: { x, y: a }, to: { x, y: b } })),
    ),
  ]
}
