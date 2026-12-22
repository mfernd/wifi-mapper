<script lang="ts">
  import type { Snippet } from 'svelte'
  import { clamp } from '../lib/geometry'
  import type { HeatTile } from '../lib/heatmap'
  import type { Floor, Point, Room } from '../lib/types'
  import RouterIcon from './RouterIcon.svelte'

  interface Props {
    floor: Floor
    label: string
    router?: Point | undefined
    heat?: HeatTile[]
    /** Drawn faintly, to line a floor up with the one below. */
    underlay?: Room[]
    showGrid?: boolean
    lockScroll?: boolean
    cursor?: string
    /** Receives the size of one CSS pixel in metres. */
    children?: Snippet<[number]>
    ondown?: (p: Point, event: PointerEvent) => void
    onmove?: (p: Point, event: PointerEvent) => void
    onup?: (p: Point, event: PointerEvent) => void
    onleave?: () => void
    ontap?: (p: Point) => void
  }
  let {
    floor,
    label,
    router,
    heat = [],
    underlay = [],
    showGrid = false,
    lockScroll = false,
    cursor = 'default',
    children,
    ondown,
    onmove,
    onup,
    onleave,
    ontap,
  }: Props = $props()

  const MARGIN = 0.2
  let svg: SVGSVGElement
  let width = $state(600)
  const px = $derived((floor.width + MARGIN * 2) / width)
  const ratio = $derived((floor.width + MARGIN * 2) / (floor.height + MARGIN * 2))

  function locate(event: MouseEvent): Point {
    const box = svg.getBoundingClientRect()
    return {
      x: clamp((event.clientX - box.left) * px - MARGIN, 0, floor.width),
      y: clamp((event.clientY - box.top) * px - MARGIN, 0, floor.height),
    }
  }

  const fits = (room: Room) => room.name.length * 7 * px < room.w && 16 * px < room.h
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
    viewBox="{-MARGIN} {-MARGIN} {floor.width + MARGIN * 2} {floor.height + MARGIN * 2}"
    style:aspect-ratio={ratio}
    style:cursor
    style:touch-action={lockScroll ? 'none' : 'manipulation'}
    onpointerdown={ondown && ((e) => ondown(locate(e), e))}
    onpointermove={onmove && ((e) => onmove(locate(e), e))}
    onpointerup={onup && ((e) => onup(locate(e), e))}
    onpointercancel={onup && ((e) => onup(locate(e), e))}
    onpointerleave={onleave}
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
    {#if showGrid}
      <g class="gridlines" stroke-width={px}>
        {#each { length: Math.floor(floor.width) } as _, i (i)}
          <line x1={i + 1} x2={i + 1} y1="0" y2={floor.height} />
        {/each}
        {#each { length: Math.floor(floor.height) } as _, i (i)}
          <line y1={i + 1} y2={i + 1} x1="0" x2={floor.width} />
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
    {#each floor.rooms as room (room.id)}
      <rect
        class="room"
        x={room.x}
        y={room.y}
        width={room.w}
        height={room.h}
        stroke-width={2 * px}
      />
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

<style>
  svg {
    display: block;
    width: 100%;
    user-select: none;
    -webkit-user-select: none;
  }
  .ground {
    fill: var(--color-base-100);
    stroke: var(--plan-line);
    stroke-width: 0.02;
  }
  .gridlines {
    stroke: var(--plan-line);
  }
  .room {
    fill: none;
    stroke: var(--plan-wall);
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
  .router {
    pointer-events: none;
  }
  .router rect {
    fill: var(--color-base-content);
    stroke: var(--color-base-100);
    stroke-width: 2;
  }
</style>
