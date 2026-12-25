<script lang="ts">
  import { askToDelete } from '../lib/dialog.svelte'
  import {
    clamp,
    contains,
    dragHandle,
    dragStep,
    FINEST_STEP,
    floorThickness,
    hundredths,
    isOpenBetween,
    levelHeight,
    MIN_ROOM,
    rectBetween,
    sharedSide,
    snapTo,
    wallLines,
  } from '../lib/geometry'
  import { newId } from '../lib/id'
  import { readPlanImage } from '../lib/image'
  import { newFloor, store } from '../lib/store.svelte'
  import type { Floor, Point, Rect, Room } from '../lib/types'
  import FloorPlan from './FloorPlan.svelte'
  import FloorTabs from './FloorTabs.svelte'
  import NumberField from './NumberField.svelte'

  /** `x` and `y` go from 0 to 1 across and down a room. The other sizes are in CSS pixels. */
  interface Handle extends Point {
    width: number
    height: number
    /** Extra room around the handle to press on. */
    padding: number
    cursor: string
  }

  type Gesture =
    | { kind: 'draw'; from: Point; to: Point }
    | { kind: 'move'; room: Room; from: Rect; grab: Point }
    | { kind: 'resize'; room: Room; from: Rect; grab: Point; handle: Handle }

  const corner = { width: 22, height: 22, padding: 0 }
  const HANDLES: Handle[] = [
    { x: 0.5, y: 0, width: 28, height: 11, padding: 5, cursor: 'ns-resize' },
    { x: 0.5, y: 1, width: 28, height: 11, padding: 5, cursor: 'ns-resize' },
    { x: 0, y: 0.5, width: 11, height: 28, padding: 5, cursor: 'ew-resize' },
    { x: 1, y: 0.5, width: 11, height: 28, padding: 5, cursor: 'ew-resize' },
    { x: 0, y: 0, ...corner, cursor: 'nwse-resize' },
    { x: 1, y: 1, ...corner, cursor: 'nwse-resize' },
    { x: 1, y: 0, ...corner, cursor: 'nesw-resize' },
    { x: 0, y: 1, ...corner, cursor: 'nesw-resize' },
  ]
  /** Shorter walls only have handles on their corners. */
  const MIN_WALL_PX = 56
  /** A wall this close to another one lines up with it. */
  const MAGNET_PX = 6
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
  const neighbours = $derived(
    floor.rooms.filter((r) => room && r.name !== room.name && sharedSide(room, r)),
  )
  const underlay = $derived(floor.image ? [] : (below?.rooms ?? []))
  const pixel = $derived(plan?.pixelSize() ?? 0.02)
  const step = $derived(dragStep(pixel))
  const draft = $derived(
    gesture?.kind === 'draw' ? rectBetween(gesture.from, gesture.to) : undefined,
  )
  /** The new size, shown just inside the wall or corner being dragged. */
  const sizing = $derived.by(() => {
    let rect = draft
    let side: Point = { x: 1, y: 1 }
    if (gesture?.kind === 'resize') {
      rect = gesture.room
      side = gesture.handle
    } else if (gesture?.kind === 'draw') {
      side = { x: gesture.to.x < gesture.from.x ? 0 : 1, y: gesture.to.y < gesture.from.y ? 0 : 1 }
    }
    if (!rect) return
    const { x, y, w, h } = rect
    return { x: x + side.x * w, y: y + side.y * h, w, h, side }
  })

  function addRoom(shape: Rect) {
    const id = newId()
    const taken = new Set(floor.rooms.map((r) => r.name))
    let number = floor.rooms.length + 1
    while (taken.has(`Room ${number}`)) number++
    floor.rooms.push({ id, name: `Room ${number}`, ...shape })
    roomId = id
  }

  /** The walls to line up with: those of the floor, of the level below and of the other rooms. */
  const linesAround = (changing?: Room) =>
    wallLines([
      { x: 0, y: 0, w: floor.width, h: floor.height },
      ...underlay,
      ...floor.rooms.filter((r) => r.id !== changing?.id),
    ])

  const snapPoint = (p: Point, lines: { x: number[]; y: number[] }): Point => ({
    x: snapTo(p.x, step, lines.x, MAGNET_PX * pixel),
    y: snapTo(p.y, step, lines.y, MAGNET_PX * pixel),
  })

  function startGesture(p: Point, event: PointerEvent) {
    if (event.button !== 0) return
    const selected = roomId
    const handle = HANDLES[Number((event.target as SVGElement).dataset.handle)]
    // A press close to a wall draws the next room from that wall.
    const hit = handle ? room : floor.rooms.findLast((r) => contains(r, p, MAGNET_PX * pixel))
    if (!hit) {
      const from = snapPoint(p, linesAround())
      roomId = ''
      gesture = { kind: 'draw', from, to: from }
      undoGesture = () => (roomId = selected)
      return
    }
    const { x, y, w, h } = hit
    const from = { x, y, w, h }
    roomId = hit.id
    gesture = handle
      ? {
          kind: 'resize',
          room: hit,
          from,
          grab: { x: p.x - x - handle.x * w, y: p.y - y - handle.y * h },
          handle,
        }
      : { kind: 'move', room: hit, from, grab: { x: p.x - x, y: p.y - y } }
    undoGesture = () => {
      Object.assign(hit, from)
      roomId = selected
    }
  }

  function continueGesture(p: Point, _event: PointerEvent, limits?: Rect) {
    if (!gesture) return
    if (gesture.kind === 'draw') {
      gesture.to = snapPoint(p, linesAround())
      return
    }
    const { room, from, grab } = gesture
    const lines = linesAround(room)
    const to = { x: p.x - grab.x, y: p.y - grab.y }
    const size = gesture.kind === 'move' ? from : { w: 0, h: 0 }
    if (limits) {
      to.x = clamp(to.x, limits.x, limits.x + limits.w - size.w)
      to.y = clamp(to.y, limits.y, limits.y + limits.h - size.h)
    }
    // Moves and corners also hold on to where they were, to follow one direction without the other.
    if (gesture.kind === 'move') {
      lines.x.push(...lines.x.map((x) => x - size.w), from.x)
      lines.y.push(...lines.y.map((y) => y - size.h), from.y)
      Object.assign(room, snapPoint(to, lines))
    } else {
      const { handle } = gesture
      if (handle.x !== 0.5 && handle.y !== 0.5) {
        lines.x.push(from.x + handle.x * from.w)
        lines.y.push(from.y + handle.y * from.h)
      }
      Object.assign(room, dragHandle(from, handle, snapPoint(to, lines)))
    }
  }

  function endGesture() {
    if (gesture?.kind === 'draw' && draft) {
      const { from } = gesture
      if (draft.w >= MIN_ROOM && draft.h >= MIN_ROOM) addRoom(draft)
      else roomId = floor.rooms.findLast((r) => contains(r, from))?.id ?? ''
    }
    gesture = undefined
  }

  function cancelGesture() {
    if (gesture) undoGesture()
    gesture = undefined
  }

  function setOpen(room: Room, name: string, open: boolean) {
    const ids = neighbours.filter((r) => r.name === name).map((r) => r.id)
    const others = (floor.openings ?? []).filter(
      (pair) => !(pair.includes(room.id) && ids.some((id) => pair.includes(id))),
    )
    const added = ids.map((id): [string, string] => [room.id, id])
    floor.openings = open ? [...others, ...added] : others
  }

  function deleteRoom({ id }: Room) {
    floor.rooms = floor.rooms.filter((r) => r.id !== id)
    floor.openings = floor.openings?.filter((pair) => !pair.includes(id))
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
        Drag from an empty area or a wall to draw a room. Select a room to move it, resize it, or
        remove the wall to the next one. One square is 1 m.
      </p>
      {#key floor.id}
        <FloorPlan
          bind:this={plan}
          {floor}
          label="Plan of {floor.name}"
          {underlay}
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
              {#each HANDLES as { x, y, width, height, padding, cursor }, i (i)}
                {#if (x !== 0.5 || room.w >= MIN_WALL_PX * px) && (y !== 0.5 || room.h >= MIN_WALL_PX * px)}
                  <g
                    style:cursor
                    transform="translate({room.x + x * room.w} {room.y + y * room.h}) scale({px})"
                  >
                    <rect class="handle" x={-width / 2} y={-height / 2} {width} {height} rx="5" />
                    <rect
                      data-handle={i}
                      class="grip"
                      x={-width / 2 - padding}
                      y={-height / 2 - padding}
                      width={width + 2 * padding}
                      height={height + 2 * padding}
                    />
                  </g>
                {/if}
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
            {/if}
            {#if sizing}
              <text
                class="size"
                x={sizing.x + (1 - 2 * sizing.side.x) * 20 * px}
                y={sizing.y + (5 + (1 - 2 * sizing.side.y) * 26) * px}
                font-size={13 * px}
                stroke-width={4 * px}
                text-anchor={['start', 'middle', 'end'][sizing.side.x * 2]}
              >
                {hundredths(sizing.w)} × {hundredths(sizing.h)} m
              </text>
            {/if}
          {/snippet}
        </FloorPlan>
      {/key}
      <p class="muted">
        Walls line up with nearby walls, or move in steps of {hundredths(step * 100)} cm.
        {#if step > FINEST_STEP}Zoom in for finer steps.{/if}
      </p>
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
              step={0.01}
              value={room.w}
              onchange={(v) => (room.w = v!)}
            />
            <NumberField
              label="Depth (m)"
              min={MIN_ROOM}
              max={200}
              step={0.01}
              value={room.h}
              onchange={(v) => (room.h = v!)}
            />
            <NumberField
              label="From left (m)"
              min={-FARTHEST_M}
              max={FARTHEST_M}
              step={0.01}
              value={room.x}
              onchange={(v) => (room.x = v!)}
            />
            <NumberField
              label="From top (m)"
              min={-FARTHEST_M}
              max={FARTHEST_M}
              step={0.01}
              value={room.y}
              onchange={(v) => (room.y = v!)}
            />
          </div>
          {#if neighbours.length}
            <fieldset>
              <legend class="mb-2 text-sm font-semibold">No wall with</legend>
              <div class="flex flex-wrap gap-x-5 gap-y-3">
                {#each new Set(neighbours.map((r) => r.name)) as name (name)}
                  <label class="flex items-center gap-2">
                    <input
                      type="checkbox"
                      class="checkbox checkbox-sm checkbox-primary"
                      checked={neighbours.every((r) => r.name !== name || isOpenBetween(floor, room, r))}
                      onchange={(e) => setOpen(room, name, e.currentTarget.checked)}
                    />
                    {name}
                  </label>
                {/each}
              </div>
            </fieldset>
          {/if}
          <p class="muted">
            For an L-shaped room, draw two rectangles and give them the same name.
          </p>
          <div class="card-actions">
            <button class="btn" onclick={() => (roomId = '')}>Done</button>
            <button class="btn btn-ghost text-error" onclick={() => deleteRoom(room)}>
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
            label="Ceiling height (m)"
            min={1}
            max={20}
            value={levelHeight(floor)}
            onchange={(v) => (floor.levelHeight = v)}
          />
          {#if below}
            <NumberField
              label="Floor thickness (m)"
              min={0.05}
              max={5}
              step={0.01}
              value={floorThickness(floor)}
              onchange={(v) => (floor.floorThickness = v)}
            />
          {/if}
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
    stroke-width: 2;
  }
  .grip {
    fill: transparent;
  }
  .draft {
    fill: var(--color-primary);
    fill-opacity: 0.18;
    stroke: var(--color-primary);
  }
  .size {
    fill: var(--color-base-content);
    stroke: var(--color-base-100);
    paint-order: stroke;
    stroke-linejoin: round;
    font-weight: 600;
    pointer-events: none;
  }
</style>
