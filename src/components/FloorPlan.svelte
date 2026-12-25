<script lang="ts">
  import type { Snippet } from 'svelte'
  import { clamp, distance, openSides, planBounds, wallSegments } from '../lib/geometry'
  import type { HeatTile } from '../lib/heatmap'
  import type { Floor, Point, Rect, Room } from '../lib/types'
  import RouterIcon from './RouterIcon.svelte'

  interface Props {
    floor: Floor
    label: string
    router?: Point | undefined
    heat?: HeatTile[]
    /** By room name: a second line under it, where there is space. */
    notes?: Map<string, string> | undefined
    /** Drawn faintly, to line a floor up with the one below. */
    underlay?: Room[]
    showGrid?: boolean
    /** Lets the user zoom and move the view, so the plan no longer scrolls the page. */
    movable?: boolean
    cursor?: string
    /** Receives the size of one CSS pixel in metres. */
    children?: Snippet<[number]>
    ondown?: (p: Point, event: PointerEvent) => void
    /** `limits` is the whole plan, or undefined once the user has zoomed or moved the view. */
    onmove?: (p: Point, event: PointerEvent, limits?: Rect) => void
    onup?: () => void
    /** The gesture turned into a move of the view, or was interrupted. */
    oncancel?: () => void
    onleave?: () => void
    ontap?: (p: Point) => void
  }
  let {
    floor,
    label,
    router,
    heat = [],
    notes,
    underlay = [],
    showGrid = false,
    movable = false,
    cursor = 'default',
    children,
    ondown,
    onmove,
    onup,
    oncancel,
    onleave,
    ontap,
  }: Props = $props()

  /** The centre of what is shown, and the size of one CSS pixel in metres. */
  interface View extends Point {
    px: number
  }

  const MARGIN = 0.2
  const CLOSEST_PX = 0.002
  /** Compared with showing the whole plan. */
  const FARTHEST = 4
  const ZOOM_STEP = 1.3
  const DENSEST_GRID_PX = 0.25

  let svg: SVGSVGElement
  let width = $state(600)
  /** Undefined shows the whole plan. */
  let view = $state.raw<View>()
  /** Keeps the view still while a gesture changes the rooms. */
  let heldBounds = $state.raw<Rect>()
  let hand = $state(false)
  let moving = $state(false)
  const pressed = new Map<number, Point>()

  const ratio = $derived((floor.width + MARGIN * 2) / (floor.height + MARGIN * 2))
  const height = $derived(width / ratio)
  const bounds = $derived(heldBounds ?? planBounds(floor, [...floor.rooms, ...underlay]))
  const whole = $derived<View>({
    x: bounds.x + bounds.w / 2,
    y: bounds.y + bounds.h / 2,
    px: Math.max((bounds.w + MARGIN * 2) / width, (bounds.h + MARGIN * 2) / height),
  })
  const shown = $derived(view ?? whole)
  const px = $derived(shown.px)
  const area = $derived<Rect>({
    x: shown.x - (width * px) / 2,
    y: shown.y - (height * px) / 2,
    w: width * px,
    h: height * px,
  })

  const openings = $derived(openSides(floor))
  const walls = $derived(wallSegments(floor.rooms, openings))

  const client = (event: MouseEvent): Point => ({ x: event.clientX, y: event.clientY })

  const toPlan = (at: Point) =>
    new DOMPoint(at.x, at.y).matrixTransform(svg.getScreenCTM()!.inverse())

  function locate(event: MouseEvent): Point {
    const { x, y } = toPlan(client(event))
    const limits = view ? area : bounds
    return {
      x: clamp(x, limits.x, limits.x + limits.w),
      y: clamp(y, limits.y, limits.y + limits.h),
    }
  }

  /** Brings the place shown at `from` to `to`, both in client coordinates. */
  function shift(from: Point, to: Point, scale = 1) {
    const place = toPlan(from)
    const box = svg.getBoundingClientRect()
    const next = clamp(px * scale, CLOSEST_PX, whole.px * FARTHEST)
    view = {
      x: clamp(place.x - (to.x - box.x - box.width / 2) * next, bounds.x, bounds.x + bounds.w),
      y: clamp(place.y - (to.y - box.y - box.height / 2) * next, bounds.y, bounds.y + bounds.h),
      px: next,
    }
  }

  function zoom(scale: number) {
    const box = svg.getBoundingClientRect()
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    shift(centre, centre, scale)
  }

  /** The size of one CSS pixel in metres. */
  export const pixelSize = () => px

  export function showAll() {
    view = undefined
  }

  function wheel(event: WheelEvent) {
    event.preventDefault()
    // Browsers report a trackpad pinch as small wheel steps with Ctrl held.
    const turn = event.deltaY * (event.ctrlKey ? 0.01 : 0.002)
    shift(client(event), client(event), Math.exp(clamp(turn, -0.25, 0.25)))
  }

  function grip() {
    const [a, b] = [...pressed.values()] as [Point, Point?]
    if (!b) return { at: a, spread: 0 }
    return { at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, spread: distance(a, b) }
  }

  function press(event: PointerEvent) {
    if (movable) {
      svg.setPointerCapture(event.pointerId)
      pressed.set(event.pointerId, client(event))
      heldBounds = bounds
      if (pressed.size > 1 && !moving) oncancel?.()
      moving ||= pressed.size > 1 || hand || event.button === 2
      if (moving) return
    }
    ondown?.(locate(event), event)
  }

  function drag(event: PointerEvent) {
    if (!moving) {
      onmove?.(locate(event), event, view ? undefined : bounds)
    } else if (pressed.has(event.pointerId)) {
      const before = grip()
      pressed.set(event.pointerId, client(event))
      const after = grip()
      shift(before.at, after.at, before.spread && after.spread ? before.spread / after.spread : 1)
    }
  }

  function release(event: PointerEvent) {
    pressed.delete(event.pointerId)
    if (!moving) (event.type === 'pointercancel' ? oncancel : onup)?.()
    if (pressed.size) return
    moving = false
    heldBounds = undefined
  }

  /** The whole metres within a side of the visible area. */
  function metres(start: number, size: number): number[] {
    const first = Math.ceil(start)
    return Array.from({ length: Math.floor(start + size) - first + 1 }, (_, i) => first + i)
  }

  const fits = (room: Room) => room.name.length * 7 * px < room.w && 16 * px < room.h
  const noteFits = (room: Room, note: string) =>
    (note.length * 6 + 10) * px < room.w && 36 * px < room.h
