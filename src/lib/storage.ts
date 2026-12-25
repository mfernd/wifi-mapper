import { openDB } from 'idb'
import { BANDS } from './bands'
import type { Home } from './types'

const STORE = 'homes'
const CURRENT_KEY = 'wifi-mapper.current-home'

const database = () =>
  openDB('wifi-mapper', 1, {
    upgrade: (db) => void db.createObjectStore(STORE, { keyPath: 'id' }),
  })

export const loadHomes = async (): Promise<Home[]> => (await database()).getAll(STORE)

export const saveHome = async (home: Home) => void (await (await database()).put(STORE, home))

export const removeHome = async (id: string) => (await database()).delete(STORE, id)

export const loadCurrentId = () => localStorage.getItem(CURRENT_KEY)

export const saveCurrentId = (id: string) => localStorage.setItem(CURRENT_KEY, id)

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const isText = (v: unknown): v is string => typeof v === 'string'
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isSize = (v: unknown) => isNumber(v) && v > 0 && v <= 200
const isOptional = (v: unknown, check: (v: unknown) => boolean) => v === undefined || check(v)
const isPlaced = (v: Record<string, unknown>) => isNumber(v.x) && isNumber(v.y)
const isNamed = (v: Record<string, unknown>) => isText(v.id) && isText(v.name)

const isPairs = (v: unknown) =>
  Array.isArray(v) &&
  v.every((pair) => Array.isArray(pair) && pair.length === 2 && pair.every(isText))

const isRoom = (v: unknown) =>
  isObject(v) && isNamed(v) && isPlaced(v) && isSize(v.w) && isSize(v.h)

const isFloor = (v: unknown) =>
  isObject(v) &&
  isNamed(v) &&
  isSize(v.width) &&
  isSize(v.height) &&
  isOptional(v.levelHeight, isSize) &&
  isOptional(v.floorThickness, isSize) &&
  Array.isArray(v.rooms) &&
  v.rooms.every(isRoom) &&
  isOptional(v.openings, isPairs) &&
  isOptional(v.image, (image) => isText(image) && image.startsWith('data:image/'))

const isSetup = (v: unknown) =>
  isObject(v) &&
  isNamed(v) &&
  isOptional(v.router, (r) => isObject(r) && isText(r.floorId) && isPlaced(r)) &&
  isOptional(v.wiredDown, isNumber) &&
  isOptional(v.wiredUp, isNumber)

const isSample = (v: unknown) =>
  isObject(v) &&
  isText(v.id) &&
  isText(v.setupId) &&
  isText(v.floorId) &&
  isText(v.at) &&
  isPlaced(v) &&
  isOptional(v.band, (band) => BANDS.some((b) => b === band)) &&
  ['down', 'up', 'latency', 'jitter', 'loaded', 'signal'].every((k) => isOptional(v[k], isNumber))

export function parseHome(json: string): Home {
  let data: unknown
  try {
    data = JSON.parse(json)
  } catch {
    throw new Error('This file is not valid JSON.')
  }
  const valid =
    isObject(data) &&
    isNamed(data) &&
    Array.isArray(data.floors) &&
    data.floors.length > 0 &&
    data.floors.every(isFloor) &&
    Array.isArray(data.setups) &&
    data.setups.length > 0 &&
    data.setups.every(isSetup) &&
    Array.isArray(data.samples) &&
    data.samples.every(isSample)
  if (!valid) throw new Error('This file is not a Wi-Fi Mapper export.')
  return data as unknown as Home
}
