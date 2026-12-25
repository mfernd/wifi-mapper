import { describe, expect, it } from 'vitest'
import { splitByBand } from './bands'
import type { Band, Home, Sample } from './types'

const sample = (setupId: string, band?: Band): Sample => ({
  id: `${setupId}-${band}`,
  setupId,
  floorId: 'f',
  x: 1,
  y: 1,
  at: '',
  down: 100,
  ...(band && { band }),
})
const homeWith = (name: string, samples: Sample[]): Home => ({
  id: 'h',
  name: 'Home',
  floors: [{ id: 'f', name: 'Ground', width: 5, height: 5, rooms: [] }],
  setups: [
    { id: 'a', name, wiredDown: 654 },
    { id: 'b', name: 'Empty' },
  ],
  samples,
})
const names = (home: Home) => splitByBand(home).setups.map((s) => s.name)

describe('splitByBand', () => {
  it('gives every measured band a setup, and leaves the home as it was', () => {
    const home = homeWith('Freebox', [sample('a', '5'), sample('a', '2.4')])
    const before = structuredClone(home)
    const { setups, samples } = splitByBand(home)
    expect(setups).toMatchObject([
      { name: 'Freebox 2.4 GHz', wiredDown: 654 },
      { name: 'Freebox 5 GHz', wiredDown: 654 },
      { id: 'b', name: 'Empty' },
    ])
    expect(samples.map((s) => s.setupId)).toEqual([setups[1]!.id, setups[0]!.id])
    expect(home).toEqual(before)
  })

  it('does not repeat a band that is already in the name', () => {
    expect(names(homeWith('Freebox 5 GHz', [sample('a', '5')]))).toEqual(['Freebox 5 GHz', 'Empty'])
    expect(names(homeWith('Box 2.4ghz', [sample('a', '2.4')]))).toEqual(['Box 2.4ghz', 'Empty'])
  })

  it('keeps measurements without a band apart from the others', () => {
    expect(names(homeWith('Freebox', [sample('a')]))).toEqual(['Freebox', 'Empty'])
    expect(names(homeWith('Freebox', [sample('a'), sample('a', '6')]))).toEqual([
      'Freebox 6 GHz',
      'Freebox (no band)',
      'Empty',
    ])
  })
})
