<script lang="ts">
  import { distance, roomNameAt } from '../lib/geometry'
  import type { Scale } from '../lib/colour'
  import { renderHeat } from '../lib/heatmap'
  import type { Floor, Point } from '../lib/types'
  import FloorPlan from './FloorPlan.svelte'

  export interface Marker extends Point {
    id: string
    value: number
    detail: string
  }

  interface Props {
    floor: Floor
    title: string
    label: string
    router?: Point | undefined
    markers: Marker[]
    notes?: Map<string, string> | undefined
    valueAt: (p: Point, room: string | undefined) => number | undefined
    position: (value: number) => number
    format: (value: number) => string
    scale: Scale
    dark: boolean
  }
  let {
    floor,
    title,
    label,
    router,
    markers,
    notes,
    valueAt,
    position,
    format,
    scale,
    dark,
  }: Props = $props()

  const HIT_PX = 14

  let tip = $state<{ x: number; y: number; value: string; detail: string }>()
  let frame = $state<HTMLElement>()

  const heat = $derived(markers.length ? renderHeat(floor, valueAt, position, scale, dark) : [])
  const extremes = $derived.by(() => {
    const sorted = markers.toSorted((a, b) => a.value - b.value)
    return sorted.length > 1 ? [sorted[0]!, sorted.at(-1)!] : sorted
  })

  function hover(p: Point, event: PointerEvent) {
    const box = frame!.getBoundingClientRect()
    const at = { x: event.clientX - box.left, y: event.clientY - box.top }
    const metresPerPx = 1 / (event.currentTarget as SVGSVGElement).getScreenCTM()!.a
    const marker = markers.find((m) => distance(m, p) < HIT_PX * metresPerPx)
    if (marker) {
      tip = { ...at, value: format(marker.value), detail: marker.detail }
      return
    }
    const room = roomNameAt(floor, p)
    const value = floor.rooms.length && !room ? undefined : valueAt(p, room)
    tip =
      value === undefined
        ? undefined
        : { ...at, value: `≈ ${format(value)}`, detail: `${room ?? floor.name}, estimated` }
  }

  function focus(marker: Marker, event: FocusEvent) {
    const box = frame!.getBoundingClientRect()
    const dot = (event.currentTarget as Element).getBoundingClientRect()
    tip = {
      x: dot.x + dot.width / 2 - box.left,
      y: dot.y + dot.height / 2 - box.top,
      value: format(marker.value),
      detail: marker.detail,
    }
  }
</script>

<figure class="block min-w-0">
  <figcaption class="mb-2 font-semibold">{title}</figcaption>
  <div class="relative" bind:this={frame}>
    <FloorPlan
      {floor}
      {label}
      {router}
      {heat}
      {notes}
      onmove={hover}
      ondown={hover}
      onleave={() => (tip = undefined)}
    >
      {#snippet children(px)}
        {#each markers as marker (marker.id)}
          <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
          <circle
            class="dot"
            role="img"
            aria-label="{format(marker.value)}, {marker.detail}"
            tabindex="0"
            cx={marker.x}
            cy={marker.y}
            r={4 * px}
            stroke-width={2 * px}
            onfocus={(e) => focus(marker, e)}
            onblur={() => (tip = undefined)}
          />
        {/each}
        {#each extremes as marker (marker.id)}
          <text
            class="value"
            x={marker.x}
            y={marker.y + (marker.y > floor.height - 24 * px ? -10 : 20) * px}
            font-size={12 * px}
            stroke-width={3 * px}
            text-anchor={marker.x < 40 * px
              ? 'start'
              : marker.x > floor.width - 40 * px
                ? 'end'
                : 'middle'}
          >
            {format(marker.value)}
          </text>
        {/each}
      {/snippet}
    </FloorPlan>
    {#if tip}
      <div
        class={[
          'card card-border bg-base-100 pointer-events-none absolute z-1 w-max max-w-44 px-3 py-1.5 shadow-md',
          tip.x > (frame?.clientWidth ?? 0) / 2
            ? '-translate-x-[calc(100%+14px)] -translate-y-1/2'
            : 'translate-x-3.5 -translate-y-1/2',
        ]}
        style:left="{tip.x}px"
        style:top="{tip.y}px"
      >
        <strong>{tip.value}</strong>
        <span class="muted">{tip.detail}</span>
      </div>
    {/if}
  </div>
  {#if markers.length === 0}<p class="muted">Nothing to show here yet.</p>{/if}
</figure>

<style>
  .dot {
    fill: var(--color-base-content);
    stroke: var(--color-base-100);
  }
  .value {
    fill: var(--color-base-content);
    stroke: var(--color-base-100);
    paint-order: stroke;
    stroke-linejoin: round;
    font-weight: 600;
    pointer-events: none;
  }
</style>
