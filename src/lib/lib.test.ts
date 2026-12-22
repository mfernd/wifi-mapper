import { describe, expect, it } from 'vitest'
import { colourAt } from './colour'
import { exampleHome } from './example'
import { wallSegments } from './geometry'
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
