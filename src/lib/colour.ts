type Rgb = [number, number, number]

const parse = (hex: string): Rgb => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
]

const BLUES = ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e']

const SEQUENTIAL = {
  light: BLUES.map(parse),
  dark: BLUES.toReversed().map(parse),
}

const DIVERGING = {
  light: ['#dc3c3d', '#ee9d9d', '#efefef', '#84b9f3', '#2370cd'].map(parse),
  dark: ['#eb6263', '#8f4546', '#383838', '#2a5f9c', '#519ced'].map(parse),
}

export type Scale = 'sequential' | 'diverging'

/** `t` runs from 0 to 1. On the diverging scale 0 is worse, 0.5 no change and 1 better. */
export function colourAt(scale: Scale, t: number, dark: boolean): Rgb {
  const ramp = (scale === 'sequential' ? SEQUENTIAL : DIVERGING)[dark ? 'dark' : 'light']
  const position = Math.min(Math.max(t, 0), 1) * (ramp.length - 1)
  const index = Math.min(Math.floor(position), ramp.length - 2)
  const mix = position - index
  const from = ramp[index]!
  const to = ramp[index + 1]!
  return [0, 1, 2].map((i) => Math.round(from[i]! + (to[i]! - from[i]!) * mix)) as Rgb
}

export function gradient(scale: Scale, dark: boolean): string {
  const stops = Array.from(
    { length: 13 },
    (_, i) => `rgb(${colourAt(scale, i / 12, dark).join(' ')})`,
  )
  return `linear-gradient(to right, ${stops.join(', ')})`
}
