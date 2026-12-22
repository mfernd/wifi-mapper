<script lang="ts">
  import { onMount } from 'svelte'
  import type { HomeScene, Level } from '../lib/scene3d'
  import RouterIcon from './RouterIcon.svelte'

  let { levels, label, dark }: { levels: Level[]; label: string; dark: boolean } = $props()

  const DEFAULT_SPREAD_M = 3
  const MAX_SPREAD_M = 8

  let host: HTMLElement
  let routerPin: HTMLElement
  let scene = $state.raw<HomeScene>()
  let failed = $state(false)
  let spread = $state(DEFAULT_SPREAD_M)

  onMount(() => {
    let left = false
    import('../lib/scene3d')
      .then(({ createHomeScene }) => {
        if (!left) scene = createHomeScene(host, routerPin)
      })
      .catch(() => (failed = true))
    return () => {
      left = true
      scene?.dispose()
    }
  })

  $effect(() => scene?.update(levels, spread, dark))
</script>

{#if failed}
  <p class="alert alert-warning alert-soft" role="alert">
    3D is not available in this browser. The flat view shows the same results.
  </p>
{/if}
<div
  bind:this={host}
  role="img"
  aria-label={label}
  class={[
    'scene rounded-box bg-base-200 relative isolate h-[55vh] min-h-80 sm:h-[65vh] overflow-hidden',
    { hidden: failed },
  ]}
></div>
<!-- The scene moves the pin out of this hidden holder and onto the router. -->
<div class="hidden">
  <div
    bind:this={routerPin}
    class="router-pin bg-base-content text-base-100 border-base-100 flex items-center gap-1 rounded-full border-2 p-0.5 sm:pr-2.5 sm:pl-1.5 text-xs font-bold shadow-md"
  >
    <svg viewBox="-10 -10 20 20" class="size-5" aria-hidden="true"><RouterIcon /></svg>
    <span class="max-sm:sr-only">Router</span>
  </div>
</div>
{#if !failed}
  <div class="flex flex-wrap items-center gap-x-6 gap-y-2">
    {#if levels.length > 1}
      <label class="flex items-center gap-3 text-sm">
        Space between levels
        <input
          type="range"
          class="range range-primary range-sm w-40"
          min="0"
          max={MAX_SPREAD_M}
          step="0.1"
          bind:value={spread}
        />
      </label>
    {/if}
    <p class="muted">Drag to turn, scroll or pinch to zoom, right-drag or two fingers to move.</p>
  </div>
{/if}

<style>
  .scene :global(canvas) {
    display: block;
  }
  .scene :global(.scene-overlay) {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .scene :global(.scene-label) {
    display: grid;
    justify-items: center;
    font-size: clamp(0.625rem, 1.6vw, 0.75rem);
    line-height: 1.15;
    text-shadow:
      0 0 3px var(--color-base-100),
      0 0 3px var(--color-base-100),
      0 0 3px var(--color-base-100);
  }
</style>
