import { describe, expect, it } from 'vitest'
import { colourAt } from './colour'
import { exampleHome } from './example'
import {
  dragHandle,
  dragStep,
  hundredths,
  MIN_ROOM,
  planBounds,
  snapTo,
  wallLines,
  wallSegments,
} from './geometry'
import { estimate, type HeatPoint } from './interpolate'
import { classifyChange, formatValue, metricDomain, scaleMiddle, scalePosition } from './metrics'
import { parseHome } from './storage'

const point = (x: number, value: number, room = 'A'): HeatPoint => ({ x, y: 0, value, room })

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
