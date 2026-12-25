<script lang="ts">
  import { askToDelete } from '../lib/dialog.svelte'
  import {
    clamp,
    contains,
    dragCorner,
    GRID,
    hundredths,
    levelHeight,
    MIN_ROOM,
    rectBetween,
    snapTo,
    snapToFloor,
  } from '../lib/geometry'
  import { newId } from '../lib/id'
  import { readPlanImage } from '../lib/image'
  import { newFloor, store } from '../lib/store.svelte'
  import type { Floor, Point, Rect, Room } from '../lib/types'
  import FloorPlan from './FloorPlan.svelte'
  import FloorTabs from './FloorTabs.svelte'
  import NumberField from './NumberField.svelte'

  type Gesture =
    | { kind: 'draw'; from: Point; to: Point }
    | { kind: 'move'; room: Room; grab: Point }
    | { kind: 'resize'; room: Room; corner: Point; from: Rect }

  const HANDLE_PX = 22
  const CORNERS: Point[] = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    { x: 1, y: 1 },
  ]
  /** How far a room can lie from the origin of its floor. */
  const FARTHEST_M = 200
  const EXAMPLE_WIDTH_M = 11

  let floorId = $state(store.home.floors[0]!.id)
  let roomId = $state('')
  let gesture = $state<Gesture>()
  let imageError = $state('')
  let plan = $state<FloorPlan>()
  let undoGesture = () => {}

  const home = $derived(store.home)
  const floor = $derived(home.floors.find((f) => f.id === floorId) ?? home.floors[0]!)
  const below = $derived(home.floors[home.floors.indexOf(floor) - 1])
  const room = $derived(floor.rooms.find((r) => r.id === roomId))
  const draft = $derived(
    gesture?.kind === 'draw' ? rectBetween(gesture.from, gesture.to) : undefined,
  )

  function addRoom(shape: Rect) {
    const id = newId()
    const taken = new Set(floor.rooms.map((r) => r.name))
    let number = floor.rooms.length + 1
    while (taken.has(`Room ${number}`)) number++
    floor.rooms.push({ id, name: `Room ${number}`, ...shape })
    roomId = id
  }

  function startGesture(p: Point, event: PointerEvent) {
    if (event.button !== 0) return
    const selected = roomId
    const corner = CORNERS[Number((event.target as SVGElement).dataset.corner)]
    // A press close to a wall draws the next room from that wall.
    const hit = corner ? room : floor.rooms.findLast((r) => contains(r, p, GRID / 2))
    if (!hit) {
      const from = snapToFloor(floor, p)
      roomId = ''
      gesture = { kind: 'draw', from, to: from }
      undoGesture = () => (roomId = selected)
      return
    }
    const { x, y, w, h } = hit
    roomId = hit.id
    gesture = corner
      ? { kind: 'resize', room: hit, corner, from: { x, y, w, h } }
      : { kind: 'move', room: hit, grab: { x: p.x - x, y: p.y - y } }
    undoGesture = () => {
      Object.assign(hit, { x, y, w, h })
      roomId = selected
    }
  }

  function continueGesture(p: Point, _event: PointerEvent, limits?: Rect) {
    if (!gesture) return
    if (gesture.kind === 'draw') {
      gesture.to = snapToFloor(floor, p)
    } else if (gesture.kind === 'move') {
      const { room, grab } = gesture
      let x = p.x - grab.x
      let y = p.y - grab.y
      if (limits) {
        x = clamp(x, limits.x, limits.x + limits.w - room.w)
        y = clamp(y, limits.y, limits.y + limits.h - room.h)
      }
      room.x = snapTo(x, [0, floor.width - room.w])
      room.y = snapTo(y, [0, floor.height - room.h])
    } else {
      const { room, corner, from } = gesture
      Object.assign(room, dragCorner(from, corner, snapToFloor(floor, p)))
    }
  }

  function endGesture() {
    if (gesture?.kind === 'draw' && draft) {
      const { from } = gesture
      if (draft.w >= MIN_ROOM && draft.h >= MIN_ROOM) {
        addRoom(draft)
      } else if (!draft.w && !draft.h) {
        roomId = floor.rooms.findLast((r) => contains(r, from))?.id ?? ''
      }
    }
    gesture = undefined
  }

  function cancelGesture() {
    if (gesture) undoGesture()
    gesture = undefined
  }

  function addFloor() {
    const last = home.floors.at(-1)!
    const name = home.floors.length === 1 ? 'Upstairs' : `Floor ${home.floors.length}`
    const added = newFloor(name, last.width, last.height)
    home.floors.push(added)
    floorId = added.id
    roomId = ''
  }

  async function deleteFloor() {
    const { id, name } = floor
    const count = home.samples.filter((s) => s.floorId === id).length
    const detail = `This also deletes its rooms and its ${count} measurements.`
    if (!(await askToDelete(`Delete “${name}”?`, detail))) return
    home.samples = home.samples.filter((s) => s.floorId !== id)
    for (const setup of home.setups) if (setup.router?.floorId === id) setup.router = undefined
    home.floors = home.floors.filter((f) => f.id !== id)
    floorId = home.floors[0]!.id
  }

  /** An imported picture fixes the proportions, so the depth follows the width. */
  function resizeWidth(width: number) {
    if (floor.image) floor.height = clamp((floor.height * width) / floor.width, 1, 200)
    floor.width = width
  }

  async function usePicture(target: Floor, load: () => Promise<Blob>) {
    imageError = ''
    try {
      const image = await readPlanImage(await load())
      target.image = image.src
      target.height = clamp(target.width / image.ratio, 1, 200)
    } catch {
      imageError = 'This file could not be read as an image. Try a PNG or JPEG.'
    }
  }

  async function importPicture(event: Event & { currentTarget: HTMLInputElement }) {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (file) await usePicture(floor, async () => file)
    input.value = ''
  }

  function useExamplePicture() {
    floor.width = EXAMPLE_WIDTH_M
    return usePicture(floor, async () =>
      (await fetch(`${import.meta.env.BASE_URL}example-plan.png`)).blob(),
    )
  }
