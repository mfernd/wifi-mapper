export interface Point {
  x: number
  y: number
}

export interface Rect extends Point {
  w: number
  h: number
}

/** May reach past the edges of its floor, even to negative coordinates. */
export interface Room extends Rect {
  id: string
  name: string
}

/** All coordinates and sizes are in metres. */
export interface Floor {
  id: string
  name: string
  width: number
  /** Depth on the plan, not the height of the level. */
  height: number
  /** From the floor to the ceiling. */
  levelHeight?: number
  /** From the ceiling of the level below to this floor. */
  floorThickness?: number
  rooms: Room[]
  /** Pairs of ids of rooms that have no wall between them where they touch. */
  openings?: [string, string][]
  /** Data URL of an imported plan, stretched over the whole floor. */
  image?: string
}

export interface RouterPosition {
  floorId: string
  x: number
  y: number
}

/** One network configuration to map: a box, a router, a channel, a placement… */
export interface Setup {
  id: string
  name: string
  router?: RouterPosition
  /** Speeds measured over an Ethernet cable, in Mbps. */
  wiredDown?: number
  wiredUp?: number
}

export type Band = '2.4' | '5' | '6'

export interface Reading {
  /** Mbps */
  down?: number
  up?: number
  /** Milliseconds */
  latency?: number
  jitter?: number
  loaded?: number
}

export interface Sample extends Reading {
  id: string
  setupId: string
  floorId: string
  x: number
  y: number
  at: string
  /** dBm */
  signal?: number
  band?: Band
}

export interface Home {
  id: string
  name: string
  floors: Floor[]
  setups: Setup[]
  samples: Sample[]
}
