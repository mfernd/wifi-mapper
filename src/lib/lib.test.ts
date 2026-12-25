import { describe, expect, it } from 'vitest'
import { colourAt } from './colour'
import { exampleHome } from './example'
import {
  dragHandle,
  dragStep,
  hundredths,
  MIN_ROOM,
  openSides,
  openSpaces,
  planBounds,
  sharedSide,
  snapTo,
  wallLines,
  wallSegments,
} from './geometry'
import { bestEstimate, estimate, heatPoints, isBeaten, type HeatPoint } from './interpolate'
import { classifyChange, formatValue, metricDomain, scaleMiddle, scalePosition } from './metrics'
import { parseHome } from './storage'

const point = (x: number, value: number, space = 'A'): HeatPoint => ({
  x,
  y: 0,
  value,
  room: space,
  space,
})

describe('estimate', () => {
  it('matches a measurement at its own position', () => {
    expect(estimate({ x: 0, y: 0 }, 'A', [point(0, 100), point(4, 0)])).toBeCloseTo(100, 0)
  })

  it('averages halfway between two measurements', () => {
    expect(estimate({ x: 2, y: 0 }, 'A', [point(0, 100), point(4, 0)])).toBeCloseTo(50)
  })

  it('leans towards the measurement in the same room', () => {
    const value = estimate({ x: 2, y: 0 }, 'A', [point(0, 100), point(4, 0, 'B')])
    expect(value).toBeGreaterThan(70)
  })

  it('stays blank far from every measurement', () => {
    expect(estimate({ x: 9, y: 0 }, 'A', [point(0, 100)])).toBeUndefined()
    expect(estimate({ x: 0, y: 0 }, 'A', [])).toBeUndefined()
  })
})

describe('bestEstimate', () => {
  const at = { x: 0, y: 0 }

  it('takes the better setup, whichever way the metric goes', () => {
    const setups = [[point(0, 100)], [point(0, 40)]]
    expect(bestEstimate(at, 'A', 'A', setups, true)).toBeCloseTo(100)
    expect(bestEstimate(at, 'A', 'A', setups, false)).toBeCloseTo(40)
  })

  it('does not let a guess from another room beat a measurement', () => {
    const setups = [[point(0, 50)], [point(1, 400, 'B')]]
    expect(bestEstimate(at, 'A', 'A', setups, true)).toBeCloseTo(50)
  })

  it('uses every setup in a room that none was measured in', () => {
    const setups = [[point(1, 50, 'B')], [point(1, 400, 'B')]]
    expect(bestEstimate(at, 'A', 'A', setups, true)).toBeCloseTo(400)
    expect(bestEstimate({ x: 20, y: 0 }, 'A', 'A', setups, true)).toBeUndefined()
  })
})

describe('isBeaten', () => {
  it('drops a spot when another setup clearly does better beside it', () => {
    expect(isBeaten(point(0, 0.1), [[point(0.33, 20.2)]], 'down')).toBe(true)
    expect(isBeaten(point(0, 20.2), [[point(0.33, 0.1)]], 'down')).toBe(false)
    expect(isBeaten(point(0, 40), [[point(0.33, 10)]], 'latency')).toBe(true)
  })

  it('keeps a spot that is too close to call, or that nothing in its room can be compared with', () => {
    expect(isBeaten(point(0, 90), [[point(0.33, 100)]], 'down')).toBe(false)
    expect(isBeaten(point(0, 10), [[point(0.33, 400, 'B')]], 'down')).toBe(false)
    expect(isBeaten(point(0, 10), [], 'down')).toBe(false)
  })
})

describe('metrics', () => {
  it('formats values', () => {
    expect(formatValue(123.4, 'down')).toBe('123 Mbps')
    expect(formatValue(4.25, 'latency')).toMatch(/^4\.[23] ms$/)
    expect(formatValue(-60, 'signal')).toBe('−60 dBm')
    expect(formatValue(undefined, 'up')).toBe('–')
  })

  it('rounds the colour scale up', () => {
    const home = exampleHome()
    home.samples = [{ ...home.samples[0]!, down: 437 }]
    expect(metricDomain(home.samples, 'down')).toEqual([0, 500])
    expect(metricDomain([], 'down')).toEqual([0, 1])
  })

  it.each(['down', 'latency', 'signal'] as const)(
    'puts the middle label of %s mid-scale',
    (key) => {
      const domain = metricDomain([], key)
      expect(scalePosition(domain[0], domain, key)).toBe(0)
      expect(scalePosition(scaleMiddle(domain, key), domain, key)).toBeCloseTo(0.5)
      expect(scalePosition(domain[1], domain, key)).toBe(1)
    },
  )

  it('classifies changes against run-to-run noise', () => {
    expect(classifyChange(100, 110, 'down')).toBe('same')
    expect(classifyChange(100, 200, 'down')).toBe('better')
    expect(classifyChange(10, 13, 'latency')).toBe('same')
    expect(classifyChange(10, 40, 'latency')).toBe('worse')
    expect(classifyChange(-70, -60, 'signal')).toBe('better')
    expect(classifyChange(0, 0, 'down')).toBe('same')
  })
})

