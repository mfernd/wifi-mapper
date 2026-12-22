import { distance, roomNameAt } from './geometry'
import { newId } from './id'
import type { Floor, Home, RouterPosition, Sample, Setup } from './types'

const room = (name: string, x: number, y: number, w: number, h: number) => ({
  id: newId(),
  name,
  x,
  y,
  w,
  h,
})

/** Invented numbers from a simple distance model, to show what the app does. */
export function exampleHome(): Home {
  const ground: Floor = {
    id: newId(),
    name: 'Ground floor',
    width: 11,
    height: 8,
    rooms: [
      room('Living room', 0, 0, 6, 5),
      room('Kitchen', 6, 0, 5, 3.5),
      room('Hall', 6, 3.5, 5, 1.5),
      room('Office', 0, 5, 4, 3),
      room('Garage', 4, 5, 7, 3),
    ],
  }
  const upstairs: Floor = {
    id: newId(),
    name: 'Upstairs',
    width: 11,
    height: 8,
    rooms: [
      room('Main bedroom', 0, 0, 5, 4.5),
      room('Bathroom', 5, 0, 2.5, 3),
      room('Bedroom 2', 7.5, 0, 3.5, 4.5),
      room('Landing', 5, 3, 2.5, 5),
      room('Bedroom 3', 0, 4.5, 5, 3.5),
      room('Attic room', 7.5, 4.5, 3.5, 3.5),
    ],
  }
  const router: RouterPosition = { floorId: ground.id, x: 0.6, y: 1.35 }
  const current: Setup = {
    id: newId(),
    name: 'Current box',
    router,
    wiredDown: 930,
    wiredUp: 620,
  }
  const moved: Setup = {
    ...current,
    id: newId(),
    name: 'Box in the hall',
    router: { floorId: ground.id, x: 6.7, y: 4.5 },
  }
  const replaced: Setup = { ...current, id: newId(), name: 'New router' }

  const samples: Sample[] = []
  const measure = (setup: Setup, peak: number, fade: number) => {
    const from = setup.router!
    const routerRoom = roomNameAt(ground, from)
    for (const floor of [ground, upstairs]) {
      for (const r of floor.rooms) {
        for (const [fx, fy] of [
          [0.3, 0.35],
          [0.75, 0.7],
        ] as const) {
          const p = { x: r.x + r.w * fx, y: r.y + r.h * fy }
          const walls = floor === ground && r.name === routerRoom ? 0 : 1
          const metres = distance(from, p) + walls * 1.5 + (floor === ground ? 0 : 3)
          const speed = peak * Math.exp(-metres / fade)
          const down = speed < 6 ? 0 : Math.round(speed)
          samples.push({
            id: newId(),
            setupId: setup.id,
            floorId: floor.id,
            ...p,
            at: '2026-01-01T12:00:00.000Z',
            down,
            up: Math.round(down * 0.7),
            ...(down > 0 && {
              latency: Math.round(6 + metres * 0.8),
              jitter: Math.round(1 + metres * 0.4),
              loaded: Math.round(20 + 2400 / (down + 20)),
            }),
            signal: Math.round(-34 - metres * 3.4),
          })
        }
      }
    }
  }
  measure(current, 420, 3.6)
  measure(moved, 420, 3.6)
  measure(replaced, 820, 5.5)

  return {
    id: newId(),
    name: 'Example (invented data)',
    floors: [ground, upstairs],
    setups: [current, moved, replaced],
    samples,
  }
}
