import { colourAt, type Scale } from './colour'
import type { Floor, Point } from './types'

const CELL_M = 0.12
const MAX_CELLS = 160

export interface HeatTile {
  x: number
  y: number
  w: number
  h: number
  canvas: HTMLCanvasElement
  href: string
}

/** Paints one image per room, which keeps colours from bleeding through walls. */
export function renderHeat(
  floor: Floor,
  valueAt: (p: Point, room: string | undefined) => number | undefined,
  position: (value: number) => number,
  scale: Scale,
  dark: boolean,
): HeatTile[] {
  const areas = floor.rooms.length
    ? floor.rooms
    : [{ x: 0, y: 0, w: floor.width, h: floor.height, name: undefined }]

  return areas.flatMap(({ x, y, w, h, name }) => {
    const cols = Math.min(MAX_CELLS, Math.max(2, Math.ceil(w / CELL_M)))
    const rows = Math.min(MAX_CELLS, Math.max(2, Math.ceil(h / CELL_M)))
    const canvas = document.createElement('canvas')
    canvas.width = cols
    canvas.height = rows
    const context = canvas.getContext('2d')
    if (!context) return []
    const pixels = context.createImageData(cols, rows)
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const value = valueAt(
          { x: x + ((col + 0.5) / cols) * w, y: y + ((row + 0.5) / rows) * h },
          name,
        )
        if (value === undefined) continue
        const [r, g, b] = colourAt(scale, position(value), dark)
        pixels.data.set([r, g, b, 255], (row * cols + col) * 4)
      }
    }
    context.putImageData(pixels, 0, 0)
    return [{ x, y, w, h, canvas, href: canvas.toDataURL() }]
  })
}