</script>

<div class="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
  <section class="card card-border bg-base-100">
    <div class="card-body gap-4">
      <div class="flex flex-wrap items-center gap-2">
        <FloorTabs floors={home.floors} bind:selected={floorId} />
        <button class="btn btn-ghost btn-sm" onclick={addFloor}>Add a floor</button>
      </div>
      <p class="muted">
        Drag from an empty area or a wall to draw a room. Drag a room to move it, or a corner to
        resize it. One square is 1 m.
      </p>
      {#key floor.id}
        <FloorPlan
          bind:this={plan}
          {floor}
          label="Plan of {floor.name}"
          underlay={floor.image ? [] : below?.rooms}
          showGrid
          movable
          cursor="crosshair"
          ondown={startGesture}
          onmove={continueGesture}
          onup={endGesture}
          oncancel={cancelGesture}
        >
          {#snippet children(px)}
            {#if room}
              <rect
                class="selected"
                x={room.x}
                y={room.y}
                width={room.w}
                height={room.h}
                stroke-width={3 * px}
              />
              {#each CORNERS as corner, i (i)}
                <rect
                  data-corner={i}
                  class={['handle', { rising: corner.x !== corner.y }]}
                  x={room.x + corner.x * room.w - (HANDLE_PX / 2) * px}
                  y={room.y + corner.y * room.h - (HANDLE_PX / 2) * px}
                  width={HANDLE_PX * px}
                  height={HANDLE_PX * px}
                  rx={5 * px}
                  stroke-width={2 * px}
                />
              {/each}
            {/if}
            {#if draft}
              <rect
                class="draft"
                x={draft.x}
                y={draft.y}
                width={draft.w}
                height={draft.h}
                stroke-width={2 * px}
              />
              <text class="size" x={draft.x + 6 * px} y={draft.y + 18 * px} font-size={13 * px}>
                {hundredths(draft.w)} × {hundredths(draft.h)} m
              </text>
            {/if}
          {/snippet}
        </FloorPlan>
      {/key}
    </div>
  </section>

  <div class="grid grid-cols-1 gap-4">
    <section class="card card-border bg-base-100">
      <div class="card-body gap-4">
        <h2 class="card-title">{room ? 'Selected room' : 'Rooms'}</h2>
        {#if room}
          <label class="floating-label">
            <input class="input w-full" placeholder="Name" bind:value={room.name} />
            <span>Name</span>
          </label>
          <div class="grid grid-cols-2 gap-3">
            <NumberField
              label="Width (m)"
              min={MIN_ROOM}
              max={200}
              value={room.w}
              onchange={(v) => (room.w = v!)}
            />
            <NumberField
              label="Depth (m)"
              min={MIN_ROOM}
              max={200}
              value={room.h}
              onchange={(v) => (room.h = v!)}
            />
            <NumberField
              label="From left (m)"
              min={-FARTHEST_M}
              max={FARTHEST_M}
              value={room.x}
              onchange={(v) => (room.x = v!)}
            />
            <NumberField
              label="From top (m)"
              min={-FARTHEST_M}
              max={FARTHEST_M}
              value={room.y}
              onchange={(v) => (room.y = v!)}
            />
          </div>
          <p class="muted">
            For an L-shaped room, draw two rectangles and give them the same name.
          </p>
          <div class="card-actions">
            <button class="btn" onclick={() => (roomId = '')}>Done</button>
            <button
              class="btn btn-ghost text-error"
              onclick={() => (floor.rooms = floor.rooms.filter((r) => r.id !== roomId))}
            >
              Delete room
            </button>
          </div>
        {:else}
          {#if floor.rooms.length}
            <div class="flex flex-wrap gap-2">
              {#each floor.rooms as r (r.id)}
                <button class="btn btn-sm" onclick={() => (roomId = r.id)}>{r.name}</button>
              {/each}
            </div>
          {:else}
            <p class="muted">No rooms yet. Rough sizes are fine: pacing a room out is enough.</p>
          {/if}
          <div class="card-actions">
            <button
              class="btn"
              onclick={() => {
                addRoom({ x: 0, y: 0, w: 3, h: 3 })
                plan?.showAll()
              }}
            >
              Add a 3 × 3 m room
            </button>
          </div>
        {/if}
      </div>
    </section>

    <section class="card card-border bg-base-100">
      <div class="card-body gap-4">
        <h2 class="card-title">Floor</h2>
        <label class="floating-label">
          <input class="input w-full" placeholder="Name" bind:value={floor.name} />
          <span>Name</span>
        </label>
        <div class="grid grid-cols-2 gap-3">
          <NumberField
            label="Width (m)"
            min={1}
            max={200}
            value={floor.width}
            onchange={(v) => resizeWidth(v!)}
          />
          {#if !floor.image}
            <NumberField
              label="Depth (m)"
              min={1}
              max={200}
              value={floor.height}
              onchange={(v) => (floor.height = v!)}
            />
          {/if}
          <NumberField
            label="Level height (m)"
            min={1}
            max={20}
            value={levelHeight(floor)}
            onchange={(v) => (floor.levelHeight = v)}
          />
        </div>
        {#if home.floors.length > 1}
          <div class="card-actions">
            <button class="btn btn-ghost text-error" onclick={deleteFloor}>Delete floor</button>
          </div>
        {/if}
      </div>
    </section>

    <section class="card card-border bg-base-100">
      <div class="card-body gap-4">
        <h2 class="card-title">Plan picture</h2>
        <p class="muted">
          {#if floor.image}
            Set the floor’s real width above, then draw the rooms over the picture to name them.
          {:else}
            Already have a plan? Import a picture cropped to the outer walls.
          {/if}
        </p>
        <input
          type="file"
          class="file-input w-full"
          accept="image/*"
          aria-label="Import a plan picture"
          onchange={importPicture}
        />
        {#if imageError}<p role="alert" class="alert alert-error alert-soft">{imageError}</p>{/if}
        {#if floor.image}
          <div class="card-actions">
            <button class="btn btn-ghost text-error" onclick={() => (floor.image = undefined)}>
              Remove picture
            </button>
          </div>
        {:else if floor.rooms.length === 0}
          <div class="card-actions">
            <button class="btn" onclick={useExamplePicture}>Try an example picture</button>
          </div>
        {/if}
      </div>
    </section>
  </div>
</div>

<style>
  .selected {
    fill: var(--color-primary);
    fill-opacity: 0.12;
    stroke: var(--color-primary);
    pointer-events: none;
  }
  .handle {
    fill: var(--color-base-100);
    stroke: var(--color-primary);
    cursor: nwse-resize;
  }
  .rising {
    cursor: nesw-resize;
  }
  .draft {
    fill: var(--color-primary);
    fill-opacity: 0.18;
    stroke: var(--color-primary);
  }
  .size {
    fill: var(--color-base-content);
  }
</style>
