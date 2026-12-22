import { newId } from './id'
import { loadCurrentId, loadHomes, removeHome, saveCurrentId, saveHome } from './storage'
import type { Floor, Home, Setup } from './types'

export const newFloor = (name: string, width = 10, height = 8): Floor => ({
  id: newId(),
  name,
  width,
  height,
  rooms: [],
})

export const setupTitle = ({ setups }: Home, { id, name }: Setup) =>
  `${setups.findIndex((s) => s.id === id) + 1}. ${name}`

export const newSetup = (name: string, from?: Setup): Setup => ({
  ...(from && $state.snapshot(from)),
  id: newId(),
  name,
})

const newHome = (name: string): Home => ({
  id: newId(),
  name,
  floors: [newFloor('Ground floor')],
  setups: [newSetup('Current setup')],
  samples: [],
})

const SAVE_DELAY_MS = 300

class Store {
  homes = $state<Home[]>([])
  currentId = $state('')
  ready = $state(false)
  saveError = $state('')

  get home(): Home {
    return this.homes.find((h) => h.id === this.currentId) ?? this.homes[0]!
  }

  async load() {
    try {
      this.homes = await loadHomes()
    } catch {
      this.saveError =
        'This browser blocks storage, so your map will be lost when you close the page.'
    }
    if (this.homes.length === 0) this.homes.push(newHome('My home'))
    const saved = loadCurrentId()
    this.currentId = this.homes.find((h) => h.id === saved)?.id ?? this.homes[0]!.id
    this.ready = true
  }

  /** Call from a component: saves the current home shortly after each change. */
  autosave() {
    $effect(() => {
      if (!this.ready) return
      const copy = $state.snapshot(this.home) as Home
      saveCurrentId(copy.id)
      const save = () =>
        saveHome(copy).then(
          () => (this.saveError = ''),
          () =>
            (this.saveError =
              'Your last change could not be saved in this browser. Export it now.'),
        )
      const timer = setTimeout(save, SAVE_DELAY_MS)
      return () => {
        clearTimeout(timer)
        if (this.homes.some((h) => h.id === copy.id) && this.currentId !== copy.id) save()
      }
    })
  }

  add(home: Home) {
    this.homes.push(home)
    this.currentId = home.id
  }

  create(name: string) {
    this.add(newHome(name))
  }

  /** Imports under a fresh id, so an existing home is never overwritten. */
  import(home: Home) {
    this.add({ ...home, id: newId() })
  }

  async deleteCurrent() {
    const { id } = this.home
    this.homes = this.homes.filter((h) => h.id !== id)
    if (this.homes.length === 0) this.homes.push(newHome('My home'))
    this.currentId = this.homes[0]!.id
    await removeHome(id)
  }
}

export const store = new Store()