describe('colourAt', () => {
  it('clamps out-of-range positions', () => {
    expect(colourAt('sequential', -1, false)).toEqual(colourAt('sequential', 0, false))
    expect(colourAt('sequential', 9, false)).toEqual(colourAt('sequential', 1, false))
  })

  it('is neutral grey when nothing changed', () => {
    const [r, g, b] = colourAt('diverging', 0.5, false)
    expect(r === g && g === b).toBe(true)
  })
})

describe('parseHome', () => {
  it('round-trips an export', () => {
    const home = exampleHome()
    expect(parseHome(JSON.stringify(home))).toEqual(JSON.parse(JSON.stringify(home)))
  })

  it.each([
    ['broken JSON', '{'],
    ['another file', '{"name":"x"}'],
    [
      'a broken opening',
      JSON.stringify({
        ...exampleHome(),
        floors: [{ ...exampleHome().floors[0], openings: [['a']] }],
      }),
    ],
    ['no floors', JSON.stringify({ ...exampleHome(), floors: [] })],
    [
      'a remote image',
      JSON.stringify({
        ...exampleHome(),
        floors: [{ ...exampleHome().floors[0], image: 'https://example.com/a.png' }],
      }),
    ],
  ])('rejects %s', (_name, json) => {
    expect(() => parseHome(json)).toThrow()
  })
})

describe('wallSegments', () => {
  const room = (x: number, y: number, w: number, h: number) => ({ id: '', name: '', x, y, w, h })

  it('draws four walls around one room', () => {
    expect(wallSegments([room(0, 0, 3, 2)])).toHaveLength(4)
  })

  it('counts a shared wall once and joins aligned walls', () => {
    const walls = wallSegments([room(0, 0, 3, 2), room(3, 0, 2, 2)])
    expect(walls).toHaveLength(5)
    expect(walls).toContainEqual({ from: { x: 0, y: 0 }, to: { x: 5, y: 0 } })
    expect(walls).toContainEqual({ from: { x: 3, y: 0 }, to: { x: 3, y: 2 } })
  })

  it('keeps aligned walls apart when there is a gap between rooms', () => {
    expect(wallSegments([room(0, 0, 1, 1), room(2, 0, 1, 1)])).toHaveLength(8)
  })
})

describe('dragHandle', () => {
  const rect = { x: 2, y: 1, w: 4, h: 3 }

  it.each([
    ['top left', { x: 0, y: 0 }, { x: 1, y: 0.5, w: 5, h: 3.5 }],
    ['top right', { x: 1, y: 0 }, { x: 2, y: 0.5, w: MIN_ROOM, h: 3.5 }],
    ['bottom left', { x: 0, y: 1 }, { x: 1, y: 1, w: 5, h: MIN_ROOM }],
    ['bottom right', { x: 1, y: 1 }, { x: 2, y: 1, w: MIN_ROOM, h: MIN_ROOM }],
  ])('moves the %s corner and keeps the opposite one', (_name, corner, expected) => {
    expect(dragHandle(rect, corner, { x: 1, y: 0.5 })).toEqual(expected)
  })

  it.each([
    ['left', { x: 0, y: 0.5 }, { x: 2.6, y: 1, w: 3.4, h: 3 }],
    ['right', { x: 1, y: 0.5 }, { x: 2, y: 1, w: 0.6, h: 3 }],
    ['top', { x: 0.5, y: 0 }, { x: 2, y: 1.7, w: 4, h: 2.3 }],
    ['bottom', { x: 0.5, y: 1 }, { x: 2, y: 1, w: 4, h: 0.7 }],
  ])('moves only the %s wall', (_name, handle, expected) => {
    expect(dragHandle(rect, handle, { x: 2.6, y: 1.7 })).toEqual(expected)
  })

  it('stops at the smallest room instead of flipping over', () => {
    expect(dragHandle(rect, { x: 0, y: 0 }, { x: 9, y: 9 })).toEqual({
      x: 6 - MIN_ROOM,
      y: 4 - MIN_ROOM,
      w: MIN_ROOM,
      h: MIN_ROOM,
    })
  })
})

describe('hundredths', () => {
  it('hides the noise of floating-point sums', () => {
    expect(8.94 - 5.25).not.toBe(3.69)
    expect(hundredths(8.94 - 5.25)).toBe(3.69)
  })
})