</script>

<!-- The width is reported as 0 while the plan leaves the page. -->
<div
  class="mx-auto w-full"
  style:max-width="calc(70vh * {ratio})"
  bind:clientWidth={null, (measured) => (width = measured || width)}
>
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
  <svg
    bind:this={svg}
    role="group"
    aria-label={label}
    class={{ movable }}
    viewBox="{area.x} {area.y} {area.w} {area.h}"
    style:aspect-ratio={ratio}
    style:cursor={moving ? 'grabbing' : hand ? 'grab' : cursor}
    style:touch-action={movable ? 'none' : 'manipulation'}
    onpointerdown={press}
    onpointermove={drag}
    onpointerup={release}
    onpointercancel={release}
    onpointerleave={onleave}
    onwheel={movable ? wheel : undefined}
    oncontextmenu={movable ? (e) => e.preventDefault() : undefined}
    onclick={ontap && ((e) => ontap(locate(e)))}
  >
    <rect class="ground" width={floor.width} height={floor.height} />
    {#if floor.image}
      <image
        href={floor.image}
        width={floor.width}
        height={floor.height}
        preserveAspectRatio="none"
        opacity="0.55"
      />
    {/if}
    {#if showGrid && px <= DENSEST_GRID_PX}
      <g class="gridlines" stroke-width={px}>
        {#each metres(area.x, area.w) as x (x)}
          <line x1={x} x2={x} y1={area.y} y2={area.y + area.h} />
        {/each}
        {#each metres(area.y, area.h) as y (y)}
          <line y1={y} y2={y} x1={area.x} x2={area.x + area.w} />
        {/each}
      </g>
    {/if}
    {#each heat as tile, i (i)}
      <image
        href={tile.href}
        x={tile.x}
        y={tile.y}
        width={tile.w}
        height={tile.h}
        preserveAspectRatio="none"
        opacity={floor.image ? 0.8 : 1}
      />
    {/each}
    {#each underlay as room (room.id)}
      <rect
        class="underlay"
        x={room.x}
        y={room.y}
        width={room.w}
        height={room.h}
        stroke-width={px}
      />
    {/each}
    {#each openings as { from, to, rooms: [a, b] }, i (i)}
      {#if a.name !== b.name}
        <line
          class="opening"
          x1={from.x}
          y1={from.y}
          x2={to.x}
          y2={to.y}
          stroke-width={px}
          stroke-dasharray="{4 * px} {5 * px}"
        />
      {/if}
    {/each}
    {#each walls as { from, to }, i (i)}
      <line class="wall" x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke-width={2 * px} />
    {/each}
    {#each floor.rooms as room (room.id)}
      {#if fits(room)}
        <text
          class="halo"
          x={room.x + 7 * px}
          y={room.y + 17 * px}
          font-size={12 * px}
          stroke-width={3 * px}
        >
          {room.name}
        </text>
        {const note = $derived(notes?.get(room.name))}
        {#if note && noteFits(room, note)}
          <text
            class="halo note"
            x={room.x + 7 * px}
            y={room.y + 32 * px}
            font-size={11 * px}
            stroke-width={3 * px}
          >
            {note}
          </text>
        {/if}
      {/if}
    {/each}
    {#if router}
      <g class="router" transform="translate({router.x} {router.y}) scale({px})">
        <title>Router</title>
        <rect x="-13" y="-13" width="26" height="26" rx="7" />
        <RouterIcon />
      </g>
    {/if}
    {@render children?.(px)}
  </svg>
</div>
{#if movable}
  <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
    <div class="join" role="group" aria-label="View of the plan">
      <button
        class={['btn btn-sm join-item', { 'btn-primary': hand }]}
        aria-pressed={hand}
        onclick={() => (hand = !hand)}
      >
        Move map
      </button>
      <button
        class="btn btn-sm join-item"
        aria-label="Zoom out"
        onclick={() => zoom(ZOOM_STEP)}>−</button
      >
      <button
        class="btn btn-sm join-item"
        aria-label="Zoom in"
        onclick={() => zoom(1 / ZOOM_STEP)}>+</button
      >
      <button class="btn btn-sm join-item" disabled={!view} onclick={showAll}>Show all</button>
    </div>
    <p class="muted">Scroll or pinch to zoom, right-drag or two fingers to move.</p>
  </div>
{/if}

<style>
  svg {
    display: block;
    width: 100%;
    user-select: none;
    -webkit-user-select: none;
  }
  .movable {
    background: var(--color-base-200);
  }
  .ground {
    fill: var(--color-base-100);
    stroke: var(--plan-line);
    stroke-width: 0.02;
  }
  .gridlines {
    stroke: var(--plan-line);
  }
  .wall {
    stroke: var(--plan-wall);
    stroke-linecap: square;
  }
  .opening {
    stroke: var(--plan-line-strong);
  }
  .underlay {
    fill: none;
    stroke: var(--plan-line-strong);
  }
  .halo {
    fill: var(--color-base-content);
    stroke: var(--color-base-100);
    paint-order: stroke;
    stroke-linejoin: round;
    pointer-events: none;
  }
  .note {
    font-weight: 600;
  }
  .router {
    pointer-events: none;
  }
  .router rect {
    fill: var(--color-base-content);
    stroke: var(--color-base-100);
    stroke-width: 2;
  }
</style>
