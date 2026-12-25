import { describe, expect, it } from 'vitest'
import {
  bestInRoom,
  compare,
  diagnose,
  median,
  roomRows,
  rowChange,
  typicalRoom,
} from './analysis'
import type { Home, Sample, Setup } from './types'

const before: Setup = {
  id: 'a',
  name: 'Old',
  router: { floorId: 'f', x: 1, y: 1 },
  wiredDown: 900,
}
const after: Setup = { id: 'b', name: 'New' }

let nextId = 0
const sample = (setupId: string, x: number, down: number, extra: Partial<Sample> = {}): Sample => ({
  id: String(nextId++),
  setupId,
  floorId: 'f',
  x,
  y: 1,
  at: '',
  down,
  up: down,
  ...extra,
})

const homeWith = (samples: Sample[], setup = before): Home => ({
  id: 'h',
  name: 'Home',
  floors: [
    {
      id: 'f',
      name: 'Ground',
      width: 20,
      height: 4,
      rooms: [
        { id: '1', name: 'Living', x: 0, y: 0, w: 5, h: 4 },
        { id: '2', name: 'Office', x: 5, y: 0, w: 5, h: 4 },
        { id: '3', name: 'Living', x: 10, y: 0, w: 5, h: 4 },
      ],
    },
  ],
  setups: [setup, after],
  samples,
})
const titles = (home: Home) => diagnose(home, home.setups[0]!).map((f) => f.title)

describe('median', () => {
  it('handles odd, even and empty lists', () => {
    expect(median([3, 1, 2])).toBe(2)
    expect(median([4, 1, 2, 3])).toBe(2.5)
    expect(median([])).toBeUndefined()
  })
})

describe('roomRows', () => {
  it('merges rectangles that share a name', () => {
    const rows = roomRows(homeWith([sample('a', 1, 100), sample('a', 12, 300)]), 'down')
    expect(rows).toMatchObject([{ room: 'Living', values: { a: 200 } }])
  })

  it('gives every setup its own value', () => {
    const third: Setup = { id: 'c', name: 'Third' }
    const home = homeWith([sample('a', 1, 100), sample('b', 1, 300), sample('c', 1, 50)])
    const rows = roomRows({ ...home, setups: [...home.setups, third] }, 'down')
    expect(rows).toMatchObject([{ values: { a: 100, b: 300, c: 50 } }])
    expect(rowChange(rows[0]!, before, after, 'down')).toBe('better')
    expect(rowChange(rows[0]!, before, third, 'down')).toBe('worse')
  })

  it('leaves the change out when a room was measured with only one setup', () => {
    const rows = roomRows(homeWith([sample('a', 1, 100), sample('b', 6, 300)]), 'down')
    expect(rows.map((r) => rowChange(r, before, after, 'down'))).toEqual([undefined, undefined])
  })
})

describe('bestInRoom', () => {
  const best = (samples: Sample[], key: 'down' | 'latency' = 'down', setups = [before, after]) => {
    const found = bestInRoom(roomRows(homeWith(samples), key)[0]!, setups, key)
    return found && [found.value, ...found.setups.map((s) => s.name)]
  }

  it('names the setup with the best value, whichever way the metric goes', () => {
    const samples = [
      sample('a', 1, 100, { latency: 10 }),
      sample('b', 1, 300, { latency: 40 }),
    ]
    expect(best(samples)).toEqual([300, 'New'])
    expect(best(samples, 'latency')).toEqual([10, 'Old'])
  })

  it('names every setup that is too close to call', () => {
    expect(best([sample('a', 1, 100), sample('b', 1, 90)])).toEqual([100, 'Old', 'New'])
  })

  it('only looks at the given setups, where they were measured', () => {
    const samples = [sample('a', 1, 100), sample('b', 1, 300)]
    expect(best(samples, 'down', [before])).toEqual([100, 'Old'])
    expect(best([sample('b', 1, 300)], 'down', [before])).toBeUndefined()
  })

  it('has no winner where nothing connects', () => {
    expect(best([sample('a', 1, 0), sample('b', 1, 0)])).toEqual([0])
  })
})

describe('typicalRoom', () => {
  it('counts the rooms it is based on, including dead ones', () => {
    const rows = roomRows(homeWith([sample('a', 1, 0), sample('a', 6, 80)]), 'down')
    expect(typicalRoom(rows, before)).toEqual({ value: 40, rooms: 2 })
    expect(typicalRoom(rows, after)).toEqual({ value: undefined, rooms: 0 })
  })
})

describe('diagnose', () => {
  it('asks for more spots before judging', () => {
    expect(titles(homeWith([sample('a', 1, 100)]))).toEqual(['Not enough measurements yet'])
  })

  it('says Wi-Fi is fine when it keeps up with the cable', () => {
    const home = homeWith([sample('a', 1, 850), sample('a', 6, 800), sample('a', 12, 780)])
    expect(titles(home)).toEqual(['Wi-Fi keeps up with your line'])
  })

  it('blames the radio when speed is low beside the router', () => {
    const home = homeWith([sample('a', 1, 200), sample('a', 2, 210), sample('a', 12, 180)])
    expect(titles(home)).toEqual(['Wi-Fi is slow even next to the router'])
  })

  it('blames coverage when only distant spots are slow', () => {
    const home = homeWith([sample('a', 1, 850), sample('a', 8, 100), sample('a', 12, 60)])
    expect(titles(home)).toEqual(['Speed drops with distance'])
  })

  it('reports dead spots with their room', () => {
    const home = homeWith([sample('a', 1, 850), sample('a', 2, 800), sample('a', 6, 0)])
    expect(diagnose(home, before)).toContainEqual({
      tone: 'bad',
      title: 'One spot has no connection',
      detail: 'Where: Office.',
    })
  })

  it('flags latency that climbs under load', () => {
    const busy = { latency: 10, loaded: 150 }
    const home = homeWith([1, 2, 6].map((x) => sample('a', x, 850, busy)))
    expect(titles(home)).toContain('Latency climbs when the network is busy')
  })
})

describe('compare', () => {
  it('counts only rooms measured in both setups', () => {
    const home = homeWith([sample('a', 1, 100), sample('b', 1, 400), sample('b', 6, 500)])
    expect(compare(home, before, after, 'down')).toMatchObject({
      tone: 'good',
      title: '“New” is better in 1 of 1 rooms',
    })
  })

  it('does not call noise an improvement', () => {
    const home = homeWith([sample('a', 1, 100), sample('b', 1, 115)])
    expect(compare(home, before, after, 'down').title).toBe('No meaningful difference')
  })

  it('treats a revived dead spot as better', () => {
    const home = homeWith([sample('a', 1, 0), sample('b', 1, 50)])
    expect(compare(home, before, after, 'down').tone).toBe('good')
  })

  it('treats lower latency as better', () => {
    const home = homeWith([sample('a', 1, 1, { latency: 80 }), sample('b', 1, 1, { latency: 20 })])
    expect(compare(home, before, after, 'latency').tone).toBe('good')
  })
})
