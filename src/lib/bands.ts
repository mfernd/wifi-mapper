import type { Band, Home, Setup } from './types'

export const BANDS: Band[] = ['2.4', '5', '6']

export const bandLabel = (band: Band | undefined) => (band ? `${band} GHz` : 'No band')

const idOnBand = (setupId: string, band: Band | undefined) => `${setupId}/${band ?? ''}`

function nameOnBand(name: string, band: Band | undefined, only: boolean): string {
  if (!band) return only ? name : `${name} (no band)`
  const alreadyNamed = name.replace(/\s/g, '').toLowerCase().includes(`${band}ghz`)
  return alreadyNamed ? name : `${name} ${bandLabel(band)}`
}

/** The same home with one setup per band that was measured, to compare bands like setups. */
export function splitByBand(home: Home): Home {
  const setups = home.setups.flatMap((setup): Setup[] => {
    const used = new Set(home.samples.filter((s) => s.setupId === setup.id).map((s) => s.band))
    const bands = [...BANDS, undefined].filter((band) => used.has(band))
    if (bands.length === 0) return [setup]
    return bands.map((band) => ({
      ...setup,
      id: idOnBand(setup.id, band),
      name: nameOnBand(setup.name, band, bands.length === 1),
    }))
  })
  const samples = home.samples.map((s) => ({ ...s, setupId: idOnBand(s.setupId, s.band) }))
  return { ...home, setups, samples }
}
