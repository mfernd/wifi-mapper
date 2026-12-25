import { describe, expect, it } from 'vitest'
import { colourAt } from './colour'
import { exampleHome } from './example'
import { dragCorner, hundredths, MIN_ROOM, planBounds, snapTo, wallSegments } from './geometry'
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

describe('dragCorner', () => {
  const rect = { x: 2, y: 1, w: 4, h: 3 }

  it.each([
    ['top left', { x: 0, y: 0 }, { x: 1, y: 0.5, w: 5, h: 3.5 }],
    ['top right', { x: 1, y: 0 }, { x: 2, y: 0.5, w: MIN_ROOM, h: 3.5 }],
    ['bottom left', { x: 0, y: 1 }, { x: 1, y: 1, w: 5, h: MIN_ROOM }],
    ['bottom right', { x: 1, y: 1 }, { x: 2, y: 1, w: MIN_ROOM, h: MIN_ROOM }],
  ])('moves the %s corner and keeps the opposite one', (_name, corner, expected) => {
    expect(dragCorner(rect, corner, { x: 1, y: 0.5 })).toEqual(expected)
  })

  it('stops at the smallest room instead of flipping over', () => {
    expect(dragCorner(rect, { x: 0, y: 0 }, { x: 9, y: 9 })).toEqual({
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
  it('prefers an edge that is off the grid when it is closer', () => {
    expect(snapTo(8.35, [0, 8.37])).toBe(8.37)
    expect(snapTo(8.27, [0, 8.37])).toBe(8.25)
    expect(snapTo(-1.1, [0, 8.37])).toBe(-1)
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