describe('snapTo', () => {
  it('lines up with the closest wall within reach', () => {
    expect(snapTo(5.6, 0.1, [0, 5.64, 5.94], 0.1)).toBe(5.64)
    expect(snapTo(5.86, 0.1, [0, 5.64, 5.94], 0.3)).toBe(5.94)
  })

  it('follows the step away from the walls', () => {
    expect(snapTo(5.33, 0.1, [0, 5.64], 0.1)).toBe(5.3)
    expect(snapTo(-1.12, 0.05, [0], 0.1)).toBe(-1.1)
    expect(snapTo(3.8949, 0.01, [], 0.1)).toBe(3.89)
  })
})

describe('dragStep', () => {
  it.each([
    [20, 0.25],
    [35, 0.25],
    [54, 0.1],
    [82, 0.05],
    [400, 0.01],
    [500, 0.01],
  ])('at %i pixels per metre is %f m', (pixelsPerMetre, step) => {
    expect(dragStep(1 / pixelsPerMetre)).toBe(step)
  })
})

describe('wallLines', () => {
  it('lists both sides of every room', () => {
    expect(wallLines([{ x: 1, y: 2, w: 3, h: 4 }])).toEqual({ x: [1, 4], y: [2, 6] })
  })
})

describe('planBounds', () => {
  const [floor] = exampleHome().floors

  it('is the floor itself when every room fits', () => {
    expect(planBounds(floor!)).toEqual({ x: 0, y: 0, w: 11, h: 8 })
  })

  it('grows on each side to include the rooms outside', () => {
    const rooms = [
      { x: -2, y: 1, w: 3, h: 3 },
      { x: 9, y: 6, w: 5, h: 4 },
    ]
    expect(planBounds(floor!, rooms)).toEqual({ x: -2, y: 0, w: 16, h: 10 })
  })
})

describe('rooms without a wall between them', () => {
  const [example] = exampleHome().floors
  const room = (name: string) => example!.rooms.find((r) => r.name === name)!
  const floor = {
    ...example!,
    openings: [[room('Living room').id, room('Kitchen').id]] as [string, string][],
  }

  it('finds the side that two rooms share', () => {
    expect(sharedSide(room('Living room'), room('Kitchen'))).toEqual({
      from: { x: 6, y: 0 },
      to: { x: 6, y: 3.5 },
    })
    expect(sharedSide(room('Living room'), room('Office'))).toEqual({
      from: { x: 0, y: 5 },
      to: { x: 4, y: 5 },
    })
  })

  it('ignores rooms that are apart, overlap or only meet at a corner', () => {
    const base = { x: 0, y: 0, w: 2, h: 2 }
    expect(sharedSide(base, { x: 2.1, y: 0, w: 2, h: 2 })).toBeUndefined()
    expect(sharedSide(base, { x: 1, y: 1, w: 2, h: 2 })).toBeUndefined()
    expect(sharedSide(base, { x: 2, y: 2, w: 2, h: 2 })).toBeUndefined()
  })

  it('leaves the open side out of the walls, and keeps the rest of that line', () => {
    const upright = (openings = openSides(floor)) =>
      wallSegments(floor.rooms, openings).filter(({ from, to }) => from.x === 6 && to.x === 6)
    expect(upright([])).toEqual([{ from: { x: 6, y: 0 }, to: { x: 6, y: 5 } }])
    expect(upright()).toEqual([{ from: { x: 6, y: 3.5 }, to: { x: 6, y: 5 } }])
  })

  it('opens the two halves of an L-shaped room', () => {
    const rooms = [
      { id: 'a', name: 'Landing', x: 0, y: 0, w: 3, h: 2 },
      { id: 'b', name: 'Landing', x: 2, y: 2, w: 1, h: 1 },
    ]
    expect(openSides({ ...example!, rooms })).toHaveLength(1)
  })

  it('joins rooms into one space, also through a third room', () => {
    const openings = [...floor.openings, [room('Hall').id, room('Kitchen').id]]
    const spaces = openSpaces({ ...floor, openings: openings as [string, string][] })
    expect(spaces.get('Hall')).toBe(spaces.get('Living room'))
    expect(spaces.get('Kitchen')).toBe(spaces.get('Living room'))
    expect(spaces.get('Garage')).toBe('Garage')
  })

  it('no longer counts a wall between their measurements', () => {
    const home = exampleHome()
    const sample = { ...home.samples[0]!, floorId: floor.id }
    const samples = [
      { ...sample, x: 5, y: 1, down: 100 },
      { ...sample, x: 7, y: 1, down: 0 },
    ]
    const middle = (plan: typeof example) =>
      estimate({ x: 6, y: 1 }, openSpaces(plan!).get('Living room'), heatPoints(plan!, samples, 'down'))
    expect(middle(floor)).toBeCloseTo(50)
    expect(middle(example)).toBeGreaterThan(80)
  })

  it('survives an export', () => {
    const home = { ...exampleHome(), floors: [floor] }
    expect(parseHome(JSON.stringify(home)).floors[0]!.openings).toEqual(floor.openings)
  })
})
